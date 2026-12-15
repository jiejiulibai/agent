import type { Analysis, EvidenceItem, RiskItem } from './types';

/** 本地 mock 资料库条目。关键词命中即得分，纯确定性，无网络。 */
interface CorpusDoc {
  id: string;
  title: string;
  source: string;
  keywords: string[];
  snippet: string;
  riskCategory?: string;
  riskLevel?: RiskItem['level'];
}

const CORPUS: readonly CorpusDoc[] = [
  {
    id: 'KB-001',
    title: '新品上线发布规范',
    source: 'local://handbook/launch',
    keywords: ['新品', '发布', '上线', '要点', '产品', 'launch', 'release', '总结'],
    snippet: '上线前需完成功能验收、灰度观察与回滚预案，发布说明应包含变更点、影响范围与联系人。',
    riskCategory: '发布节奏风险',
    riskLevel: 'low',
  },
  {
    id: 'KB-002',
    title: '退款与售后政策',
    source: 'local://handbook/refund',
    keywords: ['退款', '政策', '退货', '售后', '流程', 'refund', '分析'],
    snippet: '符合条件的退款申请在 7 个工作日内原路退回；需核对订单状态与凭证，异常订单转人工复核。',
    riskCategory: '资金与流程风险',
    riskLevel: 'medium',
  },
  {
    id: 'KB-003',
    title: '数据合规与隐私保护要求',
    source: 'local://handbook/compliance',
    keywords: ['数据', '合规', '要求', '隐私', '安全', '评估', 'compliance', '风险'],
    snippet: '个人数据的收集、存储与共享须遵循最小必要原则，跨租户访问必须鉴权并留存审计记录。',
    riskCategory: '数据合规风险',
    riskLevel: 'high',
  },
  {
    id: 'KB-004',
    title: '风险识别与分级管控指引',
    source: 'local://handbook/risk',
    keywords: ['风险', '评估', '分析', '管控', '分级', 'risk'],
    snippet: '风险按高 / 中 / 低三级分类，需给出触发条件、影响面与缓解措施，重大风险须人工确认。',
    riskCategory: '管控缺失风险',
    riskLevel: 'medium',
  },
  {
    id: 'KB-005',
    title: '季度财务报告摘要',
    source: 'local://finance/quarterly',
    keywords: ['财报', '营收', '财务', '季度', 'report', '利润'],
    snippet: '本季度营收与利润保持稳健，成本结构优化，关键指标环比改善，存在汇率波动扰动。',
    riskCategory: '市场波动风险',
    riskLevel: 'low',
  },
  {
    id: 'KB-006',
    title: '安全事件应急响应流程',
    source: 'local://handbook/incident',
    keywords: ['安全', '事件', '响应', '应急', 'incident', '告警'],
    snippet: '发现安全事件后先隔离影响面，再取证与通报，全程保留时间线并禁止外泄敏感凭证。',
    riskCategory: '安全响应风险',
    riskLevel: 'medium',
  },
];

const FALLBACK_DOC: CorpusDoc = {
  id: 'KB-000',
  title: '通用工作指引',
  source: 'local://handbook/general',
  keywords: [],
  snippet: '未匹配到专门资料时，请以通用规范为准：明确目标、保留依据、标注风险并经人工确认。',
};

function scoreDoc(doc: CorpusDoc, query: string): number {
  const q = query.toLowerCase();
  let score = 0;
  for (const keyword of doc.keywords) {
    if (q.includes(keyword.toLowerCase())) score += 1;
  }
  for (const char of Array.from(doc.title)) {
    if (q.includes(char)) score += 0.02;
  }
  return Math.round(score * 100) / 100;
}

/** 检索本地资料：按命中分降序，取前 topK；无命中时返回一条通用兜底证据。 */
export function searchCorpus(query: string, topK = 3): EvidenceItem[] {
  const scored = CORPUS.map(doc => ({ doc, score: scoreDoc(doc, query) }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score || a.doc.id.localeCompare(b.doc.id))
    .slice(0, Math.max(1, topK));

  if (scored.length === 0) {
    return [
      {
        id: FALLBACK_DOC.id,
        title: FALLBACK_DOC.title,
        snippet: FALLBACK_DOC.snippet,
        score: 0.25,
        source: FALLBACK_DOC.source,
      },
    ];
  }

  return scored.map(({ doc, score }) => ({
    id: doc.id,
    title: doc.title,
    snippet: doc.snippet,
    score,
    source: doc.source,
  }));
}

const LEVEL_WEIGHT: Record<RiskItem['level'], number> = { high: 3, medium: 2, low: 1 };

/** 结构化分析：从证据中抽取要点与风险，全部由确定性规则计算。 */
export function buildAnalysis(task: string, evidence: EvidenceItem[]): Analysis {
  const keyPoints = evidence.map(
    (item, index) => `[${index + 1}] ${item.title}：${item.snippet}`,
  );

  const risks: RiskItem[] = [];
  const seen = new Set<string>();
  for (const item of evidence) {
    const doc = CORPUS.find(candidate => candidate.id === item.id);
    if (doc?.riskCategory && !seen.has(doc.riskCategory)) {
      seen.add(doc.riskCategory);
      risks.push({
        level: doc.riskLevel ?? 'low',
        category: doc.riskCategory,
        description: `依据 ${doc.id}：${doc.snippet}`,
      });
    }
  }
  if (risks.length === 0) {
    risks.push({
      level: 'low',
      category: '信息充分性风险',
      description: '资料库未返回专门依据，结论仅供参考，建议人工复核后再使用。',
    });
  }

  const severity = risks.reduce<RiskItem['level']>(
    (max, risk) => (LEVEL_WEIGHT[risk.level] > LEVEL_WEIGHT[max] ? risk.level : max),
    'low',
  );

  return {
    summary: `围绕「${task}」共检索到 ${evidence.length} 条依据，识别出 ${risks.length} 项主要风险，整体风险等级为 ${severity}。`,
    keyPoints,
    risks,
    severity,
  };
}

/** writer 成稿：把分析与依据组织为一份结构化初稿。 */
export function composeDraft(task: string, analysis: Analysis, evidence: EvidenceItem[]): string {
  const riskLines = analysis.risks.map(
    risk => `  - [${risk.level}] ${risk.category}：${risk.description}`,
  );
  const sourceLines = evidence.map(
    item => `  - ${item.id} ${item.title}（相关度 ${item.score.toFixed(2)}，${item.source}）`,
  );
  return [
    `关于「${task}」的成稿`,
    '',
    analysis.summary,
    '',
    '要点：',
    ...analysis.keyPoints,
    '',
    '风险提示：',
    ...riskLines,
    '',
    '依据来源：',
    ...sourceLines,
    '',
    '（本地确定性生成，未调用任何外部模型或 API。）',
  ].join('\n');
}
