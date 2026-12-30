import type { ReactNode } from 'react';

export type StepGlyphKind = 'think' | 'facts' | 'web' | 'place' | 'ask' | 'skill' | 'remove' | 'link';

export interface StepGlyphProps {
  kind: StepGlyphKind;
  moving?: boolean;
  className?: string;
}
export function StepGlyph(_: StepGlyphProps): ReactNode {
  return null;
}
