import type { SessionState } from './types';

/**
 * 进程内存会话仓库（checkpoint / memory）。
 * 挂在 globalThis 上，以便 Next.js 开发模式热重载后仍可沿用同一份会话。
 * 进程重启即清空——这是演示用的内存存储，不是持久化数据库。
 */
interface Stage3Global {
  __stage3Sessions?: Map<string, SessionState>;
  __stage3Seq?: number;
}

const g = globalThis as typeof globalThis & Stage3Global;

function store(): Map<string, SessionState> {
  if (!g.__stage3Sessions) {
    g.__stage3Sessions = new Map<string, SessionState>();
  }
  return g.__stage3Sessions;
}

export function getSession(sessionId: string): SessionState | undefined {
  const found = store().get(sessionId);
  // 返回快照，避免调用方意外修改仓库内部状态。
  return found ? (JSON.parse(JSON.stringify(found)) as SessionState) : undefined;
}

export function saveSession(session: SessionState): SessionState {
  store().set(session.sessionId, JSON.parse(JSON.stringify(session)) as SessionState);
  return session;
}

export function createSessionId(): string {
  g.__stage3Seq = (g.__stage3Seq ?? 0) + 1;
  return `s3-${g.__stage3Seq}-${Date.now().toString(36)}`;
}
