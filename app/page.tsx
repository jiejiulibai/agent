'use client';

import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, type FileUIPart } from 'ai';
import { useEffect, useRef, useState } from 'react';

type StatusInfo = {
  mode: 'mock' | 'live';
  provider: 'ark' | 'openai' | 'mock';
  model: string;
  supportsVision: boolean;
  tools: string[];
};

type ToolPartLike = {
  type: string;
  toolCallId?: string;
  state?: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
};

type Suggestion = { label: string; prompt: string; image?: string };

const EXAMPLE_IMAGE_URL = 'https://ark-project.tos-cn-beijing.volces.com/doc_image/ark_demo_img_1.png';

const SUGGESTIONS: Suggestion[] = [
  { label: '查一下订单 SO-1001 的状态', prompt: '查一下订单 SO-1001 的状态' },
  { label: '退款政策是什么？', prompt: '退款政策是什么？' },
  { label: '你好，你是谁？', prompt: '你好，你是谁？' },
  { label: '识别示例图片', prompt: '你看见了什么？', image: EXAMPLE_IMAGE_URL },
];

const STATE_LABELS: Record<string, string> = {
  'input-streaming': '正在生成参数',
  'input-available': '准备调用',
  'output-available': '调用成功',
  'output-error': '调用失败',
  'approval-requested': '等待审批',
  'output-denied': '已拒绝',
};

const PROVIDER_LABELS: Record<StatusInfo['provider'], string> = {
  ark: '火山方舟',
  openai: 'OpenAI 兼容',
  mock: 'Mock 模型',
};

const MAX_IMAGES = 4;

