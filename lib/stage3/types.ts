/**
 * 阶段 3 的对外数据契约（API 与页面共用）。
 * 全流程确定性、纯本地，无外部 API、无 API Key。
 */

/** 会话状态机：running 仅在单次请求内部短暂出现，对外稳定停留在后三种。 */
export type SessionStatus = 'running' | 'awaiting_approval' | 'completed' | 'rejected';

export type AgentAction = 'start' | 'approve' | 'reject' | 'revise';

export interface AgentRequest {
  sessionId?: string;
  action: AgentAction;
  topic?: string;
  note?: string;
}

export type PlanStepStatus = 'pending' | 'in_progress' | 'done' | 'skipped';

export interface PlanStep {
  id: string;
  title: string;
  status: PlanStepStatus;
}

/** checkpoint 事件种类，覆盖 Plan / ReAct / HITL / 工具结果。 */
export type AgentEventKind =
  | 'plan'
  | 'thought'
  | 'action'
  | 'observation'
  | 'checkpoint'
  | 'human'
  | 'final';

export interface AgentEvent {
  id: string;
  kind: AgentEventKind;
  title: string;
  detail: string;
  at: string;
}

/** 一条资料命中（mcpSearch 的返回单元）。 */
export interface MaterialHit {
  id: string;
  title: string;
  snippet: string;
  score: number;
}

/** MCP 风格工具调用的结果封装。 */
export interface ToolResult<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

/** 工具调用上下文——权限边界的核心：是否通过人工审批。 */
export interface ToolCallContext {
  approved: boolean;
}

/** listTools 返回的工具描述（白名单的来源）。 */
export interface ToolDescriptor {
  name: string;
  description: string;
  permission: 'read' | 'write';
  inputSchema: Record<string, string>;
}

/** 记录在 session 中的一次工具调用。 */
export interface ToolCallRecord {
  id: string;
  tool: string;
  args: unknown;
  result: ToolResult;
  allowed: boolean;
  at: string;
}

/** mcpSearch 的结构化返回。 */
export interface SearchToolData {
  query: string;
  count: number;
  hits: MaterialHit[];
}

/** publishReport 成功后的回执（模拟发布凭证，无真实副作用）。 */
export interface PublishReceipt {
  receiptId: string;
  title: string;
  body: string;
  publishedAt: string;
}

/** 草稿：等待人工审阅的产物。 */
export interface Draft {
  title: string;
  summary: string;
  bullets: string[];
  sources: MaterialHit[];
  revision: number;
  revisionNote: string | null;
}

/** 最终报告：approve + publishReport 成功后产出。 */
export interface FinalReport {
  title: string;
  body: string;
  publishedAt: string;
  receiptId: string;
  tool: string;
}

/** 完整的内存会话状态，API 每次都返回此结构。 */
export interface SessionState {
  sessionId: string;
  topic: string;
  status: SessionStatus;
  /** 当前所处的计划步骤序号（1-based）。 */
  step: number;
  /** 修订次数，0 表示初稿。 */
  revision: number;
  /** 最近一次人工修订备注。 */
  note: string | null;
  plan: PlanStep[];
  events: AgentEvent[];
  draft: Draft | null;
  finalReport: FinalReport | null;
  toolResults: ToolCallRecord[];
  createdAt: string;
  updatedAt: string;
}
