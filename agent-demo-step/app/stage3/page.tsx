'use client';

import { useState } from 'react';
import type {
  AgentEventKind,
  AgentRequest,
  PlanStepStatus,
  SessionState,
  SessionStatus,
} from '@/lib/stage3/types';
import styles from './agent3.module.css';

const EXAMPLES = ['新产品上线发布公告', '退款政策更新说明', '年度合规报告'];

const STATUS_LABELS: Record<SessionStatus, string> = {
  running: '执行中',
  awaiting_approval: '等待人工审批',
  completed: '已完成',
  rejected: '已终止',
};

const STATUS_CLASS: Record<SessionStatus, string> = {
  running: styles.statusRunning,
  awaiting_approval: styles.statusAwait,
  completed: styles.statusDone,
  rejected: styles.statusRejected,
};

const KIND_LABELS: Record<AgentEventKind, string> = {
  plan: '计划',
  thought: '思考',
  action: '行动',
  observation: '观察',
  checkpoint: '暂停点',
  human: '人工',
  final: '终态',
};

const KIND_CLASS: Record<AgentEventKind, string> = {
  plan: styles.ePlan,
  thought: styles.eThought,
  action: styles.eAction,
  observation: styles.eObservation,
  checkpoint: styles.eCheckpoint,
  human: styles.eHuman,
  final: styles.eFinal,
};

const PLAN_LABELS: Record<PlanStepStatus, string> = {
  pending: '待执行',
  in_progress: '执行中',
  done: '已完成',
  skipped: '已跳过',
};

