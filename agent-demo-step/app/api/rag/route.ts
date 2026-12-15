import { runRag } from '@/lib/stage2';
import type { RagResponse } from '@/lib/stage2/types';

export const runtime = 'nodejs';

const MAX_QUESTION_LENGTH = 500;

interface ErrorBody {
  error: string;
}

function fail(status: number, error: string): Response {
  return Response.json({ error } satisfies ErrorBody, { status });
}

/**
 * POST /api/rag
 * 请求体：{ question: string }
 * 响应：{ answer, citations, retrieved, metrics }，见 lib/stage2/types.ts。
 */
export async function POST(request: Request): Promise<Response> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return fail(400, '请求体不是合法 JSON。');
  }

  const question =
    payload && typeof payload === 'object'
      ? (payload as Record<string, unknown>).question
      : undefined;

  if (typeof question !== 'string' || !question.trim()) {
    return fail(400, 'question 必须是非空字符串。');
  }
  if (question.length > MAX_QUESTION_LENGTH) {
    return fail(413, `问题过长，请控制在 ${MAX_QUESTION_LENGTH} 字以内。`);
  }

  try {
    const result: RagResponse = runRag(question);
    return Response.json(result, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('[api/rag]', error instanceof Error ? error.message : String(error));
    return fail(500, '检索服务暂时不可用。');
  }
}
