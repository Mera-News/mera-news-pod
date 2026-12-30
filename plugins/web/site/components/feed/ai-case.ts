'use client';

import { useConnection } from '@/components/session';
import type { AiCase } from '@/lib/api';

/** Who picks the news: an AI service here, an AI app, or nobody yet. */
export function useAiCase(): AiCase {
  const c = useConnection();
  if (c.kind !== 'ready') return 'none';
  return c.status.ai ? 'ai' : c.status.agent ? 'agent' : 'none';
}
