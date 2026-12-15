import { createTraceId, saveTrace } from './trace';
import {
  executeTool,
  listAllowedTools,
  sanitize,
  TOOL_ANALYZE,
  TOOL_DRAFT,
  TOOL_SEARCH,
} from './tools';
import type { ToolOutcome } from './tools';
import type {
  AgentRole,
  Analysis,
  EvidenceItem,
  Handoff,
  RunMode,
  RunResult,
  SecurityReport,
  Span,
  SpanStatus,
  Trace,
  TraceEvent,
  TraceEventType,
  ToolCallRecord,
} from './types';

/** 判定任务复杂度：命中较多复杂特征走多 Agent 流水线，否则单 Agent 短路。 */
export function classifyMode(task: string): RunMode {
  const text = task.toLowerCase();
  const features = [
    '风险', '合规', '分析', '对比', '报告', '总结', '要点', '政策', '发布',
    '梳理', '评估', '要求', '为什么', '如何', 'review', 'analy', 'risk',
    'compl', 'compar', 'report',
  ];
  let score = 0;
  for (const feature of features) if (text.includes(feature)) score += 1;
  if (Array.from(task).length >= 12) score += 1;
  if (/[。！？；;\n]/.test(task)) score += 1;
  return score >= 2 ? 'pipeline' : 'single';
}

function round(value: number, digits = 6): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** token 与费用估算：完全由文本长度推导，确定性、无随机数。 */
function estimateUsage(text: string): { tokens: number; costEstimateCNY: number } {
  const length = Array.from(text).length;
  const tokens = Math.max(6, Math.ceil(length / 1.6));
  return { tokens, costEstimateCNY: round(tokens * 0.000012) };
}

/** span 耗时估算：由文本长度推导的模拟耗时。 */
function estimateDuration(text: string): number {
  return 6 + (Array.from(text).length % 9);
}

function statusOf(outcome: ToolOutcome): SpanStatus {
  if (!outcome.allowed) return 'blocked';
  return outcome.ok ? 'ok' : 'error';
}

function evidenceFrom(data: unknown): EvidenceItem[] {
  if (data !== null && typeof data === 'object' && 'hits' in data) {
    const hits = (data as { hits: unknown }).hits;
    if (Array.isArray(hits)) {
      return hits.filter(
        (item): item is EvidenceItem =>
          item !== null && typeof item === 'object' && typeof (item as EvidenceItem).id === 'string',
      );
    }
  }
  return [];
}

function analysisFrom(data: unknown): Analysis | null {
  if (data === null || typeof data !== 'object') return null;
  const candidate = data as Partial<Analysis>;
  if (typeof candidate.summary === 'string' && Array.isArray(candidate.risks)) {
    return candidate as Analysis;
  }
  return null;
}

/** 构建 trace 的可变助手：虚拟时钟保证全程确定性。 */
class TraceBuilder {
  readonly spans: Span[] = [];
  readonly events: TraceEvent[] = [];
  private cursor: number;
  private seq = 0;

  constructor(
    readonly traceId: string,
    readonly tenantId: string,
    readonly task: string,
    private readonly startedAtMs: number,
  ) {
    this.cursor = startedAtMs;
  }

  private event(type: TraceEventType, name: string, role?: AgentRole, payload?: unknown): void {
    const item: TraceEvent = {
      seq: ++this.seq,
      at: new Date(this.cursor).toISOString(),
      type,
      name,
    };
    if (role !== undefined) item.role = role;
    if (payload !== undefined) item.payload = payload;
    this.events.push(item);
  }

  beginSpan(name: string, role: AgentRole): Span {
    const span: Span = {
      id: `sp-${this.spans.length + 1}`,
      name,
      role,
      start: new Date(this.cursor).toISOString(),
      end: '',
      durationMs: 0,
      tokens: 0,
      costEstimateCNY: 0,
      status: 'ok',
    };
    this.spans.push(span);
    this.event('span_start', name, role, { spanId: span.id });
    return span;
  }

  endSpan(span: Span, detail: string, status: SpanStatus): void {
    const durationMs = estimateDuration(detail);
    this.cursor += durationMs;
    const { tokens, costEstimateCNY } = estimateUsage(detail);
    span.end = new Date(this.cursor).toISOString();
    span.durationMs = durationMs;
    span.tokens = tokens;
    span.costEstimateCNY = costEstimateCNY;
    span.status = status;
    span.detail = detail.slice(0, 200);
    this.event('span_end', span.name, span.role, {
      spanId: span.id,
      durationMs,
      tokens,
      costEstimateCNY,
      status,
    });
  }

  handoff(from: AgentRole, to: AgentRole, message: string): Handoff {
    const handoff: Handoff = {
      id: `ho-${this.events.filter(event => event.type === 'handoff').length + 1}`,
      from,
      to,
      message,
      at: new Date(this.cursor).toISOString(),
    };
    this.event('handoff', `${from} → ${to}`, from, { message });
    return handoff;
  }

