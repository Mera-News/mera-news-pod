import type { ReactNode } from 'react';
import { StateGlyph, type StateGlyphKind } from '@/components/glyphs/state-glyph';
import { cn } from '@/lib/utils';

export interface StageCardProps {
  glyph: StateGlyphKind;
  title: string;
  line: string;
  done: number;
  of: number;
  className?: string;
}
/** The stage Mera is at: its glyph, its name, one segment per stage. `done` may be part of a segment. */
export function StageCard({ glyph, title, line, done, of, className }: StageCardProps): ReactNode {
  return (
    <div className={cn('mx-auto grid w-full max-w-60 justify-items-center gap-3 text-center', className)}>
      <StateGlyph kind={glyph} size={56} moving className="text-ink-2" />
      <div role="status" className="grid gap-1">
        <b className="line-clamp-2 text-title">{title}</b>
        <span className="line-clamp-2 text-small text-ink-2 tabular-nums">{line}</span>
      </div>
      <div aria-hidden className="m grid w-full grid-flow-col gap-[5px]">
        {Array.from({ length: of }, (_, i) => (
          <span key={i} className="h-1 overflow-hidden rounded-full bg-line">
            <span className="mm-seg block h-full rounded-full bg-work" style={{ transform: `scaleX(${Math.max(0, Math.min(1, done - i))})` }} />
          </span>
        ))}
      </div>
    </div>
  );
}
