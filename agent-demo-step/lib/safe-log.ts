const SENSITIVE_PATTERNS = [
  /(sk-[A-Za-z0-9_-]{8,})/g,
  /(Bearer\s+)[A-Za-z0-9._-]+/gi,
  /([\w.+-]+@[\w-]+\.[\w.-]+)/g,
  /(1[3-9]\d{9})/g,
];

/** 日志脱敏：密钥、邮箱、手机号不落盘、不进入控制台。 */
export function redact(value: unknown, limit = 1000): string {
  let text = value instanceof Error ? `${value.name}: ${value.message}` : String(value);
  for (const pattern of SENSITIVE_PATTERNS) {
    text = text.replace(pattern, match => {
      if (match.toLowerCase().startsWith('bearer ')) return 'Bearer [REDACTED]';
      return '[REDACTED]';
    });
  }
  return text.slice(0, limit);
}

export function safeErrorLog(context: string, error: unknown) {
  console.error(`[${context}] ${redact(error)}`);
}
