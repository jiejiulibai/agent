import { splitSentences } from './chunk';
import { cosine, embed, lexicalScore, tokenize } from './embedding';
import type { Chunk, Citation, RetrievedChunk } from './types';

/** 低于该 rerank 分数的 chunk 不进入引用，触发「无依据」回答。 */
export const MIN_CITATION_SCORE = 0.22;

const TOP_K_RETRIEVE = 6;
const MAX_CITATIONS = 3;
const VECTOR_WEIGHT = 0.65;
const LEXICAL_WEIGHT = 0.35;

const NO_EVIDENCE_ANSWER =
  '抱歉，根据当前内置知识库，我没有检索到与这个问题相关的可靠依据，因此无法给出有依据的回答。' +
  '请换一种问法，或询问退款、配送与物流、发票、保修范围内的内容。缺乏依据时我不会编造答案。';

export interface ScoredChunk {
  chunk: Chunk;
  vectorScore: number;
  lexicalScore: number;
  /** 最终 rerank 分数，0~1 */
  score: number;
}

export interface RetrievalResult {
  candidates: ScoredChunk[];
  citable: ScoredChunk[];
  questionTokens: string[];
}

/** 向量召回 -> 词面重叠 rerank -> 阈值过滤，全程确定性。 */
export function retrieve(chunks: Chunk[], question: string): RetrievalResult {
  const questionTokens = tokenize(question);
  const questionVector = embed(question);

  const scored: ScoredChunk[] = chunks
    .map(chunk => {
      const vectorScore = cosine(questionVector, chunk.vector);
      const overlap = lexicalScore(questionTokens, chunk.tokens);
      const score = Number(
        (vectorScore * VECTOR_WEIGHT + overlap * LEXICAL_WEIGHT).toFixed(4),
      );
      return { chunk, vectorScore, lexicalScore: overlap, score };
    })
    .filter(item => item.score > 0)
    .sort((left, right) => right.score - left.score || left.chunk.chunkId.localeCompare(right.chunk.chunkId));

  return {
    candidates: scored.slice(0, TOP_K_RETRIEVE),
    citable: scored.filter(item => item.score >= MIN_CITATION_SCORE).slice(0, MAX_CITATIONS),
    questionTokens,
  };
}

/** 从 chunk 中挑出与问题词面重叠最多的句子作为证据。 */
function bestSentence(text: string, questionTokens: string[]): string {
  const sentences = splitSentences(text);
  if (sentences.length === 0) return text.slice(0, 150);

  let best = sentences[0];
  let bestHits = -1;
  for (const sentence of sentences) {
    const sentenceTokens = new Set(tokenize(sentence));
    let hits = 0;
    for (const token of questionTokens) {
      if (sentenceTokens.has(token)) hits += token.length >= 2 ? 2 : 1;
    }
    if (hits > bestHits) {
      bestHits = hits;
      best = sentence;
    }
  }

  return best.length > 170 ? `${best.slice(0, 170)}…` : best;
}

/** 在问题 token 中筛选出确实出现在证据里的词，用于高亮命中词。 */
function matchedTerms(snippet: string, questionTokens: string[]): string[] {
  const unique = Array.from(new Set(questionTokens));
  const multi = unique.filter(token => token.length >= 2 && snippet.includes(token));
  const pool = multi.length > 0 ? multi : unique.filter(token => snippet.includes(token)).slice(0, 3);

  return pool.sort((a, b) => b.length - a.length).slice(0, 8);
}

/** 用 **term** 标记命中词；采用不重叠区间，避免嵌套标记破坏前端解析。 */
export function buildHighlight(snippet: string, terms: string[]): string {
  const ranges: Array<{ start: number; end: number }> = [];

  for (const term of terms) {
    let from = 0;
    while (from <= snippet.length - term.length) {
      const start = snippet.indexOf(term, from);
      if (start === -1) break;
      const end = start + term.length;
      const overlapped = ranges.some(range => start < range.end && end > range.start);
      if (!overlapped) ranges.push({ start, end });
      from = start + term.length;
    }
  }

  // 合并相邻命中区间：把「无理」「由退」「退款」这类相邻二元组还原成整词高亮。
  const merged: Array<{ start: number; end: number }> = [];
  ranges.sort((a, b) => a.start - b.start);
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) {
      last.end = Math.max(last.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }

  let result = '';
  let cursor = 0;
  for (const range of merged) {
    result += `${snippet.slice(cursor, range.start)}**${snippet.slice(range.start, range.end)}**`;
    cursor = range.end;
  }
  return result + snippet.slice(cursor);
}

export interface Evidence {
  item: ScoredChunk;
  sentence: string;
  highlight: string;
}

/** 答案与来源卡片共用同一批证据句，保证引用编号和摘录一一对应。 */
export function buildEvidence(citable: ScoredChunk[], questionTokens: string[]): Evidence[] {
  return citable.map(item => {
    const sentence = bestSentence(item.chunk.text, questionTokens);
    return {
      item,
      sentence,
      highlight: buildHighlight(sentence, matchedTerms(sentence, questionTokens)),
    };
  });
}

/** 摘要式答案：逐条引用证据句，句尾 [n] 严格对应 citations[n-1].index。 */
export function buildAnswer(evidence: Evidence[]): string {
  if (evidence.length === 0) return NO_EVIDENCE_ANSWER;

  const lines = evidence.map(
    (entry, position) => `${entry.sentence.replace(/\s+/g, ' ').trim()}[${position + 1}]`,
  );
  return [
    '根据本地知识库的相关资料：',
    '',
    lines.join('\n\n'),
    '',
    `以上结论仅来自上述 ${evidence.length} 条来源，未使用外部信息。`,
  ].join('\n');
}

export function buildCitations(evidence: Evidence[]): Citation[] {
  return evidence.map((entry, position) => ({
    id: entry.item.chunk.chunkId,
    index: position + 1,
    docId: entry.item.chunk.docId,
    title: entry.item.chunk.title,
    section: entry.item.chunk.section,
    score: entry.item.score,
    snippet: entry.sentence,
    highlight: entry.highlight,
  }));
}

export function toRetrieved(candidates: ScoredChunk[]): RetrievedChunk[] {
  return candidates.map(({ chunk, score }) => ({
    chunkId: chunk.chunkId,
    docId: chunk.docId,
    title: chunk.title,
    section: chunk.section,
    score,
    text: chunk.text,
  }));
}
