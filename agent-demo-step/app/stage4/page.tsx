'use client';

import { useState } from 'react';
import styles from './stage4.module.css';
import type {
  AgentRole,
  ErrorResponse,
  EvalReport,
  EvalResponse,
  RiskItem,
  RunResponse,
  RunResult,
  SpanStatus,
  Stage4Action,
  Stage4Request,
  TraceResponse,
} from '@/lib/stage4/types';

const EXAMPLES = [
  '总结一下新品上线发布的关键要点',
  '分析退款政策的风险',
  '请分析数据合规要求并给出风险评估',
  'hi',
];

const TENANTS = [
  { id: 'default', label: '默认租户 · 全工具' },
  { id: 'acme', label: 'Acme 科技 · 全工具' },
  { id: 'globex', label: 'Globex 零售 · 无分析工具' },
  { id: 'initech', label: 'Initech 金融 · 仅检索工具' },
];

const ROLE_LABELS: Record<AgentRole, string> = {
  supervisor: 'supervisor · 监督者',
  researcher: 'researcher · 检索员',
  analyst: 'analyst · 分析师',
  writer: 'writer · 撰稿人',
};
const ROLE_CLASS: Record<AgentRole, string> = {
  supervisor: styles.roleSupervisor,
  researcher: styles.roleResearcher,
  analyst: styles.roleAnalyst,
  writer: styles.roleWriter,
};
const STATUS_LABELS: Record<SpanStatus, string> = {
  ok: '正常',
  error: '出错',
  blocked: '已拦截',
};
const STATUS_CLASS: Record<SpanStatus, string> = {
  ok: styles.statusOk,
  error: styles.statusError,
  blocked: styles.statusBlocked,
};

function isErrorBody(value: unknown): value is ErrorResponse {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as ErrorResponse).error === 'string'
  );
}

function fmt(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleTimeString('zh-CN', { hour12: false });
}

