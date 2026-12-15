import type { Metadata } from 'next';
import { StageNav } from '@/components/stage-nav';
import './globals.css';

export const metadata: Metadata = {
  title: '阶段 1 · 流式工具助手',
  description: '前端转 Agent 开发规划：Vercel AI SDK 流式聊天 + tool calling 可运行作品',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>
        <StageNav />
        {children}
      </body>
    </html>
  );
}