  note(type: TraceEventType, name: string, role?: AgentRole, payload?: unknown): void {
    this.event(type, name, role, payload);
  }

  build(mode: RunMode): Trace {
    const roles: AgentRole[] = [];
    for (const span of this.spans) {
      if (roles.length === 0 || roles[roles.length - 1] !== span.role) roles.push(span.role);
    }
    const totalTokens = this.spans.reduce((sum, span) => sum + span.tokens, 0);
    const totalCostCNY = round(this.spans.reduce((sum, span) => sum + span.costEstimateCNY, 0));
    const totalDurationMs = this.spans.reduce((sum, span) => sum + span.durationMs, 0);
    return {
      traceId: this.traceId,
      tenantId: this.tenantId,
      task: this.task,
      mode,
      startedAt: new Date(this.startedAtMs).toISOString(),
      endedAt: new Date(this.cursor).toISOString(),
      spans: this.spans,
      events: this.events,
      summary: {
        totalTokens,
        totalCostCNY,
        totalDurationMs,
        spanCount: this.spans.length,
        mode,
        roles,
      },
    };
  }
}

interface SecState {
  redactions: Set<string>;
  blockedInstructions: Set<string>;
}

/** 调用工具、记录调用结果与 trace 事件。 */
function recordTool(
  builder: TraceBuilder,
  toolCalls: ToolCallRecord[],
  tool: string,
  args: unknown,
  tenantId: string,
  role: AgentRole,
): ToolOutcome {
  const outcome = executeTool(tool, args, tenantId);
  toolCalls.push({
    id: `tc-${toolCalls.length + 1}`,
    tool,
    tenantId,
    allowed: outcome.allowed,
    ok: outcome.ok,
    args,
    ...(outcome.reason !== undefined ? { reason: outcome.reason } : {}),
    at: new Date().toISOString(),
  });
  builder.note('tool', tool, role, {
    allowed: outcome.allowed,
    ok: outcome.ok,
    ...(outcome.reason !== undefined ? { reason: outcome.reason } : {}),
  });
  return outcome;
}

