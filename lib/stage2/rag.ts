import { chunkDocuments } from './chunk';
import { DOCUMENTS } from './documents';
import {
  buildAnswer,
  buildCitations,
  buildEvidence,
  retrieve,
  toRetrieved,
} from './retrieve';
import type { RagResponse } from './types';

/** 切块一次即可，纯函数且无副作用，可在模块加载时构建索引。 */
const CHUNKS = chunkDocuments(DOCUMENTS);

export const RAG_STRATEGY =
  '字符 n-gram 哈希向量 + 余弦召回 + 词面重叠 rerank（本地确定性）';

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/** RAG 完整链路：检索 -> rerank -> 引用编号 -> 有依据的答案 -> 指标。 */
export function runRag(rawQuestion: string): RagResponse {
  const started = now();
  const question = rawQuestion.trim();

  const { candidates, citable, questionTokens } = retrieve(CHUNKS, question);
  const evidence = buildEvidence(citable, questionTokens);
  const citations = buildCitations(evidence);
  const answer = buildAnswer(evidence);

  return {
    answer,
    citations,
    retrieved: toRetrieved(candidates),
    metrics: {
      chunkCount: CHUNKS.length,
      retrievedCount: candidates.length,
      latencyMs: Number((now() - started).toFixed(2)),
      strategy: RAG_STRATEGY,
    },
  };
}
