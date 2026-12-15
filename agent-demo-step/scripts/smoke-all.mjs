const baseUrl = process.env.SMOKE_BASE_URL || 'http://localhost:3000';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function post(path, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`${path} HTTP ${response.status}: ${await response.text()}`);
  }
  return response.json();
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

async function stage1() {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [{ id: 'smoke-u1', role: 'user', parts: [{ type: 'text', text: '查一下订单 SO-1001' }] }],
    }),
  });
  assert(response.ok, `stage1 HTTP ${response.status}`);
  const chunks = parseSse(await response.text());
  const toolNames = chunks.map(chunk => chunk.toolName).filter(Boolean);
  const text = chunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.delta || '').join('');
  assert(toolNames.includes('queryOrder'), 'stage1 未调用 queryOrder');
  assert(text.includes('SO-1001'), 'stage1 未返回订单号');
  return '流式 tool calling 正常';
}

async function stage2() {
  const data = await post('/api/rag', { question: '7 天无理由退款的条件是什么？' });
  assert(Array.isArray(data.citations) && data.citations.length > 0, 'stage2 无引用');
  assert(data.answer.includes('[1]'), 'stage2 答案缺少引用标记');
  assert(data.metrics.chunkCount > 0, 'stage2 无 chunk');
  return `${data.citations.length} 条引用，${data.metrics.chunkCount} 个 chunk`;
}

async function stage3() {
  const started = await post('/api/agent3', {
    action: 'start',
    topic: '评估为团队文档增加 Agent 问答入口的方案',
  });
  assert(started.status === 'awaiting_approval', `stage3 start 状态异常: ${started.status}`);
  const approved = await post('/api/agent3', { sessionId: started.sessionId, action: 'approve' });
  assert(approved.status === 'completed', `stage3 approve 状态异常: ${approved.status}`);
  const tools = approved.toolResults.map(item => item.toolName || item.name || item.tool).filter(Boolean);
  assert(tools.includes('publishReport'), 'stage3 未执行发布工具');
  return 'start → approval → publish 正常';
}

async function stage4() {
  const run = await post('/api/stage4', {
    action: 'run',
    task: '分析团队文档接入 Agent 问答的风险与收益',
    tenantId: 'smoke-tenant',
  });
  assert(run.status === 'ok' && run.result.traceId, 'stage4 run 失败');
  assert(run.result.trace.spans.length > 0, 'stage4 无 span');
  assert(run.result.handoffs.length > 0, 'stage4 无 handoff');

  const evalReport = await post('/api/stage4', { action: 'eval', tenantId: 'smoke-tenant' });
  assert(evalReport.status === 'ok' && evalReport.report.caseCount > 0, 'stage4 eval 失败');

  const trace = await post('/api/stage4', {
    action: 'trace',
    tenantId: 'smoke-tenant',
    traceId: run.result.traceId,
  });
  assert(trace.status === 'ok' && trace.replay.length > 0, 'stage4 trace 回放失败');
  return `${run.result.handoffs.length} 次 handoff，${evalReport.report.caseCount} 条评测`;
}

async function main() {
  console.log(`冒烟目标: ${baseUrl}`);
  const checks = [stage1, stage2, stage3, stage4];
  let passed = 0;
  for (const check of checks) {
    try {
      const detail = await check();
      console.log(`PASS  ${check.name}  ${detail}`);
      passed += 1;
    } catch (error) {
      console.log(`FAIL  ${check.name}  ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  console.log(`\n${passed}/${checks.length} stages passed`);
  if (passed !== checks.length) process.exitCode = 1;
}

main();
