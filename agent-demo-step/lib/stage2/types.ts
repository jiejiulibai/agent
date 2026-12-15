/** 阶段 2 RAG 的对外数据契约（API 与页面共用）。 */

export interface Citation {
  /** 命中的 chunk id，形如 KB-REFUND-01#2 */
  id: string;
  /** 引用序号，从 1 开始，答案中的 [n] 与此值严格对应 */
  index: number;
  docId: string;
  title: string;
  section: string;
  /** rerank 后的最终相关度，取值 0~1 */
  score: number;
  /** 用于生成答案的证据原文摘录 */
  snippet: string;
  /** 与 snippet 对应、用 **词** 标记命中词的高亮文本；前端负责把 ** 渲染成 <mark> */
  highlight: string;
}

export interface RetrievedChunk {
  chunkId: string;
  docId: string;
  title: string;
  section: string;
  score: number;
  text: string;
}

export interface RagMetrics {
  chunkCount: number;
  retrievedCount: number;
  latencyMs: number;
  strategy: string;
}

export interface RagResponse {
  answer: string;
  citations: Citation[];
  retrieved: RetrievedChunk[];
  metrics: RagMetrics;
}

/** 本地知识库结构化文档。 */
export interface KnowledgeDocument {
  id: string;
  title: string;
  tags: string[];
  sections: KnowledgeSection[];
}

export interface KnowledgeSection {
  heading: string;
  content: string;
}

/** 切块后的内部检索单元。 */
export interface Chunk {
  chunkId: string;
  docId: string;
  title: string;
  section: string;
  text: string;
  /** 标题 + 正文的 token，用于词面重叠 rerank */
  tokens: string[];
  /** 标题 + 正文的确定性向量，用于余弦检索 */
  vector: number[];
}
