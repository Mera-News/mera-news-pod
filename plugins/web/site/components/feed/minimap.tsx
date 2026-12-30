'use client';

import { useEffect, useRef, type PointerEvent } from 'react';
import type { FeedRow } from '@/lib/api';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const STEP = 8;

/** One short line per pick: longer while new, framed while on screen. For the eye and the pointer only. */
export function Minimap({ rows, shown, onJump }: { rows: FeedRow[]; shown: ReadonlySet<string>; onJump(key: string): void }) {
  const box = useRef<HTMLDivElement>(null);
  // Picks only: they stand above the divider.
  const end = rows.findIndex((r) => r.kind === 'divider');
  const cards = (end < 0 ? rows : rows.slice(0, end)).flatMap((r) => (r.kind === 'card' ? [r] : []));
  const on = cards.flatMap((r, i) => (shown.has(r.key) ? [i] : []));
  const first = on[0] ?? 0;
  const last = on.at(-1) ?? 0;
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = ((first + last + 1) / 2) * STEP - el.clientHeight / 2;
  }, [first, last]);
  const jump = (e: PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const i = Math.floor((e.clientY - el.getBoundingClientRect().top + el.scrollTop) / STEP);
    const card = cards[Math.max(0, Math.min(cards.length - 1, i))];
    if (card) onJump(card.key);
  };
  return (
    <div
      ref={box}
      aria-hidden
      title={t('web.feed.minimap')}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        jump(e);
      }}
      onPointerMove={(e) => e.buttons === 1 && jump(e)}
      className="sticky top-16 h-[70dvh] w-5 shrink-0 cursor-pointer touch-none overflow-hidden"
    >
      <div className="relative" style={{ height: cards.length * STEP }}>
        {cards.map((r, i) => {
          const seen = r.seen || r.article.opened;
          const fresh = r.isNew && !seen;
          return <span key={r.key} className={cn('absolute start-1 h-[3px] rounded-full bg-ink', fresh ? 'w-4' : seen ? 'w-[11px] opacity-55' : 'w-[11px] opacity-25')} style={{ top: i * STEP + 2.5 }} />;
        })}
        {on.length > 0 && <span className="absolute inset-x-0 rounded-[3px] border border-ink-3" style={{ top: first * STEP, height: (last - first + 1) * STEP }} />}
      </div>
    </div>
  );
}
