# 前端转 Agent 开发规划 · 可运行实现

本仓库把「前端转 Agent 开发规划」中的阶段 0–5 落成了一个单体 Next.js 作品集。**不填 API Key 也能完整运行**：所有阶段都有确定性本地数据、mock 模型或本地算法兜底；配置密钥后，阶段 1 可切换到真实模型。默认已接入火山方舟 Ark 的 Responses API（文本 / 图片 / 工具调用），也兼容 OpenAI 接口。

## 一、阶段索引

| 阶段 | 入口 | 核心能力 | 关键实现 |
| --- | --- | --- | --- |
| 0 定位与环境 | [docs/STAGE0.md](docs/STAGE0.md) | Node 环境、模型供应商、密钥边界 | `.env.example` |
| 1 LLM 基础与全栈 AI | `/` | 流式聊天、tool calling、Generative UI、限流/取消/脱敏 | `app/page.tsx`, `app/api/chat/route.ts`, `lib/mock-model.ts` |
| 2 RAG | `/stage2` | chunk、embedding、向量检索、rerank、引用溯源、来源高亮 | `lib/stage2/**`, `app/api/rag/route.ts` |
| 3 单 Agent 编排 | `/stage3` | Plan-and-Execute、HITL 审批、checkpoint/memory、MCP 风格工具 | `lib/stage3/**`, `app/api/agent3/route.ts` |
| 4 多 Agent 与生产化 | `/stage4` | Supervisor/handoff、Eval、trace/成本/延迟、安全边界 | `lib/stage4/**`, `app/api/stage4/route.ts` |
| 5 作品集包装 | [docs/STAGE5.md](docs/STAGE5.md) | README、口述稿、PR 计划 | 本文档与各阶段页面说明 |

顶部导航可在四个演示页面间切换。

## 二、快速开始

```bash
npm install
npm run dev
```

打开 http://localhost:3000 。

无 `.env.local` 时自动进入 mock 模式。接入火山方舟（本仓库当前配置）：

```bash
cp .env.example .env.local
# 填入 ARK_API_KEY；可选 ARK_BASE_URL / ARK_MODEL_ID
npm run dev
```

默认模型 `doubao-seed-evolving`，接口为 `/api/v3/responses`。没有方舟 Key 时可改用 `OPENAI_API_KEY` + 可选 `OPENAI_BASE_URL` / `MODEL_ID`，会自动回退到 Chat Completions。密钥只存在于服务端环境变量，前端拿不到；可选变量不用时请整行注释，不要留空值（SDK 会把空字符串当作非法配置）。

## 三、各阶段演示什么

### 阶段 1：流式工具助手

- AI SDK `useChat` + Route Handler + UI Message Stream
- 火山方舟 Responses API：文本、图片 URL / 本地图片上传、白名单工具调用
- 白名单工具 `queryOrder` / `searchKnowledgeBase`
- 工具参数与结果的 Generative UI 卡片
- 限流、取消、日志脱敏
- `lib/ark-stream.ts`：方舟流式事件兼容层（补齐 `output_item.added.arguments`、剔除 SDK 自动插入但方舟不支持的 `item_reference`）

方舟兼容层不需要手动开启；`createOpenAI` 的自定义 fetch 会在请求/响应层透明处理。联调脚本：

```bash
npm run dev
# 另一个终端
npm run verify:ark
# 3/3 live checks：status / tool calling / vision
```

评测：

```bash
npm run eval
# mock 模式：3/3 精确文本断言
# live 模式：3/3 工具轨迹 + 非空回答；精确断言可在 .env.local 设 AGENT_FORCE_MOCK=1
```

### 阶段 2：带引用的本地 RAG

- 中文单字/二元组 + 英文数字词 token 的确定性哈希 embedding
- 余弦召回 + 词面重叠 rerank + 阈值过滤
- 答案中的 `[1] [2]` 与来源卡片严格对应
- 无依据时明确拒答，避免幻觉

