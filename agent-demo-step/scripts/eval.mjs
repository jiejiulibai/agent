import { GOLDEN_CASES } from '../lib/mock-data.mjs';

const baseUrl = process.env.EVAL_BASE_URL || 'http://localhost:3000';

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

async function runCase(testCase, live) {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [
        {
          id: `user-${testCase.id}`,
          role: 'user',
          parts: [{ type: 'text', text: testCase.prompt }],
        },
      ],
    }),
  });

  if (!response.ok) {
    return { ...testCase, passed: false, detail: `HTTP ${response.status}` };
  }

  const chunks = parseSse(await response.text());
  const text = chunks
    .filter(chunk => chunk.type === 'text-delta')
    .map(chunk => chunk.delta ?? '')
    .join('');
  const toolNames = [
    ...new Set(
      chunks
        .map(chunk => chunk.toolName)
        .filter(name => typeof name === 'string'),
    ),
  ];

  const expectedToolOk = testCase.expectTool
    ? toolNames.includes(testCase.expectTool)
    : toolNames.length === 0;
  // 真实模型的措辞不确定：只校验工具轨迹与回答非空；精确文本断言留给 mock 模式。
  const expectedTextOk = live
    ? text.trim().length > 10
    : testCase.expectText.every(fragment => text.includes(fragment));
  const passed = expectedToolOk && expectedTextOk;

  return {
    ...testCase,
    passed,
    detail: `tool=${toolNames.join(',') || '无'} | text=${text.slice(0, 90)}`,
  };
}

async function main() {
  console.log(`评测目标: ${baseUrl}`);
  let live = false;
  try {
    const response = await fetch(`${baseUrl}/api/status`);
    if (response.ok) live = (await response.json()).mode === 'live';
  } catch {
    // 状态接口不可用时按 mock 严格断言处理
  }
  if (live) {
    console.log('提示：真实模型模式下仅校验工具轨迹与回答非空；需精确文本断言请使用 AGENT_FORCE_MOCK=1。');
  }

  const results = [];
  for (const testCase of GOLDEN_CASES) {
    try {
      results.push(await runCase(testCase, live));
    } catch (error) {
      results.push({ ...testCase, passed: false, detail: String(error) });
    }
  }

  for (const result of results) {
    console.log(`${result.passed ? 'PASS' : 'FAIL'}  ${result.id}  ${result.detail}`);
  }
  const passedCount = results.filter(result => result.passed).length;
  console.log(`\n${passedCount}/${results.length} passed`);
  if (passedCount !== results.length) process.exitCode = 1;
}

main();
