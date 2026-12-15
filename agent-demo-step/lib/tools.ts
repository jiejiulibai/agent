import { tool } from 'ai';
import { z } from 'zod';
import { lookupOrder, searchKnowledgeBase } from './mock-data.mjs';

/**
 * 工具白名单：模型只能调用这两个只读函数。
 * 不暴露数据库写入、任意 HTTP 请求或文件系统访问。
 */
export const tools = {
  queryOrder: tool({
    description:
      '查询订单状态与物流信息。仅在用户提供 SO-0000 格式订单号时调用；不要编造订单数据。',
    inputSchema: z.object({
      orderId: z.string().regex(/^SO-\d{4}$/, '订单号格式应为 SO-0000'),
    }),
    execute: async ({ orderId }) => lookupOrder(orderId),
  }),

  searchKnowledgeBase: tool({
    description:
      '在团队知识库中检索政策/说明文档，返回带标题、摘录和相关度分数的结果。',
    inputSchema: z.object({
      query: z.string().min(1, '查询内容不能为空').max(200),
      topK: z.number().int().min(1).max(4).optional(),
    }),
    execute: async ({ query, topK }) => searchKnowledgeBase(query, topK ?? 2),
  }),
};

export type Tools = typeof tools;