示例问题：「7 天无理由退款的条件是什么？」「订单满多少包邮？」

### 阶段 3：HITL 单 Agent

- 流程：start → 搜索 → 汇总 → 等待人审 → approve/reject/revise → 输出
- 内存 session store 保存 plan、events、draft、toolResults 与 revision
- MCP 风格工具适配器：`mcpSearch` 只读；`publishReport` 仅在人工 approve 后可调用
- checkpoint 时间线可观察每次 thought/action/observation

### 阶段 4：多 Agent 与生产化

- Supervisor → researcher → analyst → writer → supervisor 的 handoff 流水线；简单任务自动降级为单 Agent
- 黄金集评测：contains/exact、角色轨迹、延迟、确定性 mock LLM-as-judge
- Trace：span、token、费用、延迟、事件回放
- 安全：工具白名单、输出脱敏与危险指令过滤、按 `tenantId` 隔离 trace 与工具权限

示例：在 `/stage4` 切换租户、运行任务、查看 trace、运行 eval 并观察回归列表。

## 四、整体架构

```mermaid
flowchart TB
  Nav[阶段导航] --> S1[阶段1 流式工具助手]
  Nav --> S2[阶段2 本地 RAG]
  Nav --> S3[阶段3 HITL Agent]
  Nav --> S4[阶段4 多Agent/评测/观测]
  S1 --> AI[AI SDK / mock 模型]
  S2 --> Vec[本地 embedding 与检索]
  S3 --> MCP[MCP 风格工具 + session store]
  S4 --> Eval[Eval + Trace + Guard]
```

所有阶段共用 Next.js App Router 与一套轻量 CSS，没有引入 UI 组件库或外部向量数据库，便于阅读和改写。

## 五、验证

已完成：

- `npx tsc --noEmit`：通过
- `NEXT_DIST_DIR=.next-verify-ark npm run build`：通过（使用全新构建目录避开旧 `.next` 缓存与沙箱批量删除保护；再次构建请换一个新目录名）
- `npm run eval`：阶段 1 黄金集 3/3 通过（live 模式为宽松文本断言）
- `npm run smoke`：四个阶段 4/4 通过
- `npm run verify:ark`：方舟真实模型 3/3 通过（状态 / 工具调用 / 图片理解）
- `/`、`/stage2`、`/stage3`、`/stage4` 页面均返回 200

本地重跑全阶段冒烟：

```bash
npm run dev
# 另一个终端
npm run smoke
```

阶段 2/3/4 的验证细节分别见 `lib/stage2`、`lib/stage3`、`lib/stage4` 的模块说明与页面内提示。

## 六、统一边界与已知上限

- 所有检索数据、会话与 trace 都在进程内存中，重启即清空；生产环境需替换为数据库/缓存/向量库。
- 阶段 4 的租户隔离是演示级实现，不是完整认证系统。
- 阶段 2 的 embedding 是确定性哈希向量，用于教学演示，不等同于语义向量模型。
- 阶段 3 的 MCP 是进程内适配器，演示工具协议思想，不是完整 MCP 网络协议实现。
- 阶段 1 的真实模型 tool calling 质量取决于所选模型，阶段 4 已提供评测与 trace 的雏形。
- `lib/ark-stream.ts` 针对方舟当前 Responses 流事件做最小补洞；若方舟后续对齐 OpenAI 协议，该层可移除。模型切换为 OpenAI 时不会启用这层补丁。

## 七、下一步

按规划进入真实生产化时，优先替换：

1. 阶段 2：本地哈希向量 → embedding 模型 + 向量数据库 + rerank 模型。
2. 阶段 3：内存 session → 持久化 checkpoint；进程内 MCP → 真实 MCP server。
3. 阶段 4：mock judge → 真实 LLM-as-judge；trace → OpenTelemetry/观测平台。
