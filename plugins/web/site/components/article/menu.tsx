'use client';

import { useState } from 'react';
import { Menu, MenuItem, MenuLevel } from '@/components/ui/menu';
import { useAddress } from '@/lib/address';
import { archiveMove, menuRows, type MenuRowId } from '@/lib/article';
import { t } from '@/lib/i18n';
import { openSheet } from '@/lib/sheets';
import type { IconName } from '@/components/ui/icon';
import type { Anchor, ArticleActions } from './actions';

/** A row a list adds to the menu, after "Follow this story". */
export interface ExtraRow {
  icon: IconName;
  label: string;
  danger?: boolean;
  run(): void;
}

export type MenuStart = 'main' | 'saved';
type Level = MenuStart | 'source' | 'support' | 'followed';

const external = (url: string) => () => void window.open(url, '_blank', 'noopener,noreferrer');

/** The ••• menu: one menu with levels. Also the two rows of a filled bookmark. */
export function ArticleMenu({
  actions,
  at,
  start,
  compact,
  extra = [],
  onFeedback,
  onClose,
}: {
  actions: Omit<ArticleActions, 'element'>;
  at: Anchor;
  start: MenuStart;
  compact: boolean;
  extra?: ExtraRow[];
  onFeedback(): void;
  onClose(): void;
}) {
  const { go } = useAddress();
  const [level, setLevel] = useState<Level>(start);
  const a = actions.article;
  const back = () => setLevel('main');
  const move = archiveMove(a.saved);
  const follow = () => openSheet({ kind: 'follow', article: a });

  const pick: Record<MenuRowId, () => void> = {
    feedback: () => {
      onClose();
      onFeedback();
    },
    save: () => (a.saved ? actions.remove() : actions.save()),
    share: actions.share,
    archive: () => actions.move(move.list),
    follow: () => (a.storyId ? setLevel('followed') : follow()),
    source: () => setLevel('source'),
    support: () => setLevel('support'),
  };

  let body;
  if (level === 'saved') {
    body = (
      <>
        <MenuItem icon={a.saved === 'archive' ? 'unarchive' : 'archive'} label={t(a.saved === 'archive' ? 'library.saved.readLater' : 'library.saved.archive')} onClick={() => actions.move(move.list)} />
        <MenuItem icon="delete-outline" label={t('savedSuggestions.removeShort')} onClick={actions.remove} />
      </>
    );
  } else if (level === 'source') {
    body = (
      <MenuLevel title={a.publisher} onBack={back}>
        <MenuItem icon="info-outline" label={t('articleMenu.aboutSource')} onClick={actions.openPublication} />
        {a.publisher && <MenuItem icon="block" label={t('articleMenu.notPreferred')} onClick={actions.hide} />}
      </MenuLevel>
    );
  } else if (level === 'support') {
    body = (
      <MenuLevel title={t('articleMenu.support')} onBack={back}>
        <MenuItem icon="forum" label={t('support.askReddit')} hint="r/meranews" onClick={external('https://www.reddit.com/r/meranews/')} />
        <MenuItem icon="quiz" label={t('preferences.faq')} onClick={external('https://mera.news/faq')} />
        <MenuItem icon="school" label={t('articleMenu.tutorial')} onClick={() => go({ page: 'guides', guide: 'article' }, { path: '/settings/' })} />
      </MenuLevel>
    );
  } else if (level === 'followed') {
    body = (
      <MenuLevel title={t('trackedStories.alreadyTrackingTitle')} note={t('trackedStories.alreadyTrackingBody')} onBack={back}>
        <MenuItem icon="open-in-new" label={t('trackedStories.goToStoryAction')} onClick={() => go({ story: a.storyId }, { path: '/stories/' })} />
        <MenuItem icon="add" label={t('trackedStories.followAnotherAngle')} onClick={follow} />
      </MenuLevel>
    );
  } else {
    body = menuRows(a, compact).flatMap((r) => [
      <MenuItem key={r.id} icon={r.icon} label={r.label} hint={r.hint} opens={r.opens && r.id !== 'feedback'} onClick={pick[r.id]} />,
      ...(r.id === 'follow' ? extra.map((x) => <MenuItem key={x.label} icon={x.icon} label={x.label} danger={x.danger} onClick={x.run} />) : []),
    ]);
  }

  return (
    <Menu label={t('articleMenu.openA11y')} at={at} onClose={onClose}>
      {body}
    </Menu>
  );
}
