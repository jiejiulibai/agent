/**
 * 确定性本地 embedding：字符 n-gram（中文单字 + 二元组 / 英文数字词）+ 带符号哈希投影。
 * 不依赖模型、网络或随机数，同样的输入永远得到同样的向量。
 */

export const EMBEDDING_DIM = 256;

/** 只过滤高频功能词，避免「什么/如何」主导相似度，但保留有信息量的单字。 */
const STOPWORDS = new Set([
  '的', '了', '和', '是', '在', '有', '我', '你', '他', '她', '它', '吗', '呢', '吧', '啊',
  '请', '问', '一下', '什么', '怎么', '如何', '哪些', '哪个', '关于', '以及', '可以', '是否',
  '这个', '那个', '谢谢', '帮我', '告诉', 'the', 'a', 'an', 'of', 'to', 'is', 'are', 'for',
]);

/**
 * 中文按「单字 + 相邻二元组」切，英文/数字按连续词切，全部小写。
 */
export function tokenize(text: string): string[] {
  const lower = String(text ?? '').toLowerCase();
  const tokens: string[] = [];

  const words = lower.match(/[a-z0-9]+/g) ?? [];
  tokens.push(...words);

  const chars = lower.match(/[\u4e00-\u9fff]/g) ?? [];
  tokens.push(...chars);
  for (let i = 0; i < chars.length - 1; i += 1) {
    tokens.push(chars[i] + chars[i + 1]);
  }

  return tokens.filter(token => !STOPWORDS.has(token));
}

/** FNV-1a 32 位，确定性且跨平台稳定。 */
function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** 把文本投影到定长、L2 归一化向量。 */
export function embed(text: string): number[] {
  const vector = new Array<number>(EMBEDDING_DIM).fill(0);
  for (const token of tokenize(text)) {
    const hash = fnv1a(token);
    const index = hash % EMBEDDING_DIM;
    const sign = ((hash >>> 9) & 1) === 1 ? 1 : -1;
    vector[index] += sign;
  }

  let norm = 0;
  for (const value of vector) norm += value * value;
  if (norm === 0) return vector;

  const scale = Math.sqrt(norm);
  return vector.map(value => value / scale);
}

/** 余弦相似度，裁剪到 0~1，避免哈希碰撞产生的微小负值干扰排序。 */
export function cosine(left: number[], right: number[]): number {
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  const length = Math.min(left.length, right.length);

  for (let i = 0; i < length; i += 1) {
    dot += left[i] * right[i];
    leftNorm += left[i] * left[i];
    rightNorm += right[i] * right[i];
  }
  if (leftNorm === 0 || rightNorm === 0) return 0;

  const similarity = dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
  return Math.max(0, Math.min(1, similarity));
}

/** 词面重叠分：二元组/英文词权重更高，用于 rerank 阶段补偿纯向量的稀疏噪声。 */
export function lexicalScore(queryTokens: string[], chunkTokens: string[]): number {
  if (queryTokens.length === 0) return 0;
  const querySet = new Set(queryTokens);
  const chunkSet = new Set(chunkTokens);
  let hits = 0;
  for (const token of querySet) {
    if (!chunkSet.has(token)) continue;
    hits += token.length >= 2 ? 1.5 : 1;
  }
  return Math.min(1, hits / queryTokens.length);
}
