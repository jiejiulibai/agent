import type { RegressionCase, Trace } from './types';

/**
 * 进程内存仓库：trace 与回归列表按 tenantId 隔离。
 * 挂在 globalThis 上以兼容 Next.js 开发模式热重载；进程重启即清空（演示用）。
 */
interface Stage4Global {
  __stage4Traces?: Map<string, Trace>;
  __stage4Regressions?: Map<string, RegressionCase>;
  __stage4Seq?: number;
}

const g = globalThis as typeof globalThis & Stage4Global;

function traceStore(): Map<string, Trace> {
  if (!g.__stage4Traces) g.__stage4Traces = new Map<string, Trace>();
  return g.__stage4Traces;
}

function regressionStore(): Map<string, RegressionCase> {
  if (!g.__stage4Regressions) g.__stage4Regressions = new Map<string, RegressionCase>();
  return g.__stage4Regressions;
}

export function createTraceId(): string {
  g.__stage4Seq = (g.__stage4Seq ?? 0) + 1;
  return `tr-${g.__stage4Seq}-${Date.now().toString(36)}`;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** 保存 trace（按 traceId 索引，记录内部 tenantId 用于鉴权）。 */
export function saveTrace(trace: Trace): Trace {
  traceStore().set(trace.traceId, clone(trace));
  return trace;
}

/** 按 id 取任意租户的 trace；仅用于区分「不存在」与「越权」，页面不可直接调用。 */
export function getTraceById(traceId: string): Trace | undefined {
  const found = traceStore().get(traceId);
  return found ? clone(found) : undefined;
}

/** 租户隔离读取：只有 trace 所属租户本人能拿到。 */
export function getTraceForTenant(traceId: string, tenantId: string): Trace | undefined {
  const found = traceStore().get(traceId);
  if (!found || found.tenantId !== tenantId) return undefined;
  return clone(found);
}

/** 累计回归条目：同一 case 再次失败时递增次数并刷新失败时间。 */
export function upsertRegression(input: Omit<RegressionCase, 'id' | 'times' | 'failedAt'> & {
  failedAt?: string;
}): RegressionCase {
  const store = regressionStore();
  const existing = store.get(input.caseId);
  const failedAt = input.failedAt ?? new Date().toISOString();
  const next: RegressionCase = existing
    ? { ...existing, reason: input.reason, failedAt, times: existing.times + 1 }
    : {
        id: `rg-${input.caseId}`,
        caseId: input.caseId,
        task: input.task,
        tenantId: input.tenantId,
        reason: input.reason,
        failedAt,
        times: 1,
      };
  store.set(input.caseId, next);
  return clone(next);
}

/** 按失败时间倒序返回回归列表快照。 */
export function getRegressions(): RegressionCase[] {
  return Array.from(regressionStore().values())
    .sort((a, b) => b.failedAt.localeCompare(a.failedAt))
    .map(clone);
}