function pretty(value: unknown): string {
  if (value === undefined) return '';
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function fmt(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleTimeString('zh-CN', { hour12: false });
}

function planClass(status: PlanStepStatus): string {
  if (status === 'done') return styles.stepDone;
  if (status === 'skipped') return styles.stepSkipped;
  if (status === 'in_progress') return styles.stepActive;
  return '';
}

export default function Stage3Page() {
  const [topic, setTopic] = useState('');
  const [note, setNote] = useState('');
  const [session, setSession] = useState<SessionState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(body: AgentRequest): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/agent3', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await response.json()) as SessionState & { error?: string };
      if (!response.ok) {
        setError(data.error ?? '请求失败，请稍后再试。');
        return;
      }
      setSession(data);
    } catch {
      setError('网络异常，请稍后再试。');
    } finally {
      setBusy(false);
    }
  }

  function start(text: string): void {
    const value = text.trim();
    if (!value || busy) return;
    setTopic(value);
    setSession(null);
    setNote('');
    void send({ action: 'start', topic: value });
  }

  function act(action: 'approve' | 'reject' | 'revise'): void {
    if (!session || busy) return;
    if (action === 'revise' && !note.trim()) return;
    void send({ sessionId: session.sessionId, action, ...(action === 'revise' ? { note } : {}) });
    if (action === 'revise') setNote('');
  }

  const awaiting = session?.status === 'awaiting_approval';
  const draft = session?.draft ?? null;
  const finalReport = session?.finalReport ?? null;

  return (
    <main className="stage-shell">
      <header className="stage-header">
        <h1>阶段 3 · 可暂停审批的 Human-in-the-loop 单 Agent</h1>
        <p>
          纯本地、确定性的 ReAct / Plan-and-Execute 混合单 Agent：规划步骤 → 调用 MCP 风格只读工具检索资料 →
          汇总草稿 → 在 checkpoint 暂停等待人审。只有 approve 后才解锁写工具 publishReport；reject 终止，revise
          带备注重新汇总。全程无外部 API、无 API Key。
        </p>
      </header>

      <div className="stage-grid">
        <div>
          <section className="stage-card">
            <h2>发起一个发布任务</h2>
            <form
              className="stage-row"
              onSubmit={event => {
                event.preventDefault();
                start(topic);
              }}
            >
              <input
                className="stage-input"
                value={topic}
                onChange={event => setTopic(event.target.value)}
                placeholder="例如：新产品上线发布公告"
                maxLength={200}
                disabled={busy}
                aria-label="主题"
              />
              <button className="stage-button" type="submit" disabled={busy || !topic.trim()}>
                {busy ? '执行中…' : '开始'}
              </button>
            </form>
            <div className="stage-row" style={{ marginTop: 12 }}>
              <span className={styles.meta}>示例：</span>
              {EXAMPLES.map(example => (
                <button
                  key={example}
                  type="button"
                  className="stage-tag"
                  onClick={() => start(example)}
                  disabled={busy}
                >
                  {example}
                </button>
              ))}
            </div>
          </section>

          {error && (
            <section className="stage-card" role="alert">
              <p className={styles.noteLine}>{error}</p>
            </section>
          )}

          {!session && (
            <section className="stage-card">
              <h2>这个阶段演示了什么</h2>
              <ul className="stage-list">
                <li>单 Agent 混合架构：先 Plan 出 5 步计划，再用 ReAct 的「思考 → 行动 → 观察」两轮检索。</li>
                <li>完整的 HITL 状态机：start → 等待审批 → approve / reject / revise。</li>
                <li>checkpoint / memory：内存 session store 记录计划、事件、草稿、工具结果与最终报告。</li>
                <li>MCP 风格工具层：白名单 + 读写权限分离，publishReport 未审批调用会被拒绝。</li>
              </ul>
            </section>
          )}

          {session && (
            <>
              <section className="stage-card">
                <div className="stage-row">
                  <h2>会话状态</h2>
                  <span className={`stage-tag ${STATUS_CLASS[session.status]}`}>
                    {STATUS_LABELS[session.status]}
                  </span>
                  <span className={styles.meta}>{session.sessionId}</span>
                </div>
                <dl className="stage-kv">
                  <dt>主题</dt>
                  <dd>{session.topic}</dd>
                  <dt>当前步骤</dt>
                  <dd>
                    {session.step} / {session.plan.length} ·{' '}
                    {session.plan[session.step - 1]?.title ?? '—'}
                  </dd>
                  <dt>草稿版本</dt>
                  <dd>第 {session.revision + 1} 版{session.revision > 0 ? '（已按备注修订）' : ''}</dd>
                  <dt>最后更新</dt>
                  <dd>{fmt(session.updatedAt)}</dd>
                </dl>
              </section>

              {awaiting && (
                <section className="stage-card">
                  <h2>人工审批（HITL 暂停点）</h2>
                  <p className={styles.answer}>
                    草稿已生成，流程暂停在此。确认无误点击 Approve 解锁发布工具；Reject 直接终止；如需修改，
                    填写备注后点击 Revise 重新汇总。
                  </p>
                  <textarea
                    className={`stage-input ${styles.noteBox}`}
                    value={note}
                    onChange={event => setNote(event.target.value)}
                    placeholder="修订备注，例如：补充合规审核结论，并删去绝对化表述"
                    maxLength={500}
                    disabled={busy}
                    aria-label="修订备注"
                  />
                  <div className="stage-row">
                    <button
                      className="stage-button"
                      type="button"
                      onClick={() => act('approve')}
                      disabled={busy}
                    >
                      Approve · 通过并发布
                    </button>
                    <button
                      className="stage-button secondary"
                      type="button"
                      onClick={() => act('reject')}
                      disabled={busy}
                    >
                      Reject · 终止
                    </button>
                    <button
                      className="stage-button secondary"
                      type="button"
                      onClick={() => act('revise')}
                      disabled={busy || !note.trim()}
                    >
                      Revise · 带备注重做
                    </button>
                  </div>
                </section>
              )}

              {session.status === 'completed' && finalReport && (
                <section className="stage-card">
                  <h2>审批结果</h2>
                  <p className={styles.answer}>审批已通过，报告已由 publishReport 发布。</p>
                  <div className="stage-row">
                    <button
                      className="stage-button secondary"
                      type="button"
                      onClick={() => start(session.topic)}
                      disabled={busy}
                    >
                      用相同主题重新演示
                    </button>
                  </div>
                </section>
              )}

              {session.status === 'rejected' && (
                <section className="stage-card">
                  <h2>审批结果</h2>
                  <p className={styles.noteLine}>流程已终止，publishReport 从未被调用，没有内容被发布。</p>
                  <div className="stage-row">
                    <button
                      className="stage-button secondary"
                      type="button"
                      onClick={() => start(session.topic)}
                      disabled={busy}
                    >
                      重新演示
                    </button>
                  </div>
                </section>
              )}

              <section className="stage-card">
                <h2>Checkpoint 时间线</h2>
                <ol className={styles.timeline}>
                  {session.events.map(event => (
                    <li
                      key={event.id}
                      className={`${styles.event} ${KIND_CLASS[event.kind]}`}
                    >
                      <span className={styles.eventDot} aria-hidden="true" />
                      <div className={styles.eventTitle}>
                        <strong>{event.title}</strong>
                        <span className={styles.kind}>{KIND_LABELS[event.kind]}</span>
                        <time className={styles.eventTime} dateTime={event.at}>
                          {fmt(event.at)}
                        </time>
                      </div>
                      <p className={styles.eventDetail}>{event.detail}</p>
                    </li>
                  ))}
                </ol>
              </section>

              <section className="stage-card">
                <h2>执行计划（Plan-and-Execute）</h2>
                <ol className="stage-list">
                  {session.plan.map((step, index) => (
                    <li key={step.id} className={planClass(step.status)}>
                      <span className={styles.stepLabel}>{PLAN_LABELS[step.status]}</span>
                      {index + 1}. {step.title}
                      {index + 1 === session.step && session.status !== 'completed' && (
                        <span className="stage-tag" style={{ marginLeft: 8 }}>
                          当前
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              </section>

              <section className="stage-card">
                <div className="stage-row">
                  <h2>工具调用记录</h2>
                  <span className="stage-tag">{session.toolResults.length} 次调用</span>
                </div>
                {session.toolResults.length === 0 ? (
                  <p className={styles.empty}>暂无工具调用。</p>
                ) : (
                  session.toolResults.map(call => (
                    <div key={call.id} className={styles.toolCall}>
                      <div className="stage-row">
                        <span className="stage-tag">{call.tool}</span>
                        <span className={call.allowed ? styles.allowed : styles.denied}>
                          {call.allowed ? '白名单允许' : '已拒绝'}
                        </span>
                        <span className={call.result.ok ? styles.allowed : styles.denied}>
                          {call.result.ok ? '成功' : '失败'}
                        </span>
                        <span className={styles.meta}>
                          {call.id} · {fmt(call.at)}
                        </span>
                      </div>
                      <details>
                        <summary>调用参数</summary>
                        <pre className="stage-pre">{pretty(call.args)}</pre>
                      </details>
                      <details>
                        <summary>返回结果</summary>
                        <pre className="stage-pre">{pretty(call.result)}</pre>
                      </details>
                    </div>
                  ))
                )}
              </section>

              {draft && (
                <section className="stage-card">
                  <div className="stage-row">
                    <h2>草稿（待人审）</h2>
                    <span className="stage-tag">第 {draft.revision + 1} 版</span>
                  </div>
                  <h3>{draft.title}</h3>
                  <p className={styles.answer}>{draft.summary}</p>
                  {draft.revisionNote && (
                    <p className={styles.noteLine}>人工修订意见：{draft.revisionNote}</p>
                  )}
                  <ul className="stage-list">
                    {draft.bullets.map((bullet, index) => (
                      <li key={index}>{bullet}</li>
                    ))}
                  </ul>
                  <details style={{ marginTop: 14 }}>
                    <summary>来源材料（{draft.sources.length}）</summary>
                    <ul className="stage-list" style={{ marginTop: 10 }}>
                      {draft.sources.map(source => (
                        <li key={source.id}>
                          <div className={styles.sourceRow}>
                            <span className="stage-tag">{source.id}</span>
                            <strong>{source.title}</strong>
                            <span className="stage-score">
                              相关度 {source.score.toFixed(3)}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </details>
                </section>
              )}

              {finalReport && (
                <section className="stage-card">
                  <div className="stage-row">
                    <h2>最终报告</h2>
                    <span className="stage-tag">{STATUS_LABELS[session.status]}</span>
                  </div>
                  <pre className={`stage-pre ${styles.finalBody}`}>{finalReport.body}</pre>
                  <dl className="stage-kv" style={{ marginTop: 14 }}>
                    <dt>回执号</dt>
                    <dd className="stage-score">{finalReport.receiptId}</dd>
                    <dt>发布时间</dt>
                    <dd>{fmt(finalReport.publishedAt)}</dd>
                    <dt>发布工具</dt>
                    <dd>{finalReport.tool}</dd>
                  </dl>
                </section>
              )}
            </>
          )}
        </div>

        <aside className="stage-aside">
          <section className="stage-card">
            <h3>工具白名单与权限边界</h3>
            <ul className="stage-list">
              <li>
                <strong>mcpSearch</strong> · 只读，检索本地 mock 资料；任何阶段可调用，无副作用。
              </li>
              <li>
                <strong>publishReport</strong> · 写入，仅在人工 approve 后解锁；未审批调用被工具层拒绝。
              </li>
              <li>非白名单工具在 callTool 入口直接拒绝，不引入真实 MCP SDK 或网络请求。</li>
            </ul>
          </section>

          <section className="stage-card">
            <h3>HITL 状态机</h3>
            <ol className="stage-list">
              <li>start → 检索 → 汇总 → 暂停等待审批</li>
              <li>approve → 解锁 publishReport → 输出最终报告</li>
              <li>reject → 终止，不调用发布工具</li>
              <li>revise（带备注）→ 重新检索汇总 → 再次等待审批</li>
            </ol>
          </section>

          <section className="stage-card">
            <h3>记忆与 checkpoint</h3>
            <p className={styles.empty}>
              每次请求都返回完整 session state：sessionId、status、step、plan、events、draft、
              finalReport、toolResults。会话保存在进程内存中，用返回的 sessionId 继续后续操作。
            </p>
          </section>
        </aside>
      </div>
    </main>
  );
}
