'use client';

import { StateGlyph } from '@/components/glyphs/state-glyph';
import { Icon } from '@/components/ui/icon';
import type { PickArticle, PickLevel } from '@/lib/api';
import { LEVELS, noteView } from '@/lib/article';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/** The level as a word, never a number. */
export function LevelChip({ level }: { level: PickLevel }) {
  const l = LEVELS[level];
  return (
    <span className={cn('inline-flex items-center gap-1 text-chip uppercase', l.chip)}>
      {level === 'emergency' && <Icon name="warning" size={16} />}
      <span aria-hidden>{t(l.word)}</span>
      <span className="sr-only">{t(l.spoken)}</span>
    </span>
  );
}

/** Why the story is here, or what stands in for the reason. `lines`: room kept, so nothing moves when it arrives; it is never cut. */
export function Reason({ note, level, lines }: { note: PickArticle['note']; level: PickLevel | null; lines?: number }) {
  const n = noteView(note);
  if (!n.box)
    return (
      <p className="flex items-center gap-1.5 text-small text-ink-3">
        {n.glyph && <StateGlyph kind={n.glyph} size={16} moving />}
        {n.body}
      </p>
    );
  return (
    <div className={cn('rounded-e-chip border-s-2 bg-surface p-3', level ? LEVELS[level].rule : 'border-line')}>
      <div className="flex items-center justify-between gap-2 text-caption text-ink-3">
        <span>{level && <LevelChip level={level} />}</span>
        <span className="flex items-center gap-1">
          {n.glyph ? <StateGlyph kind={n.glyph} size={16} moving={note.state === 'writing'} /> : n.icon && <Icon name={n.icon} size={16} />}
          {n.caption}
        </span>
      </div>
      <p dir="auto" className="mt-2 text-body font-semibold text-ink" style={lines ? { minHeight: `calc(${lines} * 1.375rem)` } : undefined}>
        {n.body}
      </p>
    </div>
  );
}
