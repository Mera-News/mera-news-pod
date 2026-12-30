import type { ReactNode } from 'react';
import type { StateGlyphKind } from '@/components/glyphs/state-glyph';

export interface StageCardProps {
  glyph: StateGlyphKind;
  title: string;
  line: string;
  done: number;
  of: number;
  className?: string;
}
export function StageCard(_: StageCardProps): ReactNode {
  return null;
}