function pretty(value: unknown): string {
  if (value === undefined) return '';
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function riskClass(level: RiskItem['level']): string {
  if (level === 'high') return styles.riskHigh;
  if (level === 'medium') return styles.riskMedium;
  return styles.riskLow;
}

function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

interface PostOutcome {
  ok: boolean;
  data: unknown;
}

export default function Stage4Page() {
  const [task, setTask] = useState('');
  const [tenantId, setTenantId] = useState('default');
  const [busy, setBusy] = useState<Stage4Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const [report, setReport] = useState<EvalReport | null>(null);
  const [traceData, setTraceData] = useState<TraceResponse | null>(null);

  async function post(body: Stage4Request): Promise<PostOutcome> {
    setBusy(body.action);
    setError(null);
    try {
      const response = await fetch('/api/stage4', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        setError(isErrorBody(data) ? data.error : '请求失败，请稍后再试。');
        return { ok: false, data };
      }
      return { ok: true, data };
    } catch {
      setError('网络异常，请稍后再试。');
      return { ok: false, data: null };
    } finally {
      setBusy(null);
    }
  }

  async function run(value: string): Promise<void> {
    const text = value.trim();
    if (!text || busy) return;
    setTask(text);
    setResult(null);
    setTraceData(null);
    const outcome = await post({ action: 'run', task: text, tenantId });
    if (outcome.ok) setResult((outcome.data as RunResponse).result);
  }

  async function evaluate(): Promise<void> {
    if (busy) return;
    const outcome = await post({ action: 'eval', tenantId });
    if (outcome.ok) setReport((outcome.data as EvalResponse).report);
  }

  async function replay(): Promise<void> {
    if (!result || busy) return;
    const outcome = await post({ action: 'trace', tenantId, traceId: result.traceId });
    if (outcome.ok) setTraceData(outcome.data as TraceResponse);
  }

  const trace = result?.trace ?? null;

  return (
    <main className="stage-shell">
      <header className="stage-header">
        <h1>阶段 4 · 多 Agent 编排 + Eval + 观测 + 安全</h1>
        <p>
          纯本地、确定性的多 Agent 系统：supervisor 分派 → researcher 列证据 → analyst 做结构化分析与风险分级 →
          writer 成稿 → supervisor 汇总。内置黄金集评测、mock LLM-as-judge、可回放 trace，以及工具白名单、
          输出脱敏与租户隔离。全程无外部 API、无 API Key、无新增依赖。
        </p>
      </header>

      <div className="stage-grid">
        <div>
          <section className="stage-card">
            <h2>发起一次任务</h2>
            <form
              className="stage-row"
              onSubmit={event => {
                event.preventDefault();
                void run(task);
              }}
            >
              <input
                className="stage-input"
                value={task}
                onChange={event => setTask(event.target.value)}
                placeholder="例如：分析退款政策的风险"
                maxLength={500}
                disabled={busy !== null}
                aria-label="任务描述"
              />
              <select
                className={`stage-input ${styles.tenantSelect}`}
                value={tenantId}
                onChange={event => setTenantId(event.target.value)}
                disabled={busy !== null}
                aria-label="租户"
              >
                {TENANTS.map(tenant => (
                  <option key={tenant.id} value={tenant.id}>
                    {tenant.label}
                  </option>
                ))}
              </select>
              <button className="stage-button" type="submit" disabled={busy !== null || !task.trim()}>
                {busy === 'run' ? '运行中…' : '运行流水线'}
              </button>
              <button
                className="stage-button secondary"
                type="button"
                onClick={() => void evaluate()}
                disabled={busy !== null}
              >
                {busy === 'eval' ? '评测中…' : '运行 Eval'}
              </button>
            </form>
            <div className="stage-row" style={{ marginTop: 12 }}>
              <span className={styles.meta}>示例：</span>
              {EXAMPLES.map(example => (
                <button
                  key={example}
                  type="button"
                  className="stage-tag"
                  onClick={() => void run(example)}
                  disabled={busy !== null}
                >
                  {example}
                </button>
              ))}
            </div>
          </section>

          {error && (
            <section className="stage-card" role="alert">
              <p className={styles.danger}>{error}</p>
            </section>
          )}

          {!result && !report && (
            <section className="stage-card">
              <h2>这个阶段演示了什么</h2>
              <ul className="stage-list">
                <li>角色分工与 handoff：复杂任务走完整流水线，简单任务由 supervisor 单 Agent 直接完成。</li>
                <li>Eval：内置黄金集，计算 exact / contains 命中率、角色与工具轨迹、延迟与确定性 judge 分数。</li>
                <li>观测：每次 run 生成带 span 的 trace，汇总 token / 费用 / 延迟，并可按 traceId 回放事件。</li>
                <li>安全：工具白名单、输出脱敏与危险指令拦截、按 tenantId 隔离 trace 与可用工具。</li>
              </ul>
            </section>
          )}

          {result && trace && (
            <>
              <section className="stage-card">
                <div className="stage-row">
                  <h2>运行概览</h2>
                  <span className="stage-tag">{result.mode === 'pipeline' ? '多 Agent 流水线' : '单 Agent'}</span>
                  {result.singleAgent && <span className="stage-tag">已跳过无意义多 Agent</span>}
                </div>
                <dl className="stage-kv" style={{ marginTop: 10 }}>
                  <dt>traceId</dt>
                  <dd className={styles.meta}>{result.traceId}</dd>
                  <dt>租户</dt>
                  <dd>{result.tenantId}</dd>
                  <dt>角色轨迹</dt>
                  <dd>{trace.summary.roles.map(role => ROLE_LABELS[role]).join(' → ')}</dd>
                  <dt>Span 数</dt>
                  <dd>{trace.summary.spanCount}</dd>
                  <dt>总 token</dt>
                  <dd className="stage-score">{trace.summary.totalTokens}</dd>
                  <dt>总费用估算</dt>
                  <dd className="stage-score">¥ {trace.summary.totalCostCNY.toFixed(6)}</dd>
                  <dt>总延迟（模拟）</dt>
                  <dd className="stage-score">{trace.summary.totalDurationMs} ms</dd>
                </dl>
                <div className="stage-row" style={{ marginTop: 12 }}>
                  <button
                    className="stage-button secondary"
                    type="button"
                    onClick={() => void replay()}
                    disabled={busy !== null}
                  >
                    {busy === 'trace' ? '回放中…' : '按 traceId 回放事件'}
                  </button>
                </div>
              </section>

              <section className="stage-card">
                <div className="stage-row">
                  <h2>角色 handoff 时间线</h2>
                  <span className="stage-tag">{result.handoffs.length} 次交接</span>
                </div>
                {result.handoffs.length === 0 ? (
                  <p className={styles.empty}>单 Agent 模式无需跨角色交接。</p>
                ) : (
                  <ol className={styles.timeline}>
                    {result.handoffs.map(handoff => (
                      <li
                        key={handoff.id}
                        className={`${styles.event} ${ROLE_CLASS[handoff.from]}`}
                      >
                        <span className={styles.eventDot} aria-hidden="true" />
                        <div className={styles.eventTitle}>
                          <strong>
                            {ROLE_LABELS[handoff.from]} → {ROLE_LABELS[handoff.to]}
                          </strong>
                          <time className={styles.eventTime} dateTime={handoff.at}>
                            {fmt(handoff.at)}
                          </time>
                        </div>
                        <p className={styles.eventDetail}>{handoff.message}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              <section className="stage-card">
                <h2>Trace spans</h2>
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Span</th>
                        <th>角色</th>
                        <th>状态</th>
                        <th>耗时</th>
                        <th>Token</th>
                        <th>费用（¥）</th>
                      </tr>
                    </thead>
                    <tbody>
                      {trace.spans.map(span => (
                        <tr key={span.id}>
                          <td>
                            <span className={styles.meta}>{span.id} · </span>
                            {span.name}
                          </td>
                          <td>
                            <span className={`${styles.roleTag} ${ROLE_CLASS[span.role]}`}>
                              {span.role}
                            </span>
                          </td>
                          <td>
                            <span className={STATUS_CLASS[span.status]}>
                              {STATUS_LABELS[span.status]}
                            </span>
                          </td>
                          <td className={styles.num}>{span.durationMs} ms</td>
                          <td className={styles.num}>{span.tokens}</td>
                          <td className={styles.num}>{span.costEstimateCNY.toFixed(6)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className={styles.note}>
                  汇总：{trace.summary.spanCount} 个 span · {trace.summary.totalTokens} token · ¥
                  {trace.summary.totalCostCNY.toFixed(6)} · {trace.summary.totalDurationMs} ms
                  （token / 费用 / 耗时均由确定性规则估算，未产生真实账单）。
                </p>
              </section>

              <section className="stage-card">
                <h2>证据与分析</h2>
                <h3>证据（{result.evidence.length}）</h3>
                <ul className="stage-list">
                  {result.evidence.map(item => (
                    <li key={item.id}>
                      <span className="stage-tag">{item.id}</span> <strong>{item.title}</strong>{' '}
                      <span className="stage-score">相关度 {item.score.toFixed(2)}</span>
                      <div className={styles.meta}>{item.snippet}</div>
                    </li>
                  ))}
                </ul>
                {result.analysis && (
                  <>
                    <h3 style={{ marginTop: 16 }}>结构化分析</h3>
                    <p className={styles.note}>{result.analysis.summary}</p>
                    <ul className="stage-list">
                      {result.analysis.risks.map((risk, index) => (
                        <li key={`${risk.category}-${index}`}>
                          <span className={riskClass(risk.level)}>[{risk.level}]</span>{' '}
                          <strong>{risk.category}</strong>：{risk.description}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>

              <section className="stage-card">
                <h2>最终输出</h2>
                <pre className="stage-pre">{result.finalOutput}</pre>
              </section>

              <section className="stage-card">
                <h2>工具调用与安全边界</h2>
                <div className="stage-row">
                  <span className="stage-tag">白名单：{result.security.toolWhitelist.join(' / ') || '无'}</span>
                  {result.security.blockedTools.map(tool => (
                    <span key={tool} className={styles.statusBlocked}>
                      拦截 {tool}
                    </span>
                  ))}
                </div>
                {result.toolCalls.length > 0 && (
                  <div className={styles.tableWrap} style={{ marginTop: 12 }}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th>工具</th>
                          <th>调用者</th>
                          <th>白名单</th>
                          <th>结果</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.toolCalls.map(call => {
                          const role = call.tool === 'searchCorpus'
                            ? 'researcher/supervisor'
                            : call.tool === 'analyzeRisk'
                              ? 'analyst'
                              : 'writer';
                          return (
                            <tr key={call.id}>
                              <td>{call.tool}</td>
                              <td>{role}</td>
                              <td>
                                <span className={call.allowed ? styles.statusOk : styles.statusBlocked}>
                                  {call.allowed ? '允许' : '拒绝'}
                                </span>
                              </td>
                              <td>
                                <span className={call.ok ? styles.statusOk : styles.statusError}>
                                  {call.ok ? '成功' : (call.reason ?? '失败')}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                <ul className="stage-list" style={{ marginTop: 12 }}>
                  {result.security.notes.map(note => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
                {result.security.redactions.length > 0 && (
                  <p className={styles.note}>
                    脱敏命中：{result.security.redactions.join('、')}
                  </p>
                )}
                {result.security.blockedInstructions.length > 0 && (
                  <p className={styles.danger}>
                    已阻止危险指令：{result.security.blockedInstructions.join('、')}
                  </p>
                )}
              </section>

              {traceData && (
                <section className="stage-card">
                  <div className="stage-row">
                    <h2>事件回放（traceId: {traceData.trace.traceId}）</h2>
                    <span className="stage-tag">{traceData.replay.length} 个事件</span>
                  </div>
                  <ol className={styles.timeline} style={{ marginTop: 10 }}>
                    {traceData.replay.map(event => (
                      <li key={event.seq} className={styles.event}>
                        <span className={styles.eventDot} aria-hidden="true" />
                        <div className={styles.eventTitle}>
                          <strong>#{event.seq} {event.name}</strong>
                          <span className="stage-tag">{event.type}</span>
                          {event.role && <span className={styles.meta}>{event.role}</span>}
                          <time className={styles.eventTime} dateTime={event.at}>
                            {fmt(event.at)}
                          </time>
                        </div>
                        {event.payload !== undefined && (
                          <pre className="stage-pre" style={{ marginTop: 6 }}>
                            {pretty(event.payload)}
                          </pre>
                        )}
                      </li>
                    ))}
                  </ol>
                </section>
              )}
            </>
          )}

          {report && (
            <>
              <section className="stage-card">
                <div className="stage-row">
                  <h2>Eval 总报告</h2>
                  <span className="stage-tag">{report.caseCount} 条黄金集</span>
                  <span className={styles.meta}>{fmt(report.generatedAt)}</span>
                </div>
                <div className={styles.scoreGrid}>
                  <div className={styles.metric}>
                    <span className={styles.metricLabel}>通过率</span>
                    <span
                      className={`${styles.metricValue} ${report.passRate >= 0.8 ? styles.good : styles.bad}`}
                    >
                      {pct(report.passRate)}
                    </span>
                  </div>
                  <div className={styles.metric}>
                    <span className={styles.metricLabel}>Judge 平均分</span>
                    <span className={styles.metricValue}>{report.avgJudgeScore.toFixed(1)}</span>
                  </div>
                  <div className={styles.metric}>
                    <span className={styles.metricLabel}>Exact 命中率</span>
                    <span className={styles.metricValue}>{pct(report.avgExactHitRate)}</span>
                  </div>
                  <div className={styles.metric}>
                    <span className={styles.metricLabel}>Contains 命中率</span>
                    <span className={styles.metricValue}>{pct(report.avgContainsHitRate)}</span>
                  </div>
                  <div className={styles.metric}>
                    <span className={styles.metricLabel}>角色轨迹准确率</span>
                    <span className={styles.metricValue}>{pct(report.roleAccuracy)}</span>
                  </div>
                  <div className={styles.metric}>
                    <span className={styles.metricLabel}>工具轨迹准确率</span>
                    <span className={styles.metricValue}>{pct(report.toolAccuracy)}</span>
                  </div>
                  <div className={styles.metric}>
                    <span className={styles.metricLabel}>平均延迟</span>
                    <span className={styles.metricValue}>{report.avgLatencyMs}ms</span>
                  </div>
                  <div className={styles.metric}>
                    <span className={styles.metricLabel}>总费用估算</span>
                    <span className={styles.metricValue}>¥{report.avgCostCNY.toFixed(6)}</span>
                  </div>
                </div>
                <p className={styles.note}>
                  judge 为确定性规则打分（contains 35 + exact 10 + 角色轨迹 15 + 工具轨迹 15 +
                  证据 10 + 风险 10 + span 全正常 5），未调用任何模型。
                </p>
              </section>

              <section className="stage-card">
                <h2>每条黄金集详情</h2>
                {report.details.map(detail => (
                  <div key={detail.case.id} className={styles.caseRow}>
                    <div className={styles.caseHead}>
                      <strong>{detail.case.id}</strong>
                      <span className={detail.metric.passed ? styles.pass : styles.fail}>
                        {detail.metric.passed ? 'PASS' : 'FAIL'}
                      </span>
                      <span className="stage-tag">{detail.case.tenantId}</span>
                      <span className={styles.meta}>{detail.case.task}</span>
                      <span className="stage-score">judge {detail.metric.judgeScore}</span>
                    </div>
                    <p className={styles.note}>
                      exact {detail.metric.exactHit ? '命中' : '未命中'} · contains{' '}
                      {(detail.metric.containsHitRate * 100).toFixed(0)}% · 角色
                      {detail.metric.roleTrajectoryOk ? '✓' : '✗'} · 工具
                      {detail.metric.toolTrajectoryOk ? '✓' : '✗'} · 延迟{' '}
                      {detail.metric.latencyMs}ms
                    </p>
                    <ul className={styles.judgeList}>
                      {detail.judgeReason.map((reason, index) => (
                        <li key={index}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </section>

              <section className="stage-card">
                <div className="stage-row">
                  <h2>回归失败列表</h2>
                  <span className="stage-tag">{report.regressions.length} 条</span>
                </div>
                {report.regressions.length === 0 ? (
                  <p className={styles.empty}>
                    当前黄金集全部通过；任一失败样例会自动沉淀到这里，并在多次评测中累计失败次数。
                  </p>
                ) : (
                  report.regressions.map(regression => (
                    <div key={regression.id} className={styles.regression}>
                      <div className={styles.regressionTitle}>
                        <span className="stage-tag">{regression.caseId}</span>
                        <span className={styles.meta}>{regression.task}</span>
                        <span className={styles.badge}>失败 {regression.times} 次</span>
                      </div>
                      <p className={styles.regressionReason}>{regression.reason}</p>
                      <p className={styles.meta}>最近失败：{fmt(regression.failedAt)}</p>
                    </div>
                  ))
                )}
              </section>
            </>
          )}
        </div>

        <aside className="stage-aside">
          <section className="stage-card">
            <h3>多 Agent 角色分工</h3>
            <ul className="stage-list">
              <li><strong>supervisor</strong>：接收任务、拆解计划、判定复杂度、最终汇总。</li>
              <li><strong>researcher</strong>：调用检索工具，仅交付可核查证据。</li>
              <li><strong>analyst</strong>：结构化分析、风险识别与分级。</li>
              <li><strong>writer</strong>：依据证据与分析撰写成稿。</li>
              <li>简单任务由 supervisor 单 Agent 直接完成，避免无意义多 Agent。</li>
            </ul>
          </section>

          <section className="stage-card">
            <h3>观测与费用</h3>
            <ul className="stage-list">
              <li>每次 run 生成 trace：span 含名称、角色、起止时间、durationMs、tokens、费用与状态。</li>
              <li>汇总总 token / 费用 / 延迟，支持按 traceId 回放事件序列。</li>
              <li>token 与费用为确定性估算，未产生真实账单。</li>
            </ul>
          </section>

          <section className="stage-card">
            <h3>安全边界</h3>
            <ul className="stage-list">
              <li><strong>工具白名单</strong>：非白名单工具在入口直接拒绝，租户间可用工具不同。</li>
              <li><strong>输出过滤</strong>：脱敏手机号 / 邮箱 / 密钥，阻止明显危险指令与提示注入。</li>
              <li><strong>租户隔离</strong>：trace 按 tenantId 存储；读取他人 trace 返回 403。</li>
              <li>全流程本地确定性逻辑，无外部 API、无 API Key。</li>
            </ul>
          </section>

          <section className="stage-card">
            <h3>API 契约</h3>
            <pre className="stage-pre">
{`POST /api/stage4
{ action: 'run'|'eval'|'trace',
  task?, tenantId?, traceId? }

run   -> { status:'ok', result }
eval  -> { status:'ok', report }
trace -> { status:'ok', trace, replay }

400 非法参数
403 越权读 trace
404 trace 不存在`}
            </pre>
          </section>
        </aside>
      </div>
    </main>
  );
}
