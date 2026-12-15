'use client';

import { useState } from 'react';
import type { Citation, RagResponse } from '@/lib/stage2/types';
import styles from './rag.module.css';

const EXAMPLES = [
  '7 天无理由退款的条件是什么？',
  '订单满多少元包邮？',
  '电子发票多久能开出来？',
  '哪些情况不在保修范围内？',
  '今天天气怎么样？',
];

interface HighlightPart {
  text: string;
  hit: boolean;
}

/** highlight 用 **词** 标记命中词，这里拆成片段交给 React 安全渲染，不用 innerHTML。 */
function parseHighlight(highlight: string): HighlightPart[] {
  return highlight
    .split('**')
    .map((text, index) => ({ text, hit: index % 2 === 1 }))
    .filter(part => part.text.length > 0);
}

function SourceCard({
  citation,
  active,
  onSelect,
}: {
  citation: Citation;
  active: boolean;
  onSelect: (index: number) => void;
}) {
  const parts = parseHighlight(citation.highlight);
  const hits = Array.from(new Set(parts.filter(part => part.hit).map(part => part.text)));

  return (
    <article
      id={`rag-source-${citation.index}`}
      className={`${styles.sourceCard} ${active ? styles.sourceActive : ''}`}
      onClick={() => onSelect(citation.index)}
    >
      <div className="stage-row">
        <span className={styles.sourceIndex}>[{citation.index}]</span>
        <strong>{citation.title}</strong>
        <span className="stage-tag">{citation.section}</span>
        <span className={styles.score}>
          相关度 <span className="stage-score">{citation.score.toFixed(3)}</span>
        </span>
      </div>
      <p className={styles.snippet}>
        {parts.map((part, index) =>
          part.hit ? (
            <mark key={index} className={styles.mark}>{part.text}</mark>
          ) : (
            <span key={index}>{part.text}</span>
          ),
        )}
      </p>
      <div className="stage-row">
        <span className={styles.meta}>{citation.docId} · {citation.id}</span>
        {hits.map(hit => (
          <span key={hit} className={styles.hit}>命中：{hit}</span>
        ))}
      </div>
    </article>
  );
}

