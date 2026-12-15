import type { MaterialHit } from './types';

/** 本地 mock 资料条目——mcpSearch 唯一可读取的数据源。 */
interface CorpusDoc {
  id: string;
  title: string;
  tags: string[];
  content: string;
}

/**
 * 内置资料库。刻意覆盖多个常见演示主题，保证任意主题都能得到确定性的返回。
 * 这里没有任何网络请求或文件系统访问。
 */
export const CORPUS: CorpusDoc[] = [
  {
    id: 'DOC-001',
    title: '新产品上线发布规范',
    tags: ['发布', '上线', '新产品', '公告', '流程'],
    content:
      '新产品上线需经过需求确认、合规审核、灰度验证三个阶段。发布公告应包含产品定位、核心功能、适用人群与已知限制，并明确上线时间与回滚方案。未完成合规审核的内容不得对外发布。',
  },
  {
    id: 'DOC-002',
    title: '内容合规与审批要点',
    tags: ['合规', '审批', '审核', '风控', '人工'],
    content:
      '对外内容在发布前必须经过人工审批，重点核查事实准确性、广告法禁用词、用户隐私数据与版权归属。涉及高风险表述的内容应由法务二次确认。审批通过后方可调用发布工具，审批记录需留存。',
  },
  {
    id: 'DOC-003',
    title: '退款与售后政策',
    tags: ['退款', '售后', '退货', '七天', '无理由'],
    content:
      '签收后 7 天内可申请无理由退款，商品需保持完好且不影响二次销售。定制商品与已激活的数字商品不支持无理由退款。退款审核通常在 1 至 2 个工作日内完成，款项按原支付渠道退回。',
  },
  {
    id: 'DOC-004',
    title: '配送与物流说明',
    tags: ['配送', '物流', '发货', '运费', '包邮'],
    content:
      '现货商品在付款后 24 小时内发出，节假日顺延。订单满 199 元包邮，未满按实际重量计费。发货后可在订单详情查询承运公司与运单号，运单信息在揽收后 6 至 12 小时内可查。',
  },
  {
    id: 'DOC-005',
    title: '发票开具指南',
    tags: ['发票', '开票', '报销', '专票', '普票'],
    content:
      '支持电子普通发票与增值税专用发票。电子发票在订单完成后 3 个工作日内发送至下单邮箱，专用发票因需资质核验一般在 5 个工作日内开出。抬头或税号填写错误可在开票后 30 天内申请红冲重开一次。',
  },
  {
    id: 'DOC-006',
    title: 'Human-in-the-loop 协作规范',
    tags: ['人工', '审批', '暂停', 'Agent', '工具', '草稿'],
    content:
      '自动化流程在产生对外副作用前必须设置人工暂停点。Agent 先检索资料并汇总草稿，暂停等待人工 approve、reject 或带备注的 revise。只有获得明确审批后才能调用具备写权限的发布工具，reject 则直接终止流程。',
  },
  {
    id: 'DOC-007',
    title: '报告撰写与结构模板',
    tags: ['报告', '撰写', '结构', '模板', '汇总'],
    content:
      '一份清晰的报告应包含背景、关键发现、行动建议与风险提示四部分。关键发现需标注来源编号以便溯源，行动建议应明确责任人与时间节点。草稿阶段仅供内部审阅，不得视作最终结论。',
  },
  {
    id: 'DOC-008',
    title: '通用写作与信息规范',
    tags: ['写作', '信息', '规范', '说明', '通用'],
    content:
      '信息表达应准确、客观、可溯源，避免使用无法验证的绝对化表述。引用的数据需标明出处与统计口径，涉及判断的内容应区分事实与观点。对外材料应结构清晰、语言简洁、便于读者快速理解。',
  },
];

/** 把中英文查询切分为确定性 token：中文单字 + 相邻二元组，英文/数字按词切分。 */
function tokenize(text: string): string[] {
  const normalized = text.toLowerCase();
  const tokens = new Set<string>();
  const latin = normalized.match(/[a-z0-9]+/g) ?? [];
  for (const word of latin) {
    if (word.length > 0) tokens.add(word);
  }
  const cjk = normalized.replace(/[^一-龥]/g, '');
  for (let i = 0; i < cjk.length; i += 1) {
    tokens.add(cjk[i] as string);
    if (i + 1 < cjk.length) tokens.add(cjk.slice(i, i + 2) as string);
  }
  return Array.from(tokens);
}

/** 生成摘录：优先从命中词附近截取，保证 snippet 与查询相关。 */
function makeSnippet(content: string, tokens: string[], length = 96): string {
  const firstHit = content.toLowerCase().search(
    new RegExp(tokens.map(escapeRegExp).join('|'), 'g'),
  );
  const start = firstHit > 0 ? Math.max(0, firstHit - 12) : 0;
  const slice = content.slice(start, start + length);
  return (start > 0 ? '…' : '') + slice + (start + length < content.length ? '…' : '');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 确定性检索：按查询 token 与文档（标题权重更高）的重合度打分并排序。
 * 若无任何命中，回退到稳定的默认顺序并标记 score=0，保证演示永不空手而归。
 */
export function searchCorpus(query: string, topK: number): MaterialHit[] {
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) return [];

  const scored = CORPUS.map(doc => {
    const titleTokens = tokenize(doc.title);
    const tagTokens = tokenize(doc.tags.join(' '));
    const bodyTokens = tokenize(doc.content);
    let matched = 0;
    for (const token of queryTokens) {
      if (titleTokens.includes(token)) matched += 1.5;
      else if (tagTokens.includes(token)) matched += 1.2;
      else if (bodyTokens.includes(token)) matched += 0.6;
    }
    return {
      doc,
      raw: matched,
      score: Math.min(1, matched / (queryTokens.length * 1.5)),
    };
  }).sort((a, b) => b.raw - a.raw || a.doc.id.localeCompare(b.doc.id));

  const hasHit = scored.some(item => item.raw > 0);
  const picked = scored.slice(0, Math.max(1, Math.min(topK, scored.length)));

  return picked.map(item => ({
    id: item.doc.id,
    title: item.doc.title,
    score: hasHit ? Number(item.score.toFixed(3)) : 0,
    snippet: makeSnippet(
      item.doc.content,
      hasHit ? queryTokens : tokenize(item.doc.title),
    ),
  }));
}
