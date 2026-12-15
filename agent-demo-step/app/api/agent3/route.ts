import { AgentError, handleRequest } from '@/lib/stage3';
import type { AgentAction, AgentRequest, SessionState } from '@/lib/stage3/types';

export const runtime = 'nodejs';

const ACTIONS: readonly AgentAction[] = ['start', 'approve', 'reject', 'revise'];
const MAX_TOPIC_LENGTH = 200;
const MAX_NOTE_LENGTH = 500;

interface ErrorBody {
  error: string;
}

function fail(status: number, error: string): Response {
  return Response.json({ error } satisfies ErrorBody, { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * POST /api/agent3
 * 请求体：{ sessionId?: string, action: 'start'|'approve'|'reject'|'revise', topic?: string, note?: string }
 * 响应：完整 SessionState（见 lib/stage3/types.ts）。非法 action / 缺参数返回 400。
 */
export async function POST(request: Request): Promise<Response> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return fail(400, '请求体不是合法 JSON。');
  }

  if (!isRecord(payload)) {
    return fail(400, '请求体必须是 JSON 对象。');
  }

  const action = payload.action;
  if (typeof action !== 'string' || !ACTIONS.includes(action as AgentAction)) {
    return fail(400, `action 必须是 ${ACTIONS.join(' / ')} 之一。`);
  }

  const sessionId = payload.sessionId;
  if (sessionId !== undefined && (typeof sessionId !== 'string' || !sessionId.trim())) {
    return fail(400, 'sessionId 必须是非空字符串。');
  }

  const topic = payload.topic;
  const note = payload.note;
  if (topic !== undefined && typeof topic !== 'string') {
    return fail(400, 'topic 必须是字符串。');
  }
  if (note !== undefined && typeof note !== 'string') {
    return fail(400, 'note 必须是字符串。');
  }

  if (action === 'start') {
    if (typeof topic !== 'string' || !topic.trim()) {
      return fail(400, 'start 必须提供非空 topic。');
    }
    if (topic.length > MAX_TOPIC_LENGTH) {
      return fail(400, `topic 过长，请控制在 ${MAX_TOPIC_LENGTH} 字以内。`);
    }
  }

  if (action === 'approve' || action === 'reject') {
    if (typeof sessionId !== 'string' || !sessionId.trim()) {
      return fail(400, `${action} 必须提供 sessionId。`);
    }
  }

  if (action === 'revise') {
    if (typeof sessionId !== 'string' || !sessionId.trim()) {
      return fail(400, 'revise 必须提供 sessionId。');
    }
    if (typeof note !== 'string' || !note.trim()) {
      return fail(400, 'revise 必须提供非空备注 note。');
    }
    if (note.length > MAX_NOTE_LENGTH) {
      return fail(400, `note 过长，请控制在 ${MAX_NOTE_LENGTH} 字以内。`);
    }
  }

  const agentRequest: AgentRequest = {
    action: action as AgentAction,
    ...(typeof sessionId === 'string' ? { sessionId: sessionId.trim() } : {}),
    ...(typeof topic === 'string' ? { topic } : {}),
    ...(typeof note === 'string' ? { note } : {}),
  };

  try {
    const state: SessionState = handleRequest(agentRequest);
    return Response.json(state, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof AgentError) {
      return fail(400, error.message);
    }
    console.error('[api/agent3]', error instanceof Error ? error.message : String(error));
    return fail(500, 'Agent 服务暂时不可用。');
  }
}
