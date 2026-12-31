'use client';

// Library: the menu, what the chosen page holds, and the opened item, side by side when there is room.
// Narrower, the menu is the switch on top and the panes are the app's own screens.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityCards } from '@/components/library/activity';
import { ActivityDetail } from '@/components/library/activity-detail';
import { failedToast, Inbox } from '@/components/library/inbox';
import { activityPage, detailShown, unreadNow } from '@/components/library/logic';
import { NoteView } from '@/components/library/note';
import { SavedList } from '@/components/library/saved';
import { ReaderPane } from '@/components/reader/pane';
import { Panes, PaneHeader, type Level } from '@/components/shell/panes';
import { PillSwitch } from '@/components/ui/pill-switch';
import { Row, RowGroup } from '@/components/ui/row-group';
import { useAddress } from '@/lib/address';
import { useRead, useWrite, type ActivityFigures, type Reads } from '@/lib/api';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';

type Tab = 'saved' | 'activity' | 'inbox';

/** Nothing open in the last pane. */
const CLOSED = { article: null, from: null, publication: null, name: null, country: null, pub: null };
/** Every key a sub-page keeps. */
const FRESH = { ...CLOSED, view: null, note: null, lang: null };

/** The item a pane shows unasked: the first, and the same one until it goes away. */
function usePreview(ids: string[] | null): string | null {
  const [kept, setKept] = useState<string | null>(null);
  if (!ids) return null;
  const next = kept && ids.includes(kept) ? kept : (ids[0] ?? null);
  if (next !== kept) setKept(next);
  return next;
}