function pretty(value: unknown): string {
  if (value === undefined) return '';
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function imagePartFromUrl(url: string): FileUIPart {
  const path = url.split(/[?#]/)[0].toLowerCase();
  let mediaType = 'image/jpeg';
  if (path.endsWith('.png')) mediaType = 'image/png';
  else if (path.endsWith('.webp')) mediaType = 'image/webp';
  else if (path.endsWith('.gif')) mediaType = 'image/gif';
  else if (path.endsWith('.svg')) mediaType = 'image/svg+xml';
  return { type: 'file', mediaType, url };
}

export default function Home() {
  const [input, setInput] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [attachments, setAttachments] = useState<FileUIPart[]>([]);
  const [info, setInfo] = useState<StatusInfo | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const { messages, sendMessage, status, stop, regenerate, error, setMessages } = useChat({
    transport: new DefaultChatTransport({ api: '/api/chat' }),
  });

  const busy = status === 'submitted' || status === 'streaming';

  useEffect(() => {
    fetch('/api/status')
      .then(response => (response.ok ? response.json() : null))
      .then(data => setInfo(data))
      .catch(() => setInfo(null));
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    console.log(messages);
  }, [messages, status]);

  function submit(text: string, extraImages: FileUIPart[] = []) {
    const value = text.trim();
    const files = [...attachments, ...extraImages].slice(0, MAX_IMAGES);
    if ((!value && files.length === 0) || busy) return;
    sendMessage(files.length > 0 ? { text: value, files } : { text: value });
    setInput('');
    setImageUrl('');
    setAttachments([]);
  }

  function addImageUrl() {
    const url = imageUrl.trim();
    if (!url || attachments.length >= MAX_IMAGES) return;
    setAttachments(previous => [...previous, imagePartFromUrl(url)].slice(0, MAX_IMAGES));
    setImageUrl('');
  }

  async function onFilesSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const element = event.currentTarget;
    const files = Array.from(element.files ?? [])
      .filter(file => file.type.startsWith('image/'))
      .slice(0, MAX_IMAGES - attachments.length);
    if (files.length === 0) return;

    const parts = await Promise.all(
      files.map(
        file =>
          new Promise<FileUIPart>(resolve => {
            const reader = new FileReader();
            reader.onload = () =>
              resolve({
                type: 'file',
                mediaType: file.type,
                filename: file.name,
                url: String(reader.result),
              });
            reader.readAsDataURL(file);
          }),
      ),
    );
    setAttachments(previous => [...previous, ...parts].slice(0, MAX_IMAGES));
    element.value = '';
  }

  const visibleSuggestions = info?.supportsVision
    ? SUGGESTIONS
    : SUGGESTIONS.filter(item => !item.image);

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">A</span>
          <div>
            <h1>流式工具助手</h1>
            <p>前端转 Agent 开发规划 · 阶段 1 可运行作品</p>
          </div>
        </div>
        <div className="mode-pill" title={info?.model ?? ''}>
          <span className={info?.mode === 'live' ? 'dot live' : 'dot'} />
          {info ? PROVIDER_LABELS[info.provider] : '加载中…'}
          {info?.supportsVision ? ' · 支持图片' : ''}
        </div>
      </header>

      <div className="layout">
        <section className="chat-panel" aria-label="聊天区域">
          <div className="chat-scroll">
            {messages.length === 0 && (
              <div className="empty-state">
                <div className="empty-icon" aria-hidden="true">✦</div>
                <h2>从一个问题开始</h2>
                <p>这个助手会流式回答，并在必要时调用白名单工具。配置方舟 Key 后还能上传图片提问。</p>
                <div className="suggestions">
                  {visibleSuggestions.map(item => (
                    <button
                      key={item.label}
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        submit(item.prompt, item.image ? [imagePartFromUrl(item.image)] : [])
                      }
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map(message => (
              <article key={message.id} className={`message ${message.role}`}>
                <div className="avatar">{message.role === 'user' ? '你' : 'AI'}</div>
                <div className="message-body">
                  <div className="message-role">{message.role === 'user' ? '用户' : '助手'}</div>
                  <div className="parts">
                    {message.parts.map((part, index) => {
                      if (part.type === 'text') {
                        return (
                          <p key={index} className="text-part">
                            {part.text}
                          </p>
                        );
                      }

                      if (part.type === 'file' && part.mediaType.startsWith('image/')) {
                        return (
                          <a
                            key={index}
                            className="chat-image"
                            href={part.url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={part.url} alt={part.filename ?? '用户上传的图片'} />
                          </a>
                        );
                      }

                      if (part.type.startsWith('tool-')) {
                        const tool = part as ToolPartLike;
                        const name = tool.type.replace(/^tool-/, '');
                        const state = tool.state ?? 'unknown';
                        return (
                          <div key={tool.toolCallId ?? index} className="tool-card">
                            <div className="tool-head">
                              <span className="tool-icon">⚙</span>
                              <strong>{name}</strong>
                              <span className={`tool-state ${state}`}>
                                {STATE_LABELS[state] ?? state}
                              </span>
                            </div>
                            {tool.input !== undefined && (
                              <div className="tool-block">
                                <span className="tool-label">输入</span>
                                <pre>{pretty(tool.input)}</pre>
                              </div>
                            )}
                            {state === 'output-error' && (
                              <div className="tool-error">{tool.errorText ?? '工具执行出错'}</div>
                            )}
                            {tool.output !== undefined && (
                              <div className="tool-block">
                                <span className="tool-label">输出</span>
                                <pre>{pretty(tool.output)}</pre>
                              </div>
                            )}
                          </div>
                        );
                      }

                      return null;
                    })}
                  </div>
                </div>
              </article>
            ))}

            {busy && (
              <div className="message assistant pending">
                <div className="avatar">AI</div>
                <div className="typing" aria-label="正在生成">
                  <i /><i /><i />
                </div>
              </div>
            )}

            {error && (
              <div className="error-banner" role="alert">
                <span>{error.message || '请求失败，请重试。'}</span>
                <button type="button" onClick={() => regenerate()}>重试</button>
              </div>
            )}
            <div ref={scrollRef} />
          </div>

          <form
            className="composer"
            onSubmit={event => {
              event.preventDefault();
              submit(input);
            }}
          >
            {attachments.length > 0 && (
              <div className="image-strip">
                {attachments.map((attachment, index) => (
                  <span className="image-chip" key={`${attachment.url.slice(0, 40)}-${index}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={attachment.url} alt={attachment.filename ?? '待发送图片'} />
                    <button
                      type="button"
                      aria-label="移除图片"
                      onClick={() =>
                        setAttachments(previous => previous.filter((_, i) => i !== index))
                      }
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}

            <textarea
              value={input}
              onChange={event => setInput(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  submit(input);
                }
              }}
              placeholder="问问订单状态、查一条政策，或传张图片…"
              rows={2}
              disabled={busy}
            />

            <div className="vision-row">
              <input
                className="vision-url"
                value={imageUrl}
                onChange={event => setImageUrl(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    addImageUrl();
                  }
                }}
                placeholder="图片链接（可选），例如 https://…/demo.png"
                disabled={busy || attachments.length >= MAX_IMAGES}
              />
              <button type="button" className="ghost small" onClick={addImageUrl} disabled={busy || !imageUrl.trim()}>
                添加链接
              </button>
              <label className={`ghost small file-button ${busy ? 'disabled' : ''}`}>
                选择图片
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={onFilesSelected}
                  disabled={busy || attachments.length >= MAX_IMAGES}
                />
              </label>
            </div>

            <div className="composer-actions">
              <button
                type="button"
                className="ghost"
                onClick={() => setMessages([])}
                disabled={busy || messages.length === 0}
              >
                清空
              </button>
              {busy ? (
                <button type="button" className="primary" onClick={stop}>停止</button>
              ) : (
                <button type="submit" className="primary" disabled={!input.trim() && attachments.length === 0}>
                  发送
                </button>
              )}
            </div>
          </form>
        </section>

        <aside className="side-panel">
          <section className="side-card">
            <h3>本作品演示了什么</h3>
            <ul>
              <li>Next.js Route Handler 流式输出</li>
              <li>AI SDK tool calling + multi-step</li>
              <li>Generative UI：工具参数与结果卡片</li>
              <li>方舟 Responses API：文本 / 图片 / 工具</li>
              <li>无 Key 的确定性 mock 模型</li>
              <li>限流、取消与日志脱敏</li>
            </ul>
          </section>

          <section className="side-card">
            <h3>模型与工具边界</h3>
            <dl>
              <dt>当前模型</dt>
              <dd>{info?.model ?? '读取中…'}</dd>
              <dt>queryOrder</dt>
              <dd>只读，SO-0000 格式白名单订单</dd>
              <dt>searchKnowledgeBase</dt>
              <dd>只读，本地 4 篇模拟文档</dd>
            </dl>
          </section>

          <section className="side-card subtle">
            <h3>阶段 1 清单</h3>
            <ul className="checklist">
              <li className="done">chat completions 与 streaming</li>
              <li className="done">function / tool calling</li>
              <li className="done">图片理解（Responses API）</li>
              <li className="done">Generative UI</li>
              <li className="done">API Route 与限流</li>
              <li className="done">作品 1：带工具的业务助手</li>
            </ul>
          </section>
        </aside>
      </div>
    </main>
  );
}
