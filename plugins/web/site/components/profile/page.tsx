'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AddFactStep } from '@/components/facts/add-step';
import type { Sort } from '@/components/facts/articles';
import { FactConfig } from '@/components/facts/config';
import { FactPane, type FactTab } from '@/components/facts/pane';
import { stepStays } from '@/components/facts/logic';
import { FactTopics } from '@/components/facts/topics';
import { ReaderPane } from '@/components/reader/pane';
import { SetupArea } from '@/components/setup/area';
import { PaneHeader, Panes } from '@/components/shell/panes';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useAddress } from '@/lib/address';
import { useRead, type FactCard, type FactPage } from '@/lib/api';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';
import { useSetup } from '@/lib/setup';
import { openSheet } from '@/lib/sheets';
import { ChangesView } from './changes';
import { ProfileList } from './list';
import { PublicationsView } from './publications';

const READING = { article: null, publication: null, name: null, country: null, pub: null };
const CLOSED = { ...READING, fact: null, view: null, add: null, tab: null, topic: null, in: null };

// The order of a fact's stories, kept while the page is open.
let keptSort: Sort = 'priority';

/** The one that was beside the list stays while it is still there; else the first. */
const stays = (before: string | null, ids: string[]) => (before && ids.includes(before) ? before : (ids[0] ?? null));

/** The facts, then one of them, then the story that is open. */
export function ProfilePage(): ReactNode {
  const { get, go } = useAddress();
  const { panes } = useLayout();
  const setup = useSetup();
  const facts = useRead<{ facts: FactCard[] }>('/api/facts/', { live: true });
  const cards = facts.data?.facts;
  const three = panes === 3;
  const previews = panes > 1 && !setup.on;

  const asked = get('view');
  const view = asked === 'publications' || asked === 'changes' ? asked : null;
  const picked = get('fact');
  const article = get('article');
  const reading = !!(article || get('publication') || get('name'));
  const asksTab = get('tab');
  const tab: FactTab | null = asksTab === 'topics' || asksTab === 'config' ? asksTab : null;
  const taken = !!(view || picked);
  const byItself = useRef(false);
  byItself.current = stepStays(byItself.current, taken, panes > 1 && cards?.length === 0);
  const adding = byItself.current || (!taken && get('add') === '1');
  const stepDone = (next: { fact?: string }) => {
    byItself.current = false;
    go({ ...next, add: null }, { replace: true });
  };

  const beside = useRef<string | null>(null);
  beside.current = stays(beside.current, cards?.map((c) => c.id) ?? []);
  const factId = view || adding ? null : (picked ?? (previews ? beside.current : null));

  const [sort, setSort] = useState<Sort>(keptSort);
  const fact = useRead<FactPage>(factId ? `/api/fact/?id=${encodeURIComponent(factId)}&sort=${sort}` : null, { live: true });
  const gone = fact.error?.code === 'unknown_fact';

  const story = useRef<string | null>(null);
  story.current = stays(story.current, fact.data?.articles.map((a) => a.id) ?? []);
  const preview = previews && three && factId && !reading && !tab ? story.current : null;

  const closeFact = () => {
    go({ fact: null, tab: null, topic: null, ...READING }, { replace: true });
    void facts.reload();
  };
  useEffect(() => {
    if (gone && picked) closeFact();
  }, [gone, picked]);

  // Setup asks for the first fact by itself; with one pane that is a dialog, opened once.
  const askedOnce = useRef(false);
  useEffect(() => {
    if (askedOnce.current || setup.step !== 'facts' || panes !== 1 || cards?.length !== 0) return;
    askedOnce.current = true;
    openSheet({ kind: 'addFact' });
  }, [setup.step, panes, cards?.length]);

  const aside = three && !!tab && !!factId && !reading;
  const second = view ?? (adding ? 'add' : 'fact');
  return (
    <Panes
      depth={reading || (three && tab) ? 2 : picked || view || adding ? 1 : 0}
      levels={[
        {
          id: 'profile',
          label: t('tabs.profile'),
          node: (
            <ProfileList
              facts={facts}
              picked={picked}
              shown={factId}
              view={view}
              stepBeside={adding && panes > 1}
              onAdd={() => (panes === 1 ? openSheet({ kind: 'addFact' }) : go({ ...CLOSED, add: '1' }))}
              onOpen={(id) => !setup.on && go({ ...CLOSED, fact: id })}
              onView={(next) => go({ ...CLOSED, view: next })}
              onRemoved={(id) => (id === picked ? closeFact() : void facts.reload())}
            />
          ),
        },
        {
          id: second,
          label: view === 'publications' ? t('you.profile.sources') : view === 'changes' ? t('you.profile.changes') : adding ? t('facts.addFact') : t('facts.page.title'),
          empty: !view && !adding && !factId,
          parent: () => go(CLOSED),
          node:
            view === 'publications' ? (
              <PublicationsView />
            ) : view === 'changes' ? (
              <ChangesView />
            ) : adding ? (
              <SetupArea name="dialog">
                <AddFactStep host="pane" onClose={() => stepDone({})} onSaved={(id) => stepDone({ fact: id })} />
              </SetupArea>
            ) : (
              <FactPane
                key={factId}
                id={factId ?? ''}
                read={fact}
                sort={sort}
                onSort={(next) => setSort((keptSort = next))}
                three={three}
                tab={tab}
                preview={preview}
                onRemoved={closeFact}
                onNext={(id) => go({ fact: id, topic: null, ...READING }, { replace: true })}
              />
            ),
        },
        {
          id: 'reader',
          label: aside ? t(tab === 'topics' ? 'facts.page.topicsTab' : 'nav.page.config') : t('web.feed.reader'),
          empty: !reading && !aside && !preview,
          parent: () => go(reading ? READING : { tab: null, topic: null }),
          node: aside ? (
            <>
              <PaneHeader title={t(tab === 'topics' ? 'facts.page.topicsTab' : 'nav.page.config')} />
              <div className="flex w-full max-w-[720px] flex-col gap-3 px-4 md:px-5">
                {!fact.data ? (
                  <RowSkeleton count={4} />
                ) : tab === 'topics' ? (
                  <FactTopics key={factId} page={fact.data} reload={fact.reload} onRemoved={closeFact} />
                ) : (
                  <FactConfig key={factId} page={fact.data} reload={fact.reload} />
                )}
              </div>
            </>
          ) : view === 'changes' || adding ? null : (
            <ReaderPane preview={preview ? { id: preview } : null} />
          ),
        },
      ]}
    />
  );
}
