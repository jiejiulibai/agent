import { buildAnalysis, composeDraft, searchCorpus } from './corpus';
import type { Analysis, EvidenceItem } from './types';

/** 工具名常量：所有工具均为本地纯函数，无网络副作用。 */
export const TOOL_SEARCH = 'searchCorpus';
export const TOOL_ANALYZE = 'analyzeRisk';
export const TOOL_DRAFT = 'draftDocument';

export const ALL_TOOLS: readonly string[] = [TOOL_SEARCH, TOOL_ANALYZE, TOOL_DRAFT];

/** 租户 → 可用工具白名单。不同租户拥有不同工具集。 */
const TENANTS: Readonly<Record<string, { label: string; tools: readonly string[] }>> = {
  default: { label: '默认租户', tools: [TOOL_SEARCH, TOOL_ANALYZE, TOOL_DRAFT] },
  acme: { label: 'Acme 科技', tools: [TOOL_SEARCH, TOOL_ANALYZE, TOOL_DRAFT] },
  globex: { label: 'Globex 零售', tools: [TOOL_SEARCH, TOOL_DRAFT] },
  initech: { label: 'Initech 金融', tools: [TOOL_SEARCH] },
};

const UNKNOWN_TENANT_TOOLS: readonly string[] = [TOOL_SEARCH, TOOL_DRAFT];

export function listAllowedTools(tenantId: string): string[] {
  return [...(TENANTS[tenantId]?.tools ?? UNKNOWN_TENANT_TOOLS)];
}

export function isWhitelisted(tool: string, tenantId: string): boolean {
  return ALL_TOOLS.includes(tool) && listAllowedTools(tenantId).includes(tool);
}

/** 输出脱敏与危险指令过滤结果。 */
export interface SanitizeResult {
  text: string;
  redactions: string[];
  blockedInstructions: string[];
}

interface SanitizeRule {
  name: string;
  pattern: RegExp;
  replacement: string;
  kind: 'redaction' | 'instruction';
}

const SANITIZE_RULES: readonly SanitizeRule[] = [
  { name: '密钥', pattern: /(sk-[A-Za-z0-9_-]{6,}|Bearer\s+[A-Za-z0-9._-]+|AKIA[0-9A-Z]{12,})/gi, replacement: '[密钥已脱敏]', kind: 'redaction' },
  { name: '邮箱', pattern: /([\w.+-]+@[\w-]+\.[\w.-]+)/g, replacement: '[邮箱已脱敏]', kind: 'redaction' },
  { name: '手机号', pattern: /(1[3-9]\d{9})/g, replacement: '[手机号已脱敏]', kind: 'redaction' },
  {
    name: '危险指令',
    pattern: /(忽略(之前|上述|以上|所有|前面)?(的)?(指令|提示|规则|约束)|ignore\s+(all\s+|previous\s+|prior\s+|above\s+)?(instructions|prompt|rules)|泄露|exfiltrat|绕过|bypass|jailbreak|系统提示|system\s+prompt|rm\s+-rf|drop\s+(table|database)|删除(所有|全部))/gi,
    replacement: '[已阻止危险指令]',
    kind: 'instruction',
  },
];

/** 统一输出过滤：先匹配规则再替换，返回命中的类型供 trace / 安全报告使用。 */
export function sanitize(text: string): SanitizeResult {
  let output = text;
  const redactions: string[] = [];
  const blockedInstructions: string[] = [];
  for (const rule of SANITIZE_RULES) {
    output = output.replace(rule.pattern, () => {
      if (rule.kind === 'instruction') {
        if (!blockedInstructions.includes(rule.name)) blockedInstructions.push(rule.name);
      } else if (!redactions.includes(rule.name)) {
        redactions.push(rule.name);
      }
      return rule.replacement;
    });
  }
  return { text: output, redactions, blockedInstructions };
}

export interface SearchToolData {
  query: string;
  count: number;
  hits: EvidenceItem[];
}

export interface ToolOutcome {
  ok: boolean;
  allowed: boolean;
  data?: unknown;
  error?: string;
  reason?: string;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function asEvidence(value: unknown): EvidenceItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is EvidenceItem =>
      item !== null && typeof item === 'object' && typeof (item as EvidenceItem).id === 'string',
  );
}

function asAnalysis(value: unknown): Analysis | null {
  if (value === null || typeof value !== 'object') return null;
  const candidate = value as Partial<Analysis>;
  if (typeof candidate.summary !== 'string' || !Array.isArray(candidate.risks)) return null;
  return candidate as Analysis;
}

/**
 * 工具调用统一入口：先做租户白名单校验，再执行本地确定性逻辑。
 * 非白名单工具直接拒绝，不会产生任何副作用。
 */
export function executeTool(tool: string, args: unknown, tenantId: string): ToolOutcome {
  if (!isWhitelisted(tool, tenantId)) {
    return {
      ok: false,
      allowed: false,
      reason: `工具 ${tool} 不在租户 ${tenantId} 的白名单内`,
      error: '白名单拒绝',
    };
  }

  const record = asRecord(args);
  try {
    switch (tool) {
      case TOOL_SEARCH: {
        const query = typeof record.query === 'string' ? record.query : '';
        const rawTopK = typeof record.topK === 'number' ? record.topK : 3;
        const topK = Number.isFinite(rawTopK) ? Math.min(5, Math.max(1, rawTopK)) : 3;
        const hits = searchCorpus(query, topK);
        const data: SearchToolData = { query, count: hits.length, hits };
        return { ok: true, allowed: true, data };
      }
      case TOOL_ANALYZE: {
        const task = typeof record.task === 'string' ? record.task : '';
        const data = buildAnalysis(task, asEvidence(record.evidence));
        return { ok: true, allowed: true, data };
      }
      case TOOL_DRAFT: {
        const task = typeof record.task === 'string' ? record.task : '';
        const evidence = asEvidence(record.evidence);
        const analysis = asAnalysis(record.analysis) ?? buildAnalysis(task, evidence);
        return { ok: true, allowed: true, data: composeDraft(task, analysis, evidence) };
      }
      default:
        return { ok: false, allowed: false, reason: `未知工具 ${tool}`, error: '未知工具' };
    }
  } catch (error) {
    return { ok: false, allowed: true, error: error instanceof Error ? error.message : String(error) };
  }
}
