import { getModelInfo } from '@/lib/model';

export const runtime = 'nodejs';

export function GET() {
  const info = getModelInfo();
  return Response.json({
    mode: info.mode,
    provider: info.provider,
    model: info.model,
    supportsVision: info.supportsVision,
    tools: ['queryOrder', 'searchKnowledgeBase'],
  });
}
