import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { redact } from './safe-log';

const LOG_DIR = join(process.cwd(), 'logs');
const MAX_LINE = 8000;

/** JSON 序列化不可序列化的内容（函数、循环引用）时降级为占位符，避免日志本身抛错。 */
function serialize(data: unknown): string {
  const seen = new WeakSet<object>();
  return (
    JSON.stringify(data, (_key, value: unknown) => {
      if (typeof value === 'function') return '[Function]';
      if (typeof value === 'bigint') return String(value);
      if (typeof value === 'object' && value !== null) {
        if (seen.has(value)) return '[Circular]';
        seen.add(value);
      }
      return value;
    }) ?? ''
  );
}

/**
 * 调试日志落盘：按天追加 JSON 行到 logs/<channel>-YYYY-MM-DD.log。
 * 先序列化再脱敏，单行超长直接截断；任何写入异常只打控制台，不影响接口返回。
 */
export function logToFile(
  context: string,
  data: Record<string, unknown>,
  channel = 'chat',
): void {
  try {
    mkdirSync(LOG_DIR, { recursive: true });
    const now = new Date();
    const entry = { ts: now.toISOString(), context, ...data };
    const line = redact(serialize(entry), MAX_LINE);
    appendFileSync(
      join(LOG_DIR, `${channel}-${now.toISOString().slice(0, 10)}.log`),
      `${line}\n`,
      'utf8',
    );
  } catch (error) {
    console.error(`[file-log] ${redact(error)}`);
  }
}
