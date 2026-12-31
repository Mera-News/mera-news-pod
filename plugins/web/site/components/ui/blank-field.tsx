import type { ReactNode } from 'react';
import { SetupLight } from '@/components/motion/setup';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Icon } from './icon';

export interface BlankSentenceProps {
  /** With {blank} where the field goes. */
  sentence: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  onDone: () => void;
  canDone: boolean;
  max: number;
  /** Setup's light: this field is what comes next. */
  lit?: boolean;
  children?: ReactNode;
  className?: string;
}
/** A sentence with a line to write on, and a round check that hands it over. */
export function BlankSentence({ sentence, name, value, onChange, onDone, canDone, max, lit = false, children, className }: BlankSentenceProps): ReactNode {
  const [before = '', after = ''] = sentence.split('{blank}').map((s) => s.trim());
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {before && <p aria-hidden className="text-sentence">{before}</p>}
      <SetupLight tone="next" on={lit} className={cn('flex items-end gap-3', lit && '-mx-2 rounded-chip px-2 py-1')}>
        <textarea
          rows={1}
          aria-label={[before, name, after].filter(Boolean).join(' ')}
          value={value}
          maxLength={max}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (canDone) onDone();
          }}
          className="field-sizing-content min-w-0 flex-1 resize-none border-b-2 border-ink-3 bg-transparent py-0.5 text-sentence text-ink outline-none focus:border-ink"
        />
        <button
          type="button"
          aria-label={t('common.done')}
          disabled={!canDone}
          onClick={onDone}
          className="mb-1 flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full border-[1.5px] border-ink bg-ink text-on-accent disabled:cursor-default disabled:border-ink-3 disabled:bg-transparent disabled:text-ink-3"
        >
          <Icon name="check" size={20} />
        </button>
      </SetupLight>
      {after && <p aria-hidden className="text-sentence">{after}</p>}
      {children}
    </div>
  );
}
