type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

/**
 * 进程内固定窗口限流。仅用于本地作品演示；
 * 生产环境应换成 Redis / API Gateway 等共享存储。
 */
export function allowRequest(key: string, limit = 20, windowMs = 60_000): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

export function clientKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  const raw = forwarded?.split(',')[0]?.trim() || 'local';
  return raw.replace(/[^a-zA-Z0-9.:_-]/g, '').slice(0, 64);
}
