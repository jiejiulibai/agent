import { logToFile } from '@/lib/file-log';
import { embed, tokenize } from './embedding';
import type { Chunk, KnowledgeDocument } from './types';

const CHUNK_SIZE = 110;
const OVERLAP = 22;

/** 切片过程日志写入 logs/chunk-YYYY-MM-DD.log，便于核对分句与装箱结果。 */
function logSplit(event: string, data: Record<string, unknown>): void {
  logToFile('stage2/chunk', { event, chunkSize: CHUNK_SIZE, overlap: OVERLAP, ...data }, 'chunk');
}

/** 按中文句末标点分句；保留标点，便于答案摘录自然断句。 */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[。！？!?])/)
    .map(part => part.trim())
    .filter(Boolean);
}

/** 句子级贪心装箱，并用上一块的尾部字符做少量重叠，减少跨句语义被切断。 */
function splitSection(sentences: string[], size: number, overlap: number): string[] {
  if (sentences.length === 0) return [];

  const pieces: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    if (sentence.length > size) {
      if (current) {
        pieces.push(current);
        current = '';
      }
      for (let start = 0; start < sentence.length; start += size - overlap) {
        pieces.push(sentence.slice(start, start + size));
      }
      continue;
    }

    if (current && current.length + sentence.length > size) {
      pieces.push(current);
      current = current.slice(-overlap) + sentence;
    } else {
      current += sentence;
    }
  }

  if (current) pieces.push(current);
  return pieces;
}

/**
 * 把结构化文档切成带 docId / section 的检索单元。
 * 标题参与向量与词面计算，但 chunk.text 只保留正文，避免污染源摘录。
 */
export function chunkDocuments(documents: KnowledgeDocument[]): Chunk[] {
  const chunks: Chunk[] = [];
  const startedAt = Date.now();

  for (const doc of documents) {
    let index = 0;
    for (const section of doc.sections) {
      const sentences = splitSentences(section.content);
      const pieces = splitSection(sentences, CHUNK_SIZE, OVERLAP);
      const chunkIds = pieces.map((_, offset) => `${doc.id}#${index + offset}`);

      logSplit('section_split', {
        docId: doc.id,
        section: section.heading,
        chars: section.content.length,
        sentenceCount: sentences.length,
        sentences: sentences.map(sentence => ({ len: sentence.length, text: sentence })),
        pieceCount: pieces.length,
        pieces: pieces.map((piece, offset) => ({
          chunkId: chunkIds[offset],
          len: piece.length,
          text: piece,
        })),
      });

      for (const piece of pieces) {
        const searchable = `${section.heading} ${piece}`;
        chunks.push({
          chunkId: `${doc.id}#${index}`,
          docId: doc.id,
          title: doc.title,
          section: section.heading,
          text: piece,
          tokens: tokenize(searchable),
          vector: embed(searchable),
        });
        index += 1;
      }
    }
  }

  const lengths = chunks.map(chunk => chunk.text.length);
  logSplit('chunk_summary', {
    documents: documents.length,
    sections: documents.reduce((sum, doc) => sum + doc.sections.length, 0),
    chunks: chunks.length,
    textLength: {
      min: Math.min(...lengths),
      max: Math.max(...lengths),
      avg: Number((lengths.reduce((sum, len) => sum + len, 0) / chunks.length).toFixed(1)),
    },
    vectorDim: chunks[0]?.vector.length ?? 0,
    elapsedMs: Date.now() - startedAt,
    detail: chunks.map(chunk => ({
      chunkId: chunk.chunkId,
      section: chunk.section,
      textLen: chunk.text.length,
      tokenCount: chunk.tokens.length,
      tokens: chunk.tokens.slice(0, 6),
      vectorHead: chunk.vector.slice(0, 4).map(value => Number(value.toFixed(3))),
      text: chunk.text,
    })),
  });

  return chunks;
}
