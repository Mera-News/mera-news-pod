'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useFactActions } from '@/components/facts/actions';
import { FactCard } from '@/components/facts/card';
import { folded } from '@/components/facts/logic';
import { ExampleLine } from '@/components/facts/starters';
import { ForYouSwitch } from '@/components/feed/switch';
import { useConnection } from '@/components/session';
import { SetupArea } from '@/components/setup/area';
import { PaneHeader, usePane } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { useAddress } from '@/lib/address';
import type { FactCard as Fact, Read } from '@/lib/api';
import { openChat } from '@/lib/chat';
import { t } from '@/lib/i18n';
import { useSetup } from '@/lib/setup';
import { ProfileConfig } from './config';

const OPENED = 'mera-facts-open';

export interface ProfileListProps {
  facts: Read<{ facts: Fact[] }>;
  /** The fact in the address, and the one beside the list without being picked. */
  picked: string | null;
  shown: string | null;
  view: string | null;
  onAdd: () => void;
  onOpen: (id: string) => void;
  onView: (view: 'publications' | 'changes') => void;
  onRemoved: (id: string) => void;
  /** "What should Mera know?" is open in the next pane. */
  stepBeside: boolean;
}
export function ProfileList({ facts, picked, shown, view, stepBeside, onAdd, onOpen, onView, onRemoved }: ProfileListProps): ReactNode {
  const { go } = useAddress();
  const setup = useSetup();
  const connection = useConnection();
  const actions = useFactActions();
  const { scroller } = usePane();
  const cards = facts.data?.facts;
  const [opened, setOpened] = useState(() => {
    try {
      return sessionStorage.getItem(OPENED) === '1';
    } catch {
      return false;
    }
  });
  // The facts that were here at the start; any other has just arrived.
  const known = useRef<Set<string>>(null);
  if (cards && !known.current) known.current = new Set(cards.map((c) => c.id));
  const fresh = (cards ?? []).filter((c) => !known.current?.has(c.id)).map((c) => c.id);
  const arrived = fresh.join();
  useEffect(() => {
    if (arrived) scroller.current?.scrollTo({ top: 0 });
  }, [arrived, scroller]);

  const short = folded(cards ?? [], opened);
  // A fact that is picked or new is never left in the folded part.
  const hidden = short.more > 0 && (cards ?? []).slice(short.shown.length).some((c) => c.id === picked || fresh.includes(c.id));
  const { shown: list, more } = hidden ? folded(cards ?? [], true) : short;
  const open = () => {
    setOpened(true);
    try {
      sessionStorage.setItem(OPENED, '1');
    } catch {
      // Storage can be blocked; it folds again next time.
    }
  };
  const ai = connection.kind === 'ready' && !!connection.status.ai;
  return (
    <>
      <PaneHeader
        title={t('feed.forYouTitle')}
        end={<ForYouSwitch value="profile" />}
      />
      <div className="flex w-full max-w-[720px] flex-col gap-3 px-4 pt-2 md:px-5">
        {/* The open step asks the same: with no fact yet the button would only repeat it. */}
        {(setup.on || !stepBeside || !!cards?.length) && (
          <SetupArea name="profile.add">
            <Button icon="add" className="w-full" onClick={onAdd}>
              {t('facts.addFact')}
            </Button>
          </SetupArea>
        )}
        {/* Nothing until the facts are read, so the empty words never flash. */}
        {!cards && facts.error && <Empty icon="error-outline" title={facts.error.message} body={facts.error.next} action={<Button onClick={() => void facts.reload()}>{t('common.retry')}</Button>} />}
        {cards && (
          <SetupArea name="profile.facts" className="flex flex-col gap-3">
            {list.map((card) => (
              <div key={card.id} className={fresh.includes(card.id) ? 'm mm-land' : undefined}>
                <FactCard
                  card={card}
                  selected={picked === card.id ? true : shown === card.id ? 'preview' : undefined}
                  onOpen={() => onOpen(card.id)}
                  onRetry={() => void actions.retry(card.id)}
                  onRemove={setup.on ? undefined : async () => (await actions.remove(card.id, card.statement)) && onRemoved(card.id)}
                />
              </div>
            ))}
            {more > 0 && (
              <Button variant="text" icon="expand-more" onClick={open}>
                {t('factCheck.showMoreSources', { count: more })}
              </Button>
            )}
          </SetupArea>
        )}
        {cards && !cards.length && (
          <div className="flex flex-col items-start gap-3 py-2">
            <p className="text-body text-pretty text-ink-2">{t('you.profile.factsEmpty')}</p>
            {!setup.on && (
              <Button variant="outline" size="sm" onClick={() => go({ page: 'guides', guide: 'facts' }, { path: '/settings/' })}>
                {t('interests.learnAbout')}
              </Button>
            )}
            {ai && !setup.on && !stepBeside && <ExampleLine onClick={() => openChat({ page: 'profile' })} />}
          </div>
        )}
        {!setup.on && <ProfileConfig view={view} onView={onView} />}
      </div>
    </>
  );
}
