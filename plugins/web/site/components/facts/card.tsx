import type { ReactNode } from 'react';
import { StateGlyph } from '@/components/glyphs/state-glyph';
import { WorkBar } from '@/components/motion/work-bar';
import { IconButton } from '@/components/ui/icon-button';
import type { FactCard as Fact } from '@/lib/api';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { cardLines } from './logic';

const DOT = { high: 'bg-mark', medium: 'bg-warning', low: 'bg-ink-3' };

export interface FactCardProps {
  card: Fact;
  onOpen: () => void;
  selected?: boolean | 'preview';
  onRetry?: () => void;
  onRemove?: () => void;
}
/** A fact in a list: its words, where its news stands, and its counts. It never links to a publisher. */
export function FactCard({ card, onOpen, selected, onRetry, onRemove }: FactCardProps): ReactNode {
  const { words, glyph, chips, third, retry } = cardLines(card);
  return (
    <div className={cn('relative rounded-card border bg-surface', selected === true ? 'border-ink bg-raised' : 'border-line hover:border-ink-3')}>
      {selected && <span aria-hidden className={cn('pointer-events-none absolute inset-y-3 start-0 w-0.5', selected === 'preview' ? 'bg-ink-3' : 'bg-ink')} />}
      <button type="button" aria-current={selected === true || undefined} onClick={onOpen} className="block w-full cursor-pointer rounded-card p-3.5 text-start active:opacity-85">
        <span className={cn('line-clamp-2 text-body font-semibold break-words', onRemove && 'pe-9')}>{card.title}</span>
        {(words || chips.length > 0) && (
          <span className="mt-1.5 flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 text-small text-ink">
            {words && (
              <span className="flex items-center gap-2 text-ink-2">
                {glyph && <StateGlyph kind={glyph} size={16} moving={!!card.work || !!card.step} />}
                {words}
              </span>
            )}
            {chips.map((c) => (
              <span key={c.level} className="flex items-center gap-1.5">
                <span aria-hidden className={cn('size-2 rounded-full', DOT[c.level])} />
                {c.text}
              </span>
            ))}
          </span>
        )}
        {/* One line of room, so a card does not jump as its counts change; two keep "Try again" clear of the words above it. */}
        <span className={cn('mt-1 flex flex-wrap content-start gap-x-1 text-small text-ink-3', retry && onRetry ? 'min-h-[2lh]' : 'min-h-[1lh]')}>
          {third.map((part, i) => (
            <span key={part.text} className="inline-flex items-center gap-1 whitespace-nowrap">
              {part.glyph && <StateGlyph kind={part.glyph} size={16} moving />}
              {part.text}
              {i < third.length - 1 && ' ·'}
            </span>
          ))}
        </span>
      </button>
      {retry && onRetry && (
        <button type="button" onClick={onRetry} className="absolute start-3.5 bottom-2.5 min-h-9 cursor-pointer rounded-full border border-line px-3.5 text-small font-semibold hover:border-ink-3">
          {t('trackedStories.tryAgain')}
        </button>
      )}
      {onRemove && <IconButton icon="remove-circle-outline" label={`${t('articleFeedback.actionDeleteFact')}, ${card.title}`} onClick={onRemove} className="absolute end-2 top-2 text-ink-3" />}
      <WorkBar on={!!card.work} />
    </div>
  );
}
