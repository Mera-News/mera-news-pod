'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { PaneHeader } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { Icon } from '@/components/ui/icon';
import { Menu, MenuItem } from '@/components/ui/menu';
import { PillSwitch } from '@/components/ui/pill-switch';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useConnection } from '@/components/session';
import { useAddress } from '@/lib/address';
import type { FactPage, Read } from '@/lib/api';
import { openChat } from '@/lib/chat';
import { number } from '@/lib/format';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useFactActions } from './actions';
import { FactArticles, useLastVisit, type Sort } from './articles';
import { FactConfig } from './config';
import { FactTopics } from './topics';

export type FactTab = 'topics' | 'config';

// Set by "Next fact": the next pane's title takes the focus.
let focusTitle = false;

export interface FactPaneProps {
  id: string;
  read: Read<FactPage>;
  sort: Sort;
  onSort: (sort: Sort) => void;
  /** Three panes: Topics and Config stand beside the articles, not in their place. */
  three: boolean;
  tab: FactTab | null;
  preview: string | null;
  /** The fact is gone. */
  onRemoved: () => void;
  onNext: (id: string) => void;
}
export function FactPane({ id, read, sort, onSort, three, tab, preview, onRemoved, onNext }: FactPaneProps): ReactNode {
  const { get, go } = useAddress();
  const connection = useConnection();
  const actions = useFactActions();
  const root = useRef<HTMLDivElement>(null);
  const page = read.data;
  // Here, not in the list: a look at Topics and back is one visit.
  const lastVisit = useLastVisit(id, get('fact') === id);
  const ai = connection.kind === 'ready' && !!connection.status.ai;

  useEffect(() => {
    if (!page || !focusTitle) return;
    focusTitle = false;
    root.current?.parentElement?.querySelector<HTMLElement>('[data-pane-title]')?.focus();
  }, [page]);

  if (!page)
    return read.error ? (
      <Empty icon="error-outline" title={read.error.message} body={read.error.next} action={<Button onClick={() => void read.reload()}>{t('common.retry')}</Button>} />
    ) : (
      <RowSkeleton count={5} />
    );
  const { card, topics } = page;
  // A tab closes the story beside it, and picking is a step Back can undo only between pages.
  const show = (next: FactTab | null) => go({ tab: next, topic: null, ...(three && { article: null, publication: null, name: null, country: null }) }, { replace: true });
  const menu = t('facts.page.menuA11y');
  return (
    <>
      <PaneHeader
        long
        title={card.statement}
        end={
          <Menu
            label={menu}
            trigger={
              <button type="button" aria-label={menu} title={menu} className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-surface">
                <Icon name="more-horiz" size={20} />
              </button>
            }
          >
            {ai && <MenuItem icon="edit" label={t('facts.page.edit')} onClick={() => openChat({ page: 'interest', subject: card.id, draft: t('meraDraft.changeInterest', { statement: card.statement }) })} />}
            <MenuItem icon="delete-outline" label={t('common.delete')} danger onClick={async () => (await actions.remove(card.id, card.statement)) && onRemoved()} />
          </Menu>
        }
      />
      <div ref={root} className="flex w-full max-w-[720px] flex-col gap-3 px-4 md:px-5">
        {three ? (
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="me-auto text-title">
              {t('common.articles')} {page.articles.length > 0 && <span className="tabular-nums">{number(page.articles.length)}</span>}
            </h3>
            {(['topics', 'config'] as const).map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={tab === id}
                onClick={() => show(tab === id ? null : id)}
                className={cn('min-h-9 cursor-pointer rounded-full border px-3.5 text-body font-semibold', tab === id ? 'border-ink bg-ink text-on-accent' : 'border-line hover:border-ink-3')}
              >
                {id === 'topics' ? [t('facts.page.topicsTab'), topics.length > 0 && number(topics.length)].filter(Boolean).join(' ') : t('nav.page.config')}
              </button>
            ))}
          </div>
        ) : (
          <PillSwitch
            fill
            label={t('facts.page.title')}
            value={tab ?? 'articles'}
            options={[
              { value: 'articles', label: t('common.articles'), count: page.articles.length || undefined },
              { value: 'topics', label: t('facts.page.topicsTab'), count: topics.length || undefined },
              { value: 'config', label: t('nav.page.config') },
            ]}
            onChange={(v) => show(v === 'articles' ? null : v)}
          />
        )}
        {!three && tab === 'topics' ? (
          <FactTopics page={page} reload={read.reload} onRemoved={onRemoved} />
        ) : !three && tab === 'config' ? (
          <FactConfig page={page} reload={read.reload} />
        ) : (
          <FactArticles
            page={page}
            sort={sort}
            onSort={onSort}
            three={three}
            preview={preview}
            lastVisit={lastVisit}
            onNext={(id) => {
              focusTitle = true;
              onNext(id);
            }}
          />
        )}
      </div>
    </>
  );
}
