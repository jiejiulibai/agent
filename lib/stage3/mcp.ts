/**
 * MCP 风格工具适配器（本地模拟，不引入真实 MCP SDK，也不发起任何网络请求）。
 *
 * 权限边界：
 *  - listTools() 返回白名单，Agent 只能看到白名单内的工具。
 *  - mcpSearch  permission = read  ：只读检索本地 mock 资料，任何阶段可调用。
 *  - publishReport permission = write：仅在 ToolCallContext.approved === true（人工 approve）时可用。
 *  - callTool() 对非白名单工具一律拒绝，模拟 MCP 工具层的强制校验。
 */
import { searchCorpus } from './mock-corpus';
import type {
  PublishReceipt,
  SearchToolData,
  ToolCallContext,
  ToolDescriptor,
  ToolResult,
} from './types';

export const TOOL_SEARCH = 'mcpSearch';
export const TOOL_PUBLISH = 'publishReport';

const DESCRIPTORS: ToolDescriptor[] = [
  {
    name: TOOL_SEARCH,
    description: '只读检索本地 mock 资料库，返回带相关度与摘录的命中列表。无副作用。',
    permission: 'read',
    inputSchema: { query: 'string（必填，检索词）', topK: 'number（可选，默认 3，范围 1-5）' },
  },
  {
    name: TOOL_PUBLISH,
    description: '发布最终报告并生成回执。仅在人工审批通过后可用；未审批调用会被拒绝。',
    permission: 'write',
    inputSchema: { title: 'string（必填，报告标题）', body: 'string（必填，报告正文）' },
  },
];

/** 工具白名单列表（返回副本，避免外部修改内部描述符）。 */
export function listTools(): ToolDescriptor[] {
  return DESCRIPTORS.map(tool => ({ ...tool, inputSchema: { ...tool.inputSchema } }));
}

export function isWhitelisted(name: string): boolean {
  return DESCRIPTORS.some(tool => tool.name === name);
}

function fail<T = unknown>(error: string): ToolResult<T> {
  return { ok: false, error };
}

function runSearch(input: Record<string, unknown>): ToolResult<SearchToolData> {
  const query = input.query;
  if (typeof query !== 'string' || !query.trim()) {
    return fail('mcpSearch 需要非空字符串参数 query。');
  }
  const topKRaw = input.topK;
  const topK =
    typeof topKRaw === 'number' && Number.isFinite(topKRaw)
      ? Math.max(1, Math.min(5, Math.trunc(topKRaw)))
      : 3;
  const hits = searchCorpus(query.trim(), topK);
  return {
    ok: true,
    data: { query: query.trim(), count: hits.length, hits },
  };
}

function runPublish(
  input: Record<string, unknown>,
  ctx: ToolCallContext,
): ToolResult<PublishReceipt> {
  // 权限边界：写工具在人工审批前不可用。
  if (!ctx.approved) {
    return fail('权限不足：publishReport 仅在人工 approve 通过后才能调用。');
  }
  const title = input.title;
  const body = input.body;
  if (typeof title !== 'string' || !title.trim()) {
    return fail('publishReport 需要非空字符串参数 title。');
  }
  if (typeof body !== 'string' || !body.trim()) {
    return fail('publishReport 需要非空字符串参数 body。');
  }
  const publishedAt = new Date().toISOString();
  return {
    ok: true,
    data: {
      receiptId: `PUB-${hash(title + '\n' + body + '\n' + publishedAt)}`,
      title: title.trim(),
      body: body.trim(),
      publishedAt,
    },
  };
}

/** 统一的工具调用入口：先做白名单校验，再按工具分派。 */
export function callTool(
  name: string,
  args: unknown,
  ctx: ToolCallContext,
): ToolResult {
  if (!isWhitelisted(name)) {
    return fail(`工具 "${name}" 不在白名单中，拒绝调用。`);
  }
  const input: Record<string, unknown> =
    args !== null && typeof args === 'object' && !Array.isArray(args)
      ? (args as Record<string, unknown>)
      : {};
  switch (name) {
    case TOOL_SEARCH:
      return runSearch(input);
    case TOOL_PUBLISH:
      return runPublish(input, ctx);
    default:
      // isWhitelisted 已保证不会走到这里，保留兜底以满足穷尽检查。
      return fail(`工具 "${name}" 暂无可用实现。`);
  }
}

/** 确定性字符串哈希（FNV-1a 变体），基于输入生成发布回执号。 */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
}
