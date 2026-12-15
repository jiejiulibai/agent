import {
  getTraceById,
  getTraceForTenant,
  runEval,
  runPipeline,
} from '@/lib/stage4';
import type {
  ErrorResponse,
  EvalResponse,
  RunResponse,
  Stage4Action,
  TraceResponse,
} from '@/lib/stage4/types';

export const runtime = 'nodejs';

const ACTIONS: readonly Stage4Action[] = ['run', 'eval', 'trace'];
const DEFAULT_TENANT = 'default';
const MAX_TASK_LENGTH = 500;

function fail(status: number, error: string, code?: string): Response {
  const body: ErrorResponse = { error, ...(code !== undefined ? { code } : {}) };
  return Response.json(body, { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * POST /api/stage4
 * 请求体：{ action: 'run'|'eval'|'trace', task?: string, tenantId?: string, traceId?: string }
 * - run   → { status:'ok', result: RunResult }
 * - eval  → { status:'ok', report: EvalReport }
 * - trace → { status:'ok', trace: Trace, replay: TraceEvent[] }
 * 非法参数返回 400；越权读 trace 返回 403；trace 不存在返回 404。
 */
export async function POST(request: Request): Promise<Response> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return fail(400, '请求体不是合法 JSON。', 'BAD_JSON');
  }
  if (!isRecord(payload)) {
    return fail(400, '请求体必须是 JSON 对象。', 'BAD_REQUEST');
  }

  const action = payload.action;
  if (typeof action !== 'string' || !ACTIONS.includes(action as Stage4Action)) {
    return fail(400, `action 必须是 ${ACTIONS.join(' / ')} 之一。`, 'BAD_ACTION');
  }

  const tenantRaw = payload.tenantId;
  if (tenantRaw !== undefined && (typeof tenantRaw !== 'string' || !tenantRaw.trim())) {
    return fail(400, 'tenantId 必须是非空字符串。', 'BAD_TENANT');
  }
  const tenantId = (typeof tenantRaw === 'string' ? tenantRaw.trim() : '') || DEFAULT_TENANT;

  const task = payload.task;
  if (task !== undefined && typeof task !== 'string') {
    return fail(400, 'task 必须是字符串。', 'BAD_TASK');
  }
  const traceId = payload.traceId;
  if (traceId !== undefined && typeof traceId !== 'string') {
    return fail(400, 'traceId 必须是字符串。', 'BAD_TRACE_ID');
  }

  try {
    if (action === 'run') {
      if (typeof task !== 'string' || !task.trim()) {
        return fail(400, 'run 必须提供非空 task。', 'MISSING_TASK');
      }
      if (task.length > MAX_TASK_LENGTH) {
        return fail(400, `task 过长，请控制在 ${MAX_TASK_LENGTH} 字以内。`, 'TASK_TOO_LONG');
      }
      const body: RunResponse = { status: 'ok', result: runPipeline(task, tenantId) };
      return Response.json(body, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (action === 'eval') {
      const body: EvalResponse = { status: 'ok', report: runEval() };
      return Response.json(body, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (typeof traceId !== 'string' || !traceId.trim()) {
      return fail(400, 'trace 必须提供非空 traceId。', 'MISSING_TRACE_ID');
    }
    const stored = getTraceById(traceId.trim());
    if (!stored) {
      return fail(404, `trace ${traceId} 不存在或已过期。`, 'TRACE_NOT_FOUND');
    }
    const owned = getTraceForTenant(traceId.trim(), tenantId);
    if (!owned) {
      return fail(403, `租户 ${tenantId} 无权读取该 trace（租户隔离）。`, 'FORBIDDEN');
    }
    const body: TraceResponse = { status: 'ok', trace: owned, replay: owned.events };
    return Response.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[api/stage4]', error instanceof Error ? error.message : String(error));
    return fail(500, 'Stage 4 服务暂时不可用。', 'INTERNAL');
  }
}
