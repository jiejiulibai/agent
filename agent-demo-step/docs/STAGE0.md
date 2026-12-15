# 阶段 0：定位与环境清单

## 目标角色

默认定位为「产品 Agent 工程师」：能把模型能力包装成可交互、可评测、可交付的产品功能。平台的深度编排能力作为对照阅读，不作为当前主战场。

## 已选定路线

- 主栈：TypeScript / Next.js / React / Vercel AI SDK
- 辅栈：能读 Python 示例（LangGraph / FastAPI），不强制切语言
- 阶段 3 编排框架：本仓库用自研轻量状态机演示原理；真实项目可替换为 Mastra 或 OpenAI Agents JS
- 阶段 4：以自建 supervisor/handoff + eval/trace 演示生产化思路

## 本地环境

实测环境：

- Node.js 22.22.2（要求 Node 20+）
- npm 10.9.7（pnpm 10.18.3 也可用）
- Next.js 16.4.6
- 不需要 Docker 即可运行全部演示

## 密钥边界

- 无 `.env.local`：阶段 1 自动使用 mock 模型；阶段 2/3/4 使用本地确定性数据与算法。
- 有 `ARK_API_KEY`：阶段 1 切换为火山方舟 Responses API，支持文本、图片与工具调用；可选 `ARK_BASE_URL`（默认 `https://ark.cn-beijing.volces.com/api/v3`）与 `ARK_MODEL_ID`（默认 `doubao-seed-evolving`）。
- 没有方舟 Key 但有 `OPENAI_API_KEY`：回退到 OpenAI 兼容 Chat Completions；可选 `OPENAI_BASE_URL` 与 `MODEL_ID`。
- `AGENT_FORCE_MOCK=1` 可强制回到确定性 mock，便于跑精确文本断言的黄金集。
- 密钥只在服务端读取，不进入前端产物、日志或评测结果；可选变量不用时请整行注释，不要留空值。

## 阶段 0 验收

- [x] 明确目标角色：产品 Agent 工程师
- [x] 主模型供应商可插拔：火山方舟 Responses / OpenAI 兼容接口 / mock
- [x] Node 20+、包管理器、环境变量示例就绪
- [x] 阅读总览路径，并按阶段拆成可运行作品
