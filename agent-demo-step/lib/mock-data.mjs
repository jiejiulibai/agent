// 本地模拟数据源：只暴露白名单内的只读查询，工具边界刻意收窄。
// 该文件是纯 ESM，eval 脚本与 Next.js 服务端都会复用它。

const ORDERS = [
  {
    orderId: 'SO-1001',
    status: '已发货',
    amount: 299,
    currency: 'CNY',
    items: ['机械键盘 × 1', 'USB-C 线 × 1'],
    carrier: '顺丰速运',
    trackingNo: 'SF1234567890',
    updatedAt: '2026-11-16T10:30:00+08:00',
  },
  {
    orderId: 'SO-1002',
    status: '待付款',
    amount: 129,
    currency: 'CNY',
    items: ['桌面支架 × 1'],
    carrier: null,
    trackingNo: null,
    updatedAt: '2026-11-17T09:12:00+08:00',
  },
  {
    orderId: 'SO-1003',
    status: '已完成',
    amount: 899,
    currency: 'CNY',
    items: ['显示器 × 1'],
    carrier: '京东物流',
    trackingNo: 'JD9876543210',
    updatedAt: '2026-11-10T18:45:00+08:00',
  },
];

const DOCUMENTS = [
  {
    id: 'KB-REFUND-01',
    title: '退款政策',
    tags: ['退款', '退货', '七天', '政策'],
    excerpt:
      '签收后 7 天内可申请无理由退款；定制商品与已激活的数字商品不支持无理由退款。退款审核通常在 1–2 个工作日内完成。',
  },
  {
    id: 'KB-SHIPPING-01',
    title: '配送与物流',
    tags: ['配送', '物流', '发货', '运费'],
    excerpt:
      '现货商品在付款后 24 小时内发出；订单满 199 元包邮。发货后可在本助手中查询运单号。',
  },
  {
    id: 'KB-INVOICE-01',
    title: '发票说明',
    tags: ['发票', '开票', '报销'],
    excerpt:
      '支持电子普通发票与增值税专用发票。电子发票在订单完成后 3 个工作日内发送至下单邮箱。',
  },
  {
    id: 'KB-WARRANTY-01',
    title: '保修服务',
    tags: ['保修', '售后', '维修'],
    excerpt:
      '标准商品享 1 年有限保修；人为损坏、私自拆机不在保修范围内。售后需提供订单号与故障描述。',
  },
];

export function lookupOrder(orderId) {
  const normalized = String(orderId ?? '').trim().toUpperCase();
  if (!/^SO-\d{4}$/.test(normalized)) {
    return { found: false, error: '订单号格式应为 SO-0000' };
  }
  const order = ORDERS.find(item => item.orderId === normalized);
  if (!order) {
    return { found: false, orderId: normalized, error: '未找到该订单' };
  }
  return { found: true, order: { ...order } };
}

export function searchKnowledgeBase(query, topK = 2) {
  const text = String(query ?? '').trim();
  const limit = Math.min(Math.max(Number(topK) || 2, 1), 4);
  if (!text) {
    return { results: [], error: '查询内容不能为空' };
  }

  const scored = DOCUMENTS.map(doc => {
    let score = 0;
    for (const tag of doc.tags) {
      if (text.includes(tag)) score += 3;
    }
    for (const char of text) {
      if (doc.title.includes(char) || doc.excerpt.includes(char)) score += 0.1;
    }
    return { ...doc, score: Number(score.toFixed(2)) };
  })
    .filter(doc => doc.score > 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  return { results: scored };
}

export const GOLDEN_CASES = [
  {
    id: 'order-lookup',
    prompt: '查一下订单 SO-1001 的状态',
    expectTool: 'queryOrder',
    expectText: ['SO-1001', '已发货'],
  },
  {
    id: 'kb-refund',
    prompt: '退款政策是什么？',
    expectTool: 'searchKnowledgeBase',
    expectText: ['7 天', '退款'],
  },
  {
    id: 'plain-chat',
    prompt: '你好，你是谁？',
    expectTool: null,
    expectText: ['工具助手'],
  },
];
