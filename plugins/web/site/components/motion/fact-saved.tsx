import type { CSSProperties, ReactNode } from 'react';
import { StateGlyph } from '@/components/glyphs/state-glyph';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { WorkBar } from './work-bar';

export interface FactSavedProps {
  state: 'saved' | 'finding' | 'found';
  topics: string[];
  play?: boolean;
  children: ReactNode;
  className?: string;
}
/** A saved fact's card: the tick, the work on its own edge while topics are found, then the topics. */
export function FactSaved({ state, topics, play, children, className }: FactSavedProps): ReactNode {
  return (
    <div className={cn('m', play && 'mm-play', className)}>
      <div className="relative flex items-start gap-2.5 overflow-hidden rounded-card border border-line bg-raised px-3.5 py-3">
        <div className="min-w-0 flex-1 text-body font-semibold">{children}</div>
        <svg width="20" height="20" viewBox="0 0 20 20" className="mm-draw text-positive" aria-hidden focusable="false">
          <path className="mm-s mm-tick" pathLength="1" strokeWidth="2" d="M5 10.5l3 3 7-7" />
        </svg>
        <WorkBar on={state === 'finding'} />
      </div>
      {state === 'finding' && (
        <p role="status" className="mt-2 flex items-center gap-2 text-small text-ink-2">
          <StateGlyph kind="list" size={16} moving />
          {t('chatTopics.finding')}
        </p>
      )}
      {state === 'found' && topics.length > 0 && (
        <ul className="mt-2.5 flex flex-wrap gap-1.5">
          {topics.map((topic, i) => (
            <li key={topic} className="mm-drop rounded-full border border-line px-3 py-1 text-small" style={{ '--i': i } as CSSProperties}>
              {topic}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
