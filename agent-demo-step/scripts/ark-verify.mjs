/**
 * 真实模型联调脚本：只通过 /api/status 与 /api/chat 验证，不接触密钥。
 * 用法：服务启动后 `ARK_VERIFY_BASE_URL=http://localhost:3000 npm run verify:ark`
 */
const baseUrl = process.env.ARK_VERIFY_BASE_URL || process.env.SMOKE_BASE_URL || 'http://localhost:3000';
const EXAMPLE_IMAGE_URL = 'https://ark-project.tos-cn-beijing.volces.com/doc_image/ark_demo_img_1.png';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function parseSse(text) {
  return text
    .split('\n\n')
    .filter(block => block.startsWith('data:'))
    .map(block => block.replace(/^data:\s*/, '').trim())
    .filter(line => line && line !== '[DONE]')
    .flatMap(line => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
}

async function postChat(parts) {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ id: `ark-verify-${Date.now()}`, role: 'user', parts }] }),
  });
  const raw = await response.text();
  assert(response.ok, `/api/chat HTTP ${response.status}: ${raw.slice(0, 300)}`);
  assert(response.headers.get('x-agent-mode') === 'live', '当前不是 live 模式，请检查 .env.local');
  const chunks = parseSse(raw);
  const text = chunks
    .filter(chunk => chunk.type === 'text-delta')
    .map(chunk => chunk.delta ?? '')
    .join('');
  const tools = [...new Set(chunks.map(chunk => chunk.toolName).filter(Boolean))];
  const errors = chunks
    .filter(chunk => chunk.type === 'error')
    .map(chunk => chunk.errorText ?? chunk.error ?? '')
    .filter(Boolean);
  assert(errors.length === 0, `流式错误: ${errors.join(' | ')}`);
  return { text, tools };
}

async function main() {
  console.log(`联调目标: ${baseUrl}`);

  const statusResponse = await fetch(`${baseUrl}/api/status`);
  const status = await statusResponse.json();
  assert(status.mode === 'live', '未进入 live 模式');
  assert(status.provider === 'ark', `期望 ark provider，实际 ${status.provider}`);
  console.log(`PASS  status  provider=${status.provider} model=${status.model} vision=${status.supportsVision}`);

  const toolResult = await postChat([{ type: 'text', text: '查一下订单 SO-1001 的状态' }]);
  assert(toolResult.tools.includes('queryOrder'), `未调用 queryOrder，实际工具: ${toolResult.tools.join(',')}`);
  assert(toolResult.text.includes('SO-1001'), `最终回答缺少订单号: ${toolResult.text.slice(0, 120)}`);
  console.log(`PASS  tool calling  tools=${toolResult.tools.join(',')} text=${toolResult.text.slice(0, 80)}`);

  const visionResult = await postChat([
    {
      type: 'file',
      mediaType: 'image/png',
      url: EXAMPLE_IMAGE_URL,
    },
    { type: 'text', text: '你看见了什么？请用中文简短描述。' },
  ]);
  assert(visionResult.text.length > 10, '图片提问没有返回有效描述');
  console.log(`PASS  vision  text=${visionResult.text.slice(0, 120)}`);

  console.log('\n3/3 live checks passed');
}

main().catch(error => {
  console.error(`FAIL  ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
