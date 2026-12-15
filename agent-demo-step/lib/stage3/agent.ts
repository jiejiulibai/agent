import { callTool, TOOL_PUBLISH, TOOL_SEARCH } from './mcp';
import { createSessionId, getSession, saveSession } from './session-store';
import type {
  AgentEvent,
  AgentEventKind,
  AgentRequest,
  Draft,
  MaterialHit,
  PlanStep,
  PublishReceipt,
  SearchToolData,
  SessionState,
  ToolResult,
} from './types';

export type AgentErrorCode = 'SESSION_NOT_FOUND' | 'BAD_STATE' | 'BAD_REQUEST';

export class AgentError extends Error {
  constructor(
    public readonly code: AgentErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AgentError';
  }
}

const PLAN_TITLES = [
  '解析主题与意图',
  '检索本地资料（mcpSearch）',
  '汇总草稿',
  '人工审批（HITL 暂停点）',
  '发布报告（publishReport）',
];

function now(): string {
  return new Date().toISOString();
}

function buildPlan(): PlanStep[] {
  return PLAN_TITLES.map((title, index) => ({
    id: `P${index + 1}`,
    title,
    status: index === 0 ? 'in_progress' : 'pending',
  }));
}

function addEvent(
  session: SessionState,
  kind: AgentEventKind,
  title: string,
  detail: string,
): void {
  const event: AgentEvent = {
    id: `ev-${session.events.length + 1}`,
    kind,
    title,
    detail,
    at: now(),
  };
  session.events.push(event);
}

function addToolRecord(
  session: SessionState,
  tool: string,
  args: unknown,
  result: ToolResult,
  allowed: boolean,
): void {
  session.toolResults.push({
    id: `tc-${session.toolResults.length + 1}`,
    tool,
    args,
    result,
    allowed,
    at: now(),
  });
}

