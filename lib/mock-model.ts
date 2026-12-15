import { MockLanguageModelV4 } from 'ai/test';
import { lookupOrder, searchKnowledgeBase } from './mock-data.mjs';

type MockStreamCall = MockLanguageModelV4['doStream'];
type MockCallOptions = Parameters<MockStreamCall>[0];
type MockStreamResult = Awaited<ReturnType<MockStreamCall>>;
type MockStreamPart = MockStreamResult['stream'] extends ReadableStream<infer T> ? T : never;
type MockPrompt = MockCallOptions['prompt'];

export const MOCK_MODEL_ID = 'mock-stream-tool-v1';

type Plan =
  | { kind: 'text'; text: string }
  | { kind: 'tool'; toolName: 'queryOrder'; input: { orderId: string } }
  | {
      kind: 'tool';
      toolName: 'searchKnowledgeBase';
      input: { query: string; topK: number };
    };

function lastUserText(prompt: MockPrompt): string {
  for (let i = prompt.length - 1; i >= 0; i--) {
    const message = prompt[i];
    if (message.role !== 'user') continue;
    const parts = message.content as Array<{ type: string; text?: string }>;
    return parts
      .filter(part => part.type === 'text')
      .map(part => part.text ?? '')
      .join(' ')
      .trim();
  }
  return '';
}

function decidePlan(text: string): Plan {
  const orderMatch = text.match(/SO-\d{4}/i);
  const wantsOrder = /订单|下单|物流|运单|发货|order/i.test(text) || orderMatch;
  const wantsKnowledge = /政策|退款|退换|保修|发票|配送|文档|知识库|FAQ|说明/i.test(text);

  if (orderMatch && wantsOrder) {
    return { kind: 'tool', toolName: 'queryOrder', input: { orderId: orderMatch[0].toUpperCase() } };
  }
  if (wantsOrder) {
    return { kind: 'tool', toolName: 'queryOrder', input: { orderId: 'SO-1001' } };
  }
  if (wantsKnowledge) {
    return {
      kind: 'tool',
      toolName: 'searchKnowledgeBase',
      input: { query: text || '退款政策', topK: 2 },
    };
  }
  return {
    kind: 'text',
    text:
      '你好！我是阶段 1 的流式工具助手。我可以流式回答，也可以调用白名单工具：查询订单（例如“查一下订单 SO-1001”）或检索知识库（例如“退款政策是什么？”）。试试看吧。',
  };
}

function usage(inputTokens = 28, outputTokens = 54) {
  return {
    inputTokens: {
      total: inputTokens,
      noCache: inputTokens,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: outputTokens,
      text: outputTokens,
      reasoning: undefined,
    },
  };
}

function finalText(plan: Plan): string {
  if (plan.kind === 'text') return plan.text;

  if (plan.toolName === 'queryOrder') {
    const result = lookupOrder(plan.input.orderId) as {
      found: boolean;
      order?: {
        orderId: string;
        status: string;
        amount: number;
        currency: string;
        items: string[];
        trackingNo: string | null;
      };
      error?: string;
    };
    if (!result.found || !result.order) {
      return `没有查到订单：${result.error ?? '未知原因'}。你可以换个 SO-0000 格式的订单号再试。`;
    }
    const order = result.order;
    return `已查到订单 ${order.orderId}：当前状态「${order.status}」，金额 ¥${order.amount}。商品：${order.items.join('、')}。${
      order.trackingNo ? `运单号 ${order.trackingNo}。` : '暂无运单号。'
    }`;
  }

  const result = searchKnowledgeBase(plan.input.query, plan.input.topK) as {
    results: Array<{ title: string; excerpt: string; score: number }>;
  };
  if (result.results.length === 0) {
    return '知识库里没有找到相关内容。可以换个关键词，例如“退款”“配送”“发票”或“保修”。';
  }
  const top = result.results[0];
  return `我在知识库中命中了 ${result.results.length} 条结果。最相关的是《${top.title}》：${top.excerpt}`;
}

function chunkStream(
  chunks: MockStreamPart[],
  signal?: AbortSignal,
  delayInMs = 24,
): ReadableStream<MockStreamPart> {
  let index = 0;
  return new ReadableStream<MockStreamPart>({
    async pull(controller) {
      if (signal?.aborted || index >= chunks.length) {
        controller.close();
        return;
      }
      const chunk = chunks[index++];
      await new Promise(resolve => setTimeout(resolve, delayInMs));
      if (signal?.aborted) {
        controller.close();
        return;
      }
      controller.enqueue(chunk);
    },
  });
}

function textChunks(text: string, textId: string): MockStreamPart[] {
  const pieces = text.match(/[\s\S]{1,8}/g) ?? [];
  const chunks: MockStreamPart[] = [{ type: 'text-start', id: textId }];
  for (const piece of pieces) {
    chunks.push({ type: 'text-delta', id: textId, delta: piece });
  }
  chunks.push({ type: 'text-end', id: textId });
  chunks.push({
    type: 'finish',
    finishReason: { unified: 'stop', raw: undefined },
    usage: usage(),
  });
  return chunks;
}

/**
 * 无 API Key 时使用的确定性 mock 模型：
 * 第一轮按需发出 tool-call，第二轮读取工具结果后流式输出最终答案。
 */
export function createMockModel() {
  let step = 0;
  let plan: Plan = { kind: 'text', text: '' };

  return new MockLanguageModelV4({
    provider: 'local-mock',
    modelId: MOCK_MODEL_ID,
    doStream: async (options: MockCallOptions) => {
      step += 1;

      if (step === 1) {
        plan = decidePlan(lastUserText(options.prompt));
        if (plan.kind === 'tool') {
          const callId = `call-${step}-${plan.toolName}`;
          const input = JSON.stringify(plan.input);
          return {
            stream: chunkStream(
              [
                { type: 'tool-input-start', id: callId, toolName: plan.toolName, inputEncoding: 'json' },
                { type: 'tool-input-delta', id: callId, delta: input },
                { type: 'tool-input-end', id: callId },
                { type: 'tool-call', toolCallId: callId, toolName: plan.toolName, input },
                {
                  type: 'finish',
                  finishReason: { unified: 'tool-calls', raw: undefined },
                  usage: usage(22, 12),
                },
              ],
              options.abortSignal,
              40,
            ),
          };
        }
      }

      return {
        stream: chunkStream(textChunks(finalText(plan), `text-${step}`), options.abortSignal),
      };
    },
  });
}
