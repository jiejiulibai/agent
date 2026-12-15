/**
 * 方舟 Responses API 兼容层。
 *
 * 方舟的流式事件里，response.output_item.added(function_call) 会省略 `arguments`
 * 字段，而 AI SDK 的 Responses 事件 schema 要求该字段存在。这里在 SSE 层做最小
 * 补洞，不影响文本、图片或其余事件的原样透传，也不改变流式行为。
 */

function patchArkEvent(block: string): string {
  return block
    .split('\n')
    .map(line => {
      const start = line.indexOf('{');
      if (start < 0 || !line.trimStart().startsWith('data:')) return line;
      try {
        const payload = JSON.parse(line.slice(start));
        if (
          payload.type === 'response.output_item.added' &&
          payload.item?.type === 'function_call' &&
          typeof payload.item.arguments !== 'string'
        ) {
          payload.item.arguments = '';
          return `${line.slice(0, start)}${JSON.stringify(payload)}`;
        }
      } catch {
        // 非 JSON 的 data 行原样透传
      }
      return line;
    })
    .join('\n');
}

function normalizeSseBody(body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const reader = body.getReader();
  let buffer = '';

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

          let boundary = buffer.indexOf('\n\n');
          while (boundary >= 0) {
            const block = buffer.slice(0, boundary + 2);
            buffer = buffer.slice(boundary + 2);
            controller.enqueue(encoder.encode(patchArkEvent(block)));
            boundary = buffer.indexOf('\n\n');
          }

          // 已经攒出一个完整事件就先返回，保持流式体验
          if (controller.desiredSize !== null && controller.desiredSize <= 0) return;
        }

        buffer += decoder.decode();
        if (buffer.trim()) controller.enqueue(encoder.encode(patchArkEvent(buffer)));
        controller.close();
      } catch (error) {
        controller.error(error);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

/**
 * AI SDK 会用 item_reference 引用上一轮的 reasoning item；方舟不接受该类型，
 * 会在第二轮（携带工具结果时）报 input 非法。这里去掉引用，保留消息与工具回传。
 */
function patchArkRequest(init?: RequestInit): RequestInit | undefined {
  if (!init || typeof init.body !== 'string') return init;
  try {
    const payload = JSON.parse(init.body);
    if (!Array.isArray(payload.input) || !payload.input.some((item: { type?: string }) => item?.type === 'item_reference')) {
      return init;
    }
    payload.input = payload.input.filter((item: { type?: string }) => item?.type !== 'item_reference');
    return { ...init, body: JSON.stringify(payload) };
  } catch {
    return init;
  }
}

/** 只拦截 /responses 请求；其余请求（如 embedding）走原生 fetch。 */
export function createArkFetch(): typeof fetch {
  const originalFetch = globalThis.fetch;

  return function arkFetch(input, init) {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    const isResponses = url.includes('/responses');
    const patchedInit = isResponses ? patchArkRequest(init) : init;

    if (process.env.ARK_DEBUG_REQUEST === '1' && isResponses) {
      console.error(
        '[ark:request]',
        typeof patchedInit?.body === 'string' ? patchedInit.body : '<stream>',
      );
    }

    return originalFetch(input, patchedInit).then(response => {
      if (!response.ok || !response.body || !isResponses) return response;

      const headers = new Headers(response.headers);
      headers.delete('content-length');
      return new Response(normalizeSseBody(response.body), {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    });
  };
}
