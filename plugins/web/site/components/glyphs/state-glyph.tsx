import type { ReactNode } from 'react';

export type StateGlyphKind = 'list' | 'tray' | 'sheet' | 'pen';

export interface StateGlyphProps {
  kind: StateGlyphKind;
  size: number;
  moving?: boolean;
  className?: string;
}
export function StateGlyph(_: StateGlyphProps): ReactNode {
  return null;
}