/** 合并多轮检索命中：按 id 去重、取最高分，按分数降序，最多 5 条。 */
function mergeHits(...groups: MaterialHit[][]): MaterialHit[] {
  const byId = new Map<string, MaterialHit>();
  for (const group of groups) {
    for (const hit of group) {
      const existing = byId.get(hit.id);
      if (!existing || hit.score > existing.score) {
        byId.set(hit.id, hit);
      }
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, 5);
}

/** ReAct 的「反思」步骤：用首轮命中标题构造更聚焦的二次检索词。 */
function refinedQuery(topic: string, hits: MaterialHit[]): string {
  const anchor = hits[0]?.title;
  return anchor ? `${topic} ${anchor}` : `${topic} 规范`;
}

function buildDraft(
  topic: string,
  hits: MaterialHit[],
  revision: number,
  note: string | null,
): Draft {
  const title = `《${topic}》发布草稿${revision > 0 ? ` · 第 ${revision + 1} 版` : ''}`;
  const summary =
    `围绕「${topic}」，Agent 通过 mcpSearch 从本地资料库检索并汇总了 ` +
    `${hits.length} 条依据。以下内容仅供人工审阅，尚未发布。`;
  const bullets = hits.length
    ? hits.map(
        (hit, index) =>
          `[${index + 1}] ${hit.title}（${hit.id}，相关度 ${hit.score.toFixed(3)}）：${hit.snippet}`,
      )
    : ['[!] 资料库未返回明确命中，请勿据此直接发布。'];
  bullets.push('建议：经人工核对事实与措辞后，再进入发布环节。');
  return { title, summary, bullets, sources: hits, revision, revisionNote: note };
}

function renderBody(draft: Draft): string {
  const lines = [draft.summary, '', '要点：', ...draft.bullets, ''];
  if (draft.revisionNote) {
    lines.push(`人工修订意见：${draft.revisionNote}`, '');
  }
  lines.push('状态：已通过人工审批，由 publishReport 发布（本地模拟，无真实副作用）。');
  return lines.join('\n');
}

function requireSession(sessionId: string | undefined): SessionState {
  if (!sessionId) {
    throw new AgentError('BAD_REQUEST', '该操作必须提供 sessionId。');
  }
  const session = getSession(sessionId);
  if (!session) {
    throw new AgentError('SESSION_NOT_FOUND', `会话 ${sessionId} 不存在或已过期。`);
  }
  return session;
}

function requireApprovalGate(session: SessionState): void {
  if (session.status !== 'awaiting_approval') {
    throw new AgentError(
      'BAD_STATE',
      `当前状态为 ${session.status}，只有在 awaiting_approval 时才能人工处置。`,
    );
  }
}

/** start：Plan → ReAct 检索（两轮工具调用）→ 汇总草稿 → 暂停等待人审。 */
function startSession(request: AgentRequest): SessionState {
  const topic = request.topic?.trim();
  if (!topic) {
    throw new AgentError('BAD_REQUEST', 'start 必须提供非空 topic。');
  }

  const createdAt = now();
  const session: SessionState = {
    sessionId: createSessionId(),
    topic,
    status: 'running',
    step: 1,
    revision: 0,
    note: null,
    plan: buildPlan(),
    events: [],
    draft: null,
    finalReport: null,
    toolResults: [],
    createdAt,
    updatedAt: createdAt,
  };

  addEvent(
    session,
    'plan',
    '已生成执行计划（Plan-and-Execute）',
    PLAN_TITLES.map((title, index) => `${index + 1}. ${title}`).join(' → '),
  );
  addEvent(
    session,
    'thought',
    '解析主题与意图',
    `识别到主题「${topic}」，将检索本地资料并汇总一份待审草稿。`,
  );
  session.plan[0].status = 'done';
  session.step = 2;

  // ReAct 第 1 轮：Thought → Action(mcpSearch) → Observation
  addEvent(session, 'thought', '生成检索词（ReAct）', `以主题原文作为初始检索词：「${topic}」。`);
  addEvent(
    session,
    'action',
    '调用 mcpSearch（首轮）',
    `入参 query="${topic}", topK=3；权限：只读，白名单内。`,
  );
  const first = callTool(TOOL_SEARCH, { query: topic, topK: 3 }, { approved: false });
  addToolRecord(session, TOOL_SEARCH, { query: topic, topK: 3 }, first, first.ok);
  let firstHits: MaterialHit[] = [];
  if (first.ok && first.data) {
    const data = first.data as SearchToolData;
    firstHits = data.hits;
    addEvent(
      session,
      'observation',
      '首轮检索结果',
      `命中 ${data.count} 条：${data.hits.map(hit => `${hit.id} ${hit.title}`).join('；') || '无'}。`,
    );
  } else {
    addEvent(session, 'observation', '首轮检索失败', first.error ?? '未知错误');
  }

  // ReAct 第 2 轮：基于观察反思，换更聚焦的检索词再次调用工具。
  const secondQuery = refinedQuery(topic, firstHits);
  addEvent(
    session,
    'thought',
    '反思并二次检索（ReAct）',
    `首轮结果提示可用更具体的表述，改用检索词「${secondQuery}」复核。`,
  );
  addEvent(
    session,
    'action',
    '调用 mcpSearch（复核）',
    `入参 query="${secondQuery}", topK=3；权限：只读，白名单内。`,
  );
  const second = callTool(TOOL_SEARCH, { query: secondQuery, topK: 3 }, { approved: false });
  addToolRecord(session, TOOL_SEARCH, { query: secondQuery, topK: 3 }, second, second.ok);
  let secondHits: MaterialHit[] = [];
  if (second.ok && second.data) {
    const data = second.data as SearchToolData;
    secondHits = data.hits;
    addEvent(
      session,
      'observation',
      '二次检索结果',
      `补充 ${data.count} 条：${data.hits.map(hit => `${hit.id}`).join('、') || '无'}。`,
    );
  } else {
    addEvent(session, 'observation', '二次检索失败', second.error ?? '未知错误');
  }

  session.plan[1]!.status = 'done';
  session.step = 3;
  addEvent(
    session,
    'thought',
    '汇总草稿',
    `合并两轮命中，按相关度排序后写入草稿，共 ${mergeHits(firstHits, secondHits).length} 条来源。`,
  );
  const hits = mergeHits(firstHits, secondHits);
  session.draft = buildDraft(topic, hits, 0, null);
  session.plan[2]!.status = 'done';

  // HITL 暂停点
  session.plan[3]!.status = 'in_progress';
  session.step = 4;
  session.status = 'awaiting_approval';
  addEvent(
    session,
    'checkpoint',
    '暂停：等待人工审批',
    '草稿已就绪。流程在此暂停，publishReport 处于锁定状态，等待 approve / reject / revise。',
  );
  session.updatedAt = now();
  return saveSession(session);
}

/** approve：解锁写工具 → 调用 publishReport → 输出最终报告。 */
function approveSession(request: AgentRequest): SessionState {
  const session = requireSession(request.sessionId);
  requireApprovalGate(session);
  const draft = session.draft;
  if (!draft) {
    throw new AgentError('BAD_STATE', '草稿不存在，无法发布。');
  }

  session.plan[3]!.status = 'done';
  session.plan[4]!.status = 'in_progress';
  session.step = 5;
  addEvent(session, 'human', '人工审批：approve', '审阅通过，写权限工具 publishReport 已解锁。');

  const body = renderBody(draft);
  addEvent(
    session,
    'action',
    '调用 publishReport',
    `入参 title="${draft.title}"；权限边界：人工已 approve，写工具解锁。`,
  );
  const result = callTool(
    TOOL_PUBLISH,
    { title: draft.title, body },
    { approved: true },
  );
  addToolRecord(session, TOOL_PUBLISH, { title: draft.title, body }, result, result.ok);

  if (!result.ok || !result.data) {
    addEvent(session, 'observation', '发布失败', result.error ?? '未知错误');
    session.updatedAt = now();
    return saveSession(session);
  }

  const receipt = result.data as PublishReceipt;
  session.finalReport = {
    title: receipt.title,
    body: receipt.body,
    publishedAt: receipt.publishedAt,
    receiptId: receipt.receiptId,
    tool: TOOL_PUBLISH,
  };
  session.status = 'completed';
  session.plan[4]!.status = 'done';
  addEvent(
    session,
    'final',
    '流程完成',
    `报告已通过 ${TOOL_PUBLISH} 发布，回执号 ${receipt.receiptId}。`,
  );
  session.updatedAt = now();
  return saveSession(session);
}

/** reject：终止流程，不调用任何写工具。 */
function rejectSession(request: AgentRequest): SessionState {
  const session = requireSession(request.sessionId);
  requireApprovalGate(session);

  session.plan[3]!.status = 'done';
  session.plan[4]!.status = 'skipped';
  addEvent(
    session,
    'human',
    '人工审批：reject',
    request.note?.trim()
      ? `审阅未通过：${request.note.trim()}`
      : '审阅未通过，流程终止。',
  );
  session.status = 'rejected';
  addEvent(session, 'final', '流程终止', '未调用 publishReport，没有内容被发布。');
  session.updatedAt = now();
  return saveSession(session);
}

/** revise：带备注重新检索并汇总，回到 awaiting_approval 再次等待人审。 */
function reviseSession(request: AgentRequest): SessionState {
  const session = requireSession(request.sessionId);
  requireApprovalGate(session);
  const note = request.note?.trim();
  if (!note) {
    throw new AgentError('BAD_REQUEST', 'revise 必须提供非空备注 note。');
  }

  session.note = note;
  session.revision += 1;
  addEvent(session, 'human', '人工修订意见', note);

  // 重新进入 Plan-and-Execute 的检索与汇总步骤（ReAct 循环）。
  session.plan[1]!.status = 'in_progress';
  session.plan[2]!.status = 'in_progress';
  session.step = 2;
  const query = refinedQuery(`${session.topic} ${note}`, session.draft?.sources ?? []);
  addEvent(
    session,
    'thought',
    '按修订意见重新检索（ReAct）',
    `结合主题与备注构造检索词「${query}」，重新检索以补充依据。`,
  );
  addEvent(
    session,
    'action',
    '调用 mcpSearch（修订检索）',
    `入参 query="${query}", topK=3；权限：只读，白名单内。`,
  );
  const result = callTool(TOOL_SEARCH, { query, topK: 3 }, { approved: false });
  addToolRecord(session, TOOL_SEARCH, { query, topK: 3 }, result, result.ok);
  let newHits: MaterialHit[] = [];
  if (result.ok && result.data) {
    const data = result.data as SearchToolData;
    newHits = data.hits;
    addEvent(
      session,
      'observation',
      '补充检索结果',
      `新增命中 ${data.count} 条，将与原有来源合并去重。`,
    );
  } else {
    addEvent(session, 'observation', '补充检索失败', result.error ?? '未知错误');
  }

  const merged = mergeHits(session.draft?.sources ?? [], newHits);
  session.draft = buildDraft(session.topic, merged, session.revision, note);
  session.plan[1]!.status = 'done';
  session.plan[2]!.status = 'done';
  session.plan[3]!.status = 'in_progress';
  session.step = 4;
  session.status = 'awaiting_approval';
  addEvent(
    session,
    'checkpoint',
    '草稿已更新：再次等待审批',
    `已生成第 ${session.revision + 1} 版草稿并纳入备注。publishReport 仍处于锁定状态。`,
  );
  session.updatedAt = now();
  return saveSession(session);
}

/** 请求分派入口。 */
export function handleRequest(request: AgentRequest): SessionState {
  switch (request.action) {
    case 'start':
      return startSession(request);
    case 'approve':
      return approveSession(request);
    case 'reject':
      return rejectSession(request);
    case 'revise':
      return reviseSession(request);
    default: {
      const exhaustive: never = request.action;
      throw new AgentError('BAD_REQUEST', `未知 action：${String(exhaustive)}`);
    }
  }
}
