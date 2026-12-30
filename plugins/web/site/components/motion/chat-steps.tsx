import type { ReactNode } from 'react';
import type { StepGlyphKind } from '@/components/glyphs/step-glyph';

export interface ChatStepsProps {
  steps: { id: string; kind: StepGlyphKind | 'pen'; label: string; done: boolean }[];
  answered: boolean;
  className?: string;
}
export function ChatSteps(_: ChatStepsProps): ReactNode {
  return null;
}