export default function LibraryPage() {
  const { get, go } = useAddress();
  const { panes } = useLayout();
  const post = useWrite();
  const tab: Tab = get('page') === 'activity' ? 'activity' : get('page') === 'inbox' ? 'inbox' : 'saved';
  const view = get('view');
  const archive = tab === 'saved' && view === 'archive';
  const article = get('article');
  const publication = !!(get('publication') || get('name'));
  const reading = !!article || publication;
  const menu = panes === 3;

  const saved = useRead<Reads['/api/library/']>(tab === 'saved' ? `/api/library/?list=${archive ? 'archive' : 'later'}` : null, { live: true });
  const figures = useRead<ActivityFigures>(tab === 'activity' ? '/api/activity/' : null, { live: true });
  // Read on every page: the Inbox's dot.
  const inbox = useRead<Reads['/api/inbox/']>('/api/inbox/', { live: true });
  const notes = inbox.data?.notes ?? [];
  const dot = notes.some((n) => n.unread) || !!inbox.data?.offers.length;

  // Opening the Inbox marks every note read; the unread look stays for this visit.
  const [unread, setUnread] = useState<string[]>([]);
  if (tab === 'inbox') {
    const next = unreadNow(unread, notes);
    if (next !== unread) setUnread(next);
  } else if (unread.length) setUnread([]);
  const toRead = tab === 'inbox' && notes.some((n) => n.unread);
  useEffect(() => {
    // It only puts out a dot; the next change asks again.
    if (toRead) void post('/api/inbox/read/', {}).catch(() => {});
  }, [toRead, post]);

  const reloadSaved = saved.reload;
  const reloadFigures = figures.reload;
  const reloadInbox = inbox.reload;
  useEffect(() => {
    const refresh = (e: Event) => {
      if ((e as CustomEvent).detail !== 'library') return;
      void reloadSaved();
      void reloadFigures();
      void reloadInbox();
    };
    window.addEventListener('mera:refresh', refresh);
    return () => window.removeEventListener('mera:refresh', refresh);
  }, [reloadSaved, reloadFigures, reloadInbox]);

  const open = (next: Tab, patch: Record<string, string | null> = {}, replace = false) => go({ ...FRESH, page: next === 'saved' ? null : next, ...patch }, { replace });
  const remove = useCallback(
    (id: string) => {
      void post('/api/inbox/remove/', { id }).then(() => {
        if (new URLSearchParams(location.search).get('note') === id) go({ note: null, ...CLOSED }, { replace: true });
        return reloadInbox();
      }, failedToast);
    },
    [post, go, reloadInbox],
  );

  // What each page shows in the last pane.
  const savedIds = saved.data?.groups.flatMap((g) => g.articles.map((a) => a.id)) ?? null;
  const savedPreview = usePreview(tab === 'saved' && panes > 1 && !reading ? savedIds : null);
  const noteId = tab === 'inbox' ? get('note') : null;
  const notePreview = usePreview(tab === 'inbox' && panes > 1 && !noteId && !reading && inbox.data ? notes.map((n) => n.id) : null);
  const note = notes.find((n) => n.id === (noteId ?? notePreview)) ?? null;
  const detail = tab === 'activity' ? detailShown(view, figures.data, panes) : null;

  const switcher = !menu && (
    <div className="shrink-0 px-4 pt-3">
      <PillSwitch<Tab>
        fill
        label={t('tabs.library')}
        value={tab}
        options={[
          { value: 'saved', label: t('nav.page.saved') },
          { value: 'activity', label: t('nav.page.stats') },
          { value: 'inbox', label: t('nav.page.inbox'), dot },
        ]}
        onChange={(next) => open(next, {}, true)}
        className="max-w-[720px]"
      />
    </div>
  );

  const contents = (
    <>
      {switcher}
      {tab === 'saved' ? (
        <SavedList key={archive ? 'archive' : 'later'} read={saved} archive={archive} menu={menu} open={article} preview={savedPreview} onOpen={(id) => go({ ...CLOSED, article: id })} />
      ) : tab === 'activity' ? (
        <ActivityCards read={figures} shown={detail?.view ?? null} />
      ) : (
        <Inbox read={inbox} unread={unread} open={noteId} preview={noteId ? null : notePreview} onOpen={(id) => go({ ...CLOSED, note: id })} onRemove={remove} />
      )}
    </>
  );

  // The last pane: an opened article or publication, else what the page keeps there.
  let last: ReactNode = null;
  if (tab === 'saved') last = reading || savedPreview ? <ReaderPane preview={savedPreview ? { id: savedPreview } : null} /> : null;
  else if (reading) last = <ReaderPane onBack={panes > 1 ? () => go(CLOSED) : undefined} />;
  else if (detail) last = <ActivityDetail view={detail.view} figures={figures} />;
  else if (note) last = <NoteView key={note.id} note={note} onArticle={(id) => go({ note: note.id, article: id })} onClose={() => go({ note: null }, { replace: true })} />;

  const nothingCounted = tab === 'activity' && activityPage(figures.data ?? { cards: [] }).empty;
  const picked = reading || !!noteId || (!!view && tab === 'activity' && !nothingCounted);
  const back = () => go(reading ? CLOSED : { note: null, view: null, lang: null, country: null });

  const levels: Level[] = [
    { id: 'contents', label: t(tab === 'saved' ? 'nav.page.saved' : tab === 'activity' ? 'nav.page.stats' : 'nav.page.inbox'), node: contents, parent: archive ? () => go({ view: null, ...CLOSED }) : undefined },
    { id: 'detail', label: t('web.library.detail'), node: last, empty: !last, parent: back },
  ];
  if (menu)
    levels.unshift({
      id: 'menu',
      label: t('tabs.library'),
      node: <Menu tab={tab} archive={archive} dot={dot} open={open} />,
    });
  const depth = (menu ? 1 : 0) + (picked ? 1 : 0);

  return <Panes levels={levels} depth={depth} template={menu ? 'menu' : 'default'} />;
}

function Menu({ tab, archive, dot, open }: { tab: Tab; archive: boolean; dot: boolean; open(tab: Tab, patch?: Record<string, string | null>): void }) {
  const inSaved = tab === 'saved';
  return (
    <>
      <PaneHeader title={t('tabs.library')} />
      <div className="px-2">
        <RowGroup>
          {/* The heading of the two rows under it, which are what open. */}
          <Row icon="bookmark-border" title={t('nav.page.saved')} />
          <Row title={t('library.saved.readLater')} current={inSaved && !archive} onClick={() => open('saved')} end={<></>} className="ps-11" />
          <Row title={t('library.saved.archive')} current={archive} onClick={() => open('saved', { view: 'archive' })} end={<></>} className="ps-11" />
          <Row icon="insights" title={t('nav.page.stats')} current={tab === 'activity'} onClick={() => open('activity')} end={<></>} />
          <Row
            icon="inbox"
            title={t('nav.page.inbox')}
            current={tab === 'inbox'}
            onClick={() => open('inbox')}
            end={dot ? <span role="img" aria-label={t('nav.tabNewA11y', { label: t('nav.page.inbox') })} className="size-[7px] shrink-0 rounded-full bg-mark" /> : <></>}
          />
        </RowGroup>
      </div>
    </>
  );
}
