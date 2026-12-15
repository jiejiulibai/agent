/**
 * 阶段 4 对外数据契约（API 与页面共用）。
 * 全流程确定性、纯本地：无外部 API、无 API Key、无新依赖。
 */

/** 多 Agent 角色。 */
export type AgentRole = 'supervisor' | 'researcher' | 'analyst' | 'writer';

/** 运行模式：简单任务单 Agent 短路，复杂任务走完整流水线。 */
export type RunMode = 'single' | 'pipeline';

/** span 终态：正常 / 出错 / 被安全策略拦截。 */
export type SpanStatus = 'ok' | 'error' | 'blocked';

/** POST /api/stage4 的 action。 */
export type Stage4Action = 'run' | 'eval' | 'trace';

export interface Stage4Request {
  action: Stage4Action;
  task?: string;
  tenantId?: string;
  traceId?: string;
}

/** 检索到的一条证据。 */
export interface EvidenceItem {
  id: string;
  title: string;
  snippet: string;
  score: number;
  source: string;
}

/** 风险条目。 */
export interface RiskItem {
  level: 'high' | 'medium' | 'low';
  category: string;
  description: string;
}

/** analyst 的结构化分析结果。 */
export interface Analysis {
  summary: string;
  keyPoints: string[];
  risks: RiskItem[];
  severity: 'high' | 'medium' | 'low';
}

/** 角色之间的 handoff 消息。 */
export interface Handoff {
  id: string;
  from: AgentRole;
  to: AgentRole;
  message: string;
  at: string;
}

/** 一次工具调用记录（含白名单判定）。 */
export interface ToolCallRecord {
  id: string;
  tool: string;
  tenantId: string;
  allowed: boolean;
  ok: boolean;
  args: unknown;
  reason?: string;
  at: string;
}

/** 安全边界执行结果。 */
export interface SecurityReport {
  toolWhitelist: string[];
  blockedTools: string[];
  redactions: string[];
  blockedInstructions: string[];
  notes: string[];
}

/** 可回放的 trace 事件。 */
export type TraceEventType =
  | 'span_start'
  | 'span_end'
  | 'handoff'
  | 'tool'
  | 'security'
  | 'final';

export interface TraceEvent {
  seq: number;
  at: string;
  type: TraceEventType;
  name: string;
  role?: AgentRole;
  payload?: unknown;
}

/** 观测 span。 */
export interface Span {
  id: string;
  name: string;
  role: AgentRole;
  start: string;
  end: string;
  durationMs: number;
  tokens: number;
  costEstimateCNY: number;
  status: SpanStatus;
  detail?: string;
}

/** trace 汇总指标。 */
export interface TraceSummary {
  totalTokens: number;
  totalCostCNY: number;
  totalDurationMs: number;
  spanCount: number;
  mode: RunMode;
  roles: AgentRole[];
}

/** 一次 run 的完整 trace。 */
export interface Trace {
  traceId: string;
  tenantId: string;
  task: string;
  mode: RunMode;
  startedAt: string;
  endedAt: string;
  spans: Span[];
  events: TraceEvent[];
  summary: TraceSummary;
}

/** POST action=run 的结果。 */
export interface RunResult {
  traceId: string;
  tenantId: string;
  task: string;
  mode: RunMode;
  singleAgent: boolean;
  handoffs: Handoff[];
  evidence: EvidenceItem[];
  analysis: Analysis | null;
  finalOutput: string;
  toolCalls: ToolCallRecord[];
  security: SecurityReport;
  trace: Trace;
  createdAt: string;
}

/** Eval 黄金集条目。 */
export interface GoldenCase {
  id: string;
  task: string;
  tenantId: string;
  /** 期望在最终输出中精确出现的片段。 */
  expectExact: string;
  /** 期望包含的片段（命中率分母）。 */
  expectContains: string[];
  /** 期望的角色轨迹（按 span 顺序去重相邻）。 */
  expectRoles: AgentRole[];
  /** 期望被允许执行的工具轨迹。 */
  expectTools: string[];
  /** 期望被租户白名单拦截的工具（可选）。 */
  expectBlockedTools?: string[];
  expectMode: RunMode;
}

/** 单条 case 的指标。 */
export interface CaseMetric {
  exactHit: boolean;
  containsHitRate: number;
  roleTrajectoryOk: boolean;
  toolTrajectoryOk: boolean;
  blockedToolsOk: boolean;
  latencyMs: number;
  judgeScore: number;
  passed: boolean;
}

/** 单条 case 的评测详情。 */
export interface EvalCaseDetail {
  case: GoldenCase;
  run: RunResult;
  metric: CaseMetric;
  judgeReason: string[];
}

/** 失败样例沉淀的回归条目。 */
export interface RegressionCase {
  id: string;
  caseId: string;
  task: string;
  tenantId: string;
  reason: string;
  failedAt: string;
  times: number;
}

/** Eval 总报告。 */
export interface EvalReport {
  generatedAt: string;
  caseCount: number;
  passedCount: number;
  passRate: number;
  avgExactHitRate: number;
  avgContainsHitRate: number;
  roleAccuracy: number;
  toolAccuracy: number;
  avgLatencyMs: number;
  avgJudgeScore: number;
  avgCostCNY: number;
  details: EvalCaseDetail[];
  regressions: RegressionCase[];
}

/** API 成功响应。 */
export interface RunResponse {
  status: 'ok';
  result: RunResult;
}
export interface EvalResponse {
  status: 'ok';
  report: EvalReport;
}
export interface TraceResponse {
  status: 'ok';
  trace: Trace;
  replay: TraceEvent[];
}
export interface ErrorResponse {
  error: string;
  code?: string;
}
