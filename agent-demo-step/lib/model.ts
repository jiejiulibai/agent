import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';
import { createMockModel, MOCK_MODEL_ID } from './mock-model';
import { createArkFetch } from './ark-stream';

const DEFAULT_ARK_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3';
const DEFAULT_ARK_MODEL_ID = 'doubao-seed-evolving';
const DEFAULT_OPENAI_MODEL_ID = 'gpt-4o-mini';

export type ProviderName = 'ark' | 'openai' | 'mock';

export type ModelInfo = {
  mode: 'mock' | 'live';
  provider: ProviderName;
  model: string;
  supportsVision: boolean;
};

function env(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

/** 评测需要确定性输出时可用 AGENT_FORCE_MOCK=1 强制回退。 */
export function isForcedMock(): boolean {
  return env('AGENT_FORCE_MOCK') === '1';
}

export function getModelInfo(): ModelInfo {
  if (isForcedMock()) {
    return { mode: 'mock', provider: 'mock', model: MOCK_MODEL_ID, supportsVision: false };
  }

  const arkKey = env('ARK_API_KEY');
  if (arkKey) {
    return {
      mode: 'live',
      provider: 'ark',
      model: env('ARK_MODEL_ID') ?? DEFAULT_ARK_MODEL_ID,
      supportsVision: true,
    };
  }

  const openaiKey = env('OPENAI_API_KEY');
  if (openaiKey) {
    const model = env('MODEL_ID') ?? DEFAULT_OPENAI_MODEL_ID;
    return {
      mode: 'live',
      provider: 'openai',
      model,
      supportsVision: !/gpt-3\.5|o1-mini|nano/i.test(model),
    };
  }

  return { mode: 'mock', provider: 'mock', model: MOCK_MODEL_ID, supportsVision: false };
}

export function isMockMode(): boolean {
  return getModelInfo().mode === 'mock';
}

/**
 * 模型选择优先级：Ark Responses API > OpenAI 兼容 Chat Completions > 本地 mock。
 * 密钥只在这里的服务端读取，前端永远拿不到。
 */
export function getModel(): LanguageModel {
  const info = getModelInfo();

  if (info.provider === 'ark') {
    const provider = createOpenAI({
      apiKey: env('ARK_API_KEY'),
      baseURL: env('ARK_BASE_URL') ?? DEFAULT_ARK_BASE_URL,
      fetch: createArkFetch(),
    });
    // 方舟的 /api/v3/responses 与 OpenAI Responses API 同构，图片会转成 input_image。
    return provider.responses(info.model);
  }

  if (info.provider === 'openai') {
    const provider = createOpenAI({
      apiKey: env('OPENAI_API_KEY'),
      baseURL: env('OPENAI_BASE_URL'),
    });
    return provider(info.model);
  }

  return createMockModel();
}