/** 执行 supervisor → researcher → analyst → writer → supervisor（或单 Agent 短路）。 */
export function runPipeline(rawTask: string, rawTenantId?: string): RunResult {
  const task = rawTask.trim();
  const tenantId = (rawTenantId ?? 'default').trim() || 'default';
  const mode = classifyMode(task);
  const startedAtMs = Date.now();
  const builder = new TraceBuilder(createTraceId(), tenantId, task, startedAtMs);
  const sec: SecState = { redactions: new Set<string>(), blockedInstructions: new Set<string>() };
  const toolCalls: ToolCallRecord[] = [];
  const handoffs: Handoff[] = [];
  let evidence: EvidenceItem[] = [];
  let analysis: Analysis | null = null;
  let finalOutput = '';

  if (mode === 'single') {
    const planDetail = `supervisor 判定为简单任务（${Array.from(task).length} 字符），启用单 Agent 模式，跳过无意义的多角色 handoff。`;
    const planSpan = builder.beginSpan('supervisor-classify', 'supervisor');
    builder.endSpan(planSpan, planDetail, 'ok');

    const answerSpan = builder.beginSpan('supervisor-answer', 'supervisor');
    const search = recordTool(
      builder, toolCalls, TOOL_SEARCH, { query: task, topK: 2 }, tenantId, 'supervisor',
    );
    evidence = evidenceFrom(search.data);
    const answerLines = [
      `单 Agent 直接依据 ${evidence.length} 条本地资料作答：`,
      ...evidence.map((item, index) => `  ${index + 1}. ${item.title}：${item.snippet}`),
      '未召集 researcher / analyst / writer，避免无意义的多 Agent 开销。',
    ];
    builder.endSpan(answerSpan, answerLines.join('\n'), statusOf(search));
    finalOutput = [
      '【模式】单 Agent（supervisor 直接完成）',
      `【任务】${task}`,
      '【回答】',
      ...answerLines,
    ].join('\n');
  } else {
    // 1) supervisor 规划
    const planSpan = builder.beginSpan('supervisor-plan', 'supervisor');
    builder.endSpan(
      planSpan,
      `supervisor 接收任务并拆解为：检索证据 → 结构化分析 → 成稿 → 汇总校验。租户 ${tenantId} 可用工具：${listAllowedTools(tenantId).join('、')}。`,
      'ok',
    );
    handoffs.push(builder.handoff(
      'supervisor', 'researcher', `任务：「${task}」。请检索本地资料并列出可核查证据，只交付证据不做判断。`,
    ));

    // 2) researcher 检索证据
    const researchSpan = builder.beginSpan('researcher-search', 'researcher');
    const search = recordTool(
      builder, toolCalls, TOOL_SEARCH, { query: task, topK: 3 }, tenantId, 'researcher',
    );
    evidence = evidenceFrom(search.data);
    builder.endSpan(
      researchSpan,
      `researcher 检索到 ${evidence.length} 条证据：${evidence.map(item => item.id).join('、') || '无'}。`,
      statusOf(search),
    );
    handoffs.push(builder.handoff(
      'researcher', 'analyst', `交付 ${evidence.length} 条证据（${evidence.map(item => item.id).join('、') || '无'}），请做结构化分析与风险分级。`,
    ));

    // 3) analyst 分析风险
    const analystSpan = builder.beginSpan('analyst-analyze', 'analyst');
    const analyzed = recordTool(
      builder, toolCalls, TOOL_ANALYZE, { task, evidence }, tenantId, 'analyst',
    );
    analysis = analysisFrom(analyzed.data);
    builder.endSpan(
      analystSpan,
      analysis?.summary ?? `analyst 专用工具被拦截，按本地规则完成分析：任务「${task}」共 ${evidence.length} 条依据。`,
      statusOf(analyzed),
    );
    handoffs.push(builder.handoff(
      'analyst', 'writer', `结论与 ${analysis?.risks.length ?? 0} 项风险已就绪，请据此撰写成稿并保留依据标注。`,
    ));

    // 4) writer 成稿
    const writerSpan = builder.beginSpan('writer-draft', 'writer');
    const drafted = recordTool(
      builder, toolCalls, TOOL_DRAFT, { task, analysis, evidence }, tenantId, 'writer',
    );
    const draftText = typeof drafted.data === 'string' ? drafted.data : '';
    builder.endSpan(writerSpan, draftText, statusOf(drafted));
    handoffs.push(builder.handoff(
      'writer', 'supervisor', '成稿已交付，请汇总校验格式、依据与安全边界。',
    ));

    // 5) supervisor 汇总
    const aggregateSpan = builder.beginSpan('supervisor-aggregate', 'supervisor');
    builder.endSpan(aggregateSpan, `supervisor 完成汇总：${handoffs.length} 次 handoff，${toolCalls.length} 次工具调用。`, 'ok');

    const safeAnalysis = analysis ?? {
      summary: `围绕「${task}」共检索到 ${evidence.length} 条依据。`,
      keyPoints: evidence.map(item => `${item.title}：${item.snippet}`),
      risks: [{ level: 'low' as const, category: '信息充分性风险', description: '建议人工复核。' }],
      severity: 'low' as const,
    };
    finalOutput = [
      '【流水线】supervisor → researcher → analyst → writer → supervisor',
      `【任务】${task}`,
      `【结论】${safeAnalysis.summary}`,
      '【关键要点】',
      ...safeAnalysis.keyPoints,
      '【风险提示】',
      ...safeAnalysis.risks.map(risk => `  - [${risk.level}] ${risk.category}：${risk.description}`),
      '【成稿】',
      draftText,
    ].join('\n');
  }

  // 统一输出过滤：脱敏 + 危险指令拦截。
  const filtered = sanitize(finalOutput);
  finalOutput = filtered.text;
  for (const item of filtered.redactions) sec.redactions.add(item);
  for (const item of filtered.blockedInstructions) sec.blockedInstructions.add(item);
  if (filtered.redactions.length > 0 || filtered.blockedInstructions.length > 0) {
    builder.note('security', 'output-filter', undefined, {
      redactions: filtered.redactions,
      blockedInstructions: filtered.blockedInstructions,
    });
  }
  builder.note('final', 'run-complete', undefined, {
    traceId: builder.traceId,
    mode,
    singleAgent: mode === 'single',
  });

  const trace = builder.build(mode);
  saveTrace(trace);

  const security: SecurityReport = {
    toolWhitelist: listAllowedTools(tenantId),
    blockedTools: toolCalls.filter(call => !call.allowed).map(call => call.tool),
    redactions: Array.from(sec.redactions),
    blockedInstructions: Array.from(sec.blockedInstructions),
    notes: [
      '每次工具调用先经租户白名单校验，非白名单工具在入口直接拒绝。',
      '输出统一经过脱敏（手机号 / 邮箱 / 密钥）与危险指令过滤。',
      `trace 以 tenantId=${tenantId} 隔离，其他租户无法读取。`,
    ],
  };

  return {
    traceId: builder.traceId,
    tenantId,
    task,
    mode,
    singleAgent: mode === 'single',
    handoffs,
    evidence,
    analysis,
    finalOutput,
    toolCalls,
    security,
    trace,
    createdAt: new Date(startedAtMs).toISOString(),
  };
}