export default function Stage2Page() {
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState<RagResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  async function ask(text: string) {
    const value = text.trim();
    if (!value || loading) return;

    setQuestion(value);
    setLoading(true);
    setError(null);
    setActiveIndex(null);

    try {
      const response = await fetch('/api/rag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: value }),
      });
      const data = (await response.json()) as RagResponse & { error?: string };

      if (!response.ok) {
        setError(data.error ?? '请求失败，请稍后再试。');
        setResult(null);
        return;
      }
      setResult(data);
    } catch {
      setError('网络异常，请稍后再试。');
      setResult(null);
    } finally {
      setLoading(false);
    }
  }

  function jumpToCitation(index: number) {
    setActiveIndex(index);
    document.getElementById(`rag-source-${index}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }

  function renderAnswer(answer: string) {
    return answer.split(/(\[\d+\])/g).map((part, index) => {
      const marker = /^\[(\d+)\]$/.exec(part);
      if (!marker) return <span key={index}>{part}</span>;

      const citationIndex = Number(marker[1]);
      const citation = result?.citations.find(item => item.index === citationIndex);
      const className = [
        styles.cite,
        activeIndex === citationIndex ? styles.citeActive : '',
        citation ? '' : styles.citeMissing,
      ]
        .filter(Boolean)
        .join(' ');

      return (
        <button
          key={index}
          type="button"
          className={className}
          disabled={!citation}
          title={citation ? `${citation.title} · ${citation.section}` : '未找到对应来源'}
          aria-label={`跳转到引用 ${citationIndex}`}
          onClick={() => citation && jumpToCitation(citationIndex)}
        >
          {part}
        </button>
      );
    });
  }

  return (
    <main className="stage-shell">
      <header className="stage-header">
        <h1>阶段 2 · 带引用溯源的文档 RAG</h1>
        <p>
          纯本地、确定性的检索增强回答：文档切块 → 字符 n-gram 哈希向量 → 余弦召回 →
          词面重叠 rerank → 带 [n] 引用编号的摘要式答案。检索不到依据时会明确说明，而不是编造。
        </p>
      </header>

      <div className="stage-grid">
        <div>
          <section className="stage-card">
            <h2>向知识库提问</h2>
            <form
              className="stage-row"
              onSubmit={event => {
                event.preventDefault();
                void ask(question);
              }}
            >
              <input
                className="stage-input"
                value={question}
                onChange={event => setQuestion(event.target.value)}
                placeholder="例如：7 天无理由退款的条件是什么？"
                maxLength={500}
                disabled={loading}
                aria-label="问题"
              />
              <button className="stage-button" type="submit" disabled={loading || !question.trim()}>
                {loading ? '检索中…' : '检索并回答'}
              </button>
            </form>
            <div className={styles.examples}>
              <span className={styles.hint}>示例问题（最后一个用于演示幻觉防护）：</span>
              <div className="stage-row">
                {EXAMPLES.map(example => (
                  <button
                    key={example}
                    type="button"
                    className={styles.example}
                    onClick={() => void ask(example)}
                    disabled={loading}
                  >
                    {example}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {error && (
            <section className="stage-card" role="alert">
              <p className={styles.error}>{error}</p>
            </section>
          )}

          {result ? (
            <>
              <section className="stage-card">
                <div className="stage-row">
                  <h2>回答</h2>
                  <span className="stage-tag">
                    {result.citations.length > 0
                      ? `${result.citations.length} 条引用`
                      : '未达引用阈值'}
                  </span>
                </div>
                <div className={styles.answer} aria-live="polite">
                  {renderAnswer(result.answer)}
                </div>
              </section>

              <section className="stage-card">
                <h2>来源卡片</h2>
                {result.citations.length === 0 ? (
                  <p className={styles.hint}>没有达到引用阈值的来源，上方回答未引用任何文档。</p>
                ) : (
                  result.citations.map(citation => (
                    <SourceCard
                      key={citation.id}
                      citation={citation}
                      active={activeIndex === citation.index}
                      onSelect={jumpToCitation}
                    />
                  ))
                )}
              </section>

              <section className="stage-card">
                <h2>检索明细</h2>
                <dl className="stage-kv">
                  <dt>切块总数</dt>
                  <dd>{result.metrics.chunkCount}</dd>
                  <dt>召回条数</dt>
                  <dd>{result.metrics.retrievedCount}</dd>
                  <dt>耗时</dt>
                  <dd>{result.metrics.latencyMs} ms</dd>
                  <dt>策略</dt>
                  <dd>{result.metrics.strategy}</dd>
                </dl>
                <details className={styles.details}>
                  <summary>展开召回的 chunk 原文</summary>
                  <ul className="stage-list">
                    {result.retrieved.map(chunk => (
                      <li key={chunk.chunkId}>
                        <div className="stage-row">
                          <span className="stage-tag">{chunk.chunkId}</span>
                          <span className={styles.meta}>{chunk.title} · {chunk.section}</span>
                          <span className="stage-score">{chunk.score.toFixed(3)}</span>
                        </div>
                        <pre className="stage-pre">{chunk.text}</pre>
                      </li>
                    ))}
                  </ul>
                </details>
              </section>
            </>
          ) : (
            <section className="stage-card">
              <h2>回答是怎么来的</h2>
              <ul className="stage-list">
                <li>每个答案句都来自某个 chunk 的原文摘录，句尾 [n] 指向对应的来源卡片。</li>
                <li>点击答案里的 [n] 可跳到来源卡片，命中词会高亮显示。</li>
                <li>相关度分数来自「向量余弦 × 0.65 + 词面重叠 × 0.35」的确定性计算。</li>
                <li>最后一个示例问题在知识库中没有依据，用于验证幻觉防护。</li>
              </ul>
            </section>
          )}
        </div>

        <aside className="stage-aside">
          <section className="stage-card">
            <h3>知识边界</h3>
            <ul className="stage-list">
              <li>只依据内置的 4 篇文档回答，不联网、不查订单、不调用模型。</li>
              <li>检索分数低于阈值时不引用、不给结论，并明确告知没有依据。</li>
              <li>答案是对原文句子的摘录式重组，不生成文档之外的事实。</li>
              <li>哈希向量与切块算法是确定性的：同一问题永远得到同一结果。</li>
            </ul>
          </section>

          <section className="stage-card">
            <h3>本地 RAG 链路</h3>
            <ol className="stage-list">
              <li>按段落与句子切块，保留 docId / section。</li>
              <li>中文单字 + 二元组、英文数字词做 token，带符号哈希投影到 256 维。</li>
              <li>L2 归一化后余弦召回，再用词面重叠分 rerank。</li>
              <li>取达标的前 3 条生成带 [1] [2] 的答案与来源卡片。</li>
            </ol>
          </section>
        </aside>
      </div>
    </main>
  );
}
