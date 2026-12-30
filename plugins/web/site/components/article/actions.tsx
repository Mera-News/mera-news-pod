'use client';

import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from 'react';
import { toast } from '@/lib/toast';
import { useAddress } from '@/lib/address';
import { useWrite, type ArticleSurface, type ArticleView, type SavedList, type Writes } from '@/lib/api';
import { archiveMove, shareMessage } from '@/lib/article';
import { t } from '@/lib/i18n';
import { FeedbackSheet } from './feedback';
import { ArticleMenu, type ExtraRow, type MenuStart } from './menu';

/** True inside the reader pane: a publication opened from there keeps the article to go back to. */
export const InReader = createContext(false);

export type Anchor = HTMLElement | { x: number; y: number };

// What this visit changed, so every card of an article agrees before its list is read again (Explore,
// Search and the related list are never read live). A change counts only while the list still says what
// it said when the change was made.
interface Changed {
  saved?: { was: SavedList | null; now: SavedList | null };
  answered?: true;
}
let changed: Record<string, Changed> = {};
const listeners = new Set<() => void>();
const change = (id: string, patch: Changed) => {
  changed = { ...changed, [id]: { ...changed[id], ...patch } };
  listeners.forEach((l) => l());
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const NOTHING: Changed = {};

export interface ArticleActions {
  /** The article as it stands now. */
  article: ArticleView;
  save(): void;
  move(list: SavedList): void;
  remove(): void;
  share(): void;
  openMenu(anchor: Anchor): void;
  openFeedback(anchor: Anchor): void;
  openPublication(): void;
  hide(): void;
  /** The filled bookmark: its two rows, never an unsave by itself. */
  bookmark(anchor: Anchor): void;
  /** True once a click here changed the mark, so it may play. */
  played: { saved: boolean; feedback: boolean };
  /** Draw it once beside the card: the menu and the feedback sheet. */
  element: ReactNode;
}

export function useOpenPublication(a: ArticleView): () => void {
  const { go } = useAddress();
  const inReader = useContext(InReader);
  return () =>
    go({
      publication: a.publisherId,
      name: a.publisherId ? null : a.publisher,
      country: a.publisherId ? null : a.country,
      pub: null,
      ...(!inReader && { article: null, from: null }),
    });
}

/** `page`: the article page, which says so when a story is saved or removed. `compact`: the menu carries feedback, save and share. */
export function useArticleActions(a: ArticleView, _surface: ArticleSurface, opts: { page?: boolean; compact?: boolean; extra?: ExtraRow[] } = {}): ArticleActions {
  const post = useWrite();
  const openPublication = useOpenPublication(a);
  const mine = useSyncExternalStore(subscribe, () => changed[a.id] ?? NOTHING, () => NOTHING);
  const saved = mine.saved && mine.saved.was === a.saved ? mine.saved.now : a.saved;
  const article: ArticleView = { ...a, saved, feedback: a.feedback || !!mine.answered };
  const [menu, setMenu] = useState<{ at: Anchor; start: MenuStart } | null>(null);
  const [feedback, setFeedback] = useState<{ back: Anchor | null } | null>(null);
  const [played, setPlayed] = useState({ saved: false, feedback: false });

  const run = (job: () => Promise<void>) => {
    void job().catch(() => toast({ tone: 'error', title: t('articleMenu.actionFailed'), action: { label: t('common.retry'), run: () => run(job) } }));
  };
  const setSaved = (now: SavedList | null) => {
    change(a.id, { saved: { was: a.saved, now } });
    setPlayed((p) => ({ ...p, saved: true }));
  };
  const undoable = (title: string, undo: string, before: SavedList | null) =>
    toast({
      tone: 'success',
      title,
      undo: async () => {
        await post('/api/undo/', { undo });
        setSaved(before);
      },
    });

  const keep = (list: SavedList, title: string | null) => {
    const before = saved;
    run(async () => {
      const r = await post<Writes['/api/library/save/'][1]>('/api/library/save/', { id: a.id, list });
      setSaved(r.saved);
      if (title) undoable(title, r.undo, before);
    });
  };

  const save = () => keep('later', opts.page ? t('savedSuggestions.savedToastMessage') : null);
  const actions: Omit<ArticleActions, 'element'> = {
    article,
    played,
    save,
    move: (list) => keep(list, archiveMove(saved).done),
    remove: () => {
      const before = saved;
      run(async () => {
        const r = await post<Writes['/api/library/unsave/'][1]>('/api/library/unsave/', { id: a.id });
        setSaved(null);
        if (opts.page) undoable(t('savedSuggestions.removedToastMessage'), r.undo, before);
      });
    },
    share: () =>
      run(async () => {
        const text = shareMessage(a);
        if (navigator.share) {
          // Closing the system's share box is not a failure.
          await navigator.share({ text }).catch((e: unknown) => {
            if (!(e instanceof Error && e.name === 'AbortError')) throw e;
          });
          return;
        }
        await navigator.clipboard.writeText(text);
        toast({ tone: 'success', title: t('web.article.linkCopied') });
      }),
    openMenu: (at) => setMenu({ at, start: 'main' }),
    openFeedback: () => setFeedback({ back: null }),
    bookmark: (at) => (saved ? setMenu({ at, start: 'saved' }) : save()),
    openPublication,
    hide: () =>
      run(async () => {
        const ref = { publisherId: a.publisherId, name: a.publisher, country: a.country };
        const r = await post<Writes['/api/publications/set/'][1]>('/api/publications/set/', { ...ref, choice: 'hidden' });
        toast({
          tone: 'success',
          title: t('articleMenu.notPreferredDone', { publisher: a.publisher }),
          undo: async () => void (await post('/api/undo/', { undo: r.undo })),
          // The stories leave only once the hide can no longer be taken back.
          onGone: () => void post('/api/publications/keep/', { undo: r.undo }).catch(() => {}),
        });
      }),
  };
  return {
    ...actions,
    element: (
      <>
        {menu && (
          <ArticleMenu
            actions={actions}
            at={menu.at}
            start={menu.start}
            compact={!!opts.compact}
            extra={opts.extra}
            onFeedback={() => setFeedback({ back: menu.at })}
            onClose={() => setMenu(null)}
          />
        )}
        {feedback && (
          <FeedbackSheet
            article={article}
            onAnswered={() => {
              change(a.id, { answered: true });
              setPlayed((p) => ({ ...p, feedback: true }));
            }}
            onBack={feedback.back ? () => setMenu({ at: feedback.back!, start: 'main' }) : undefined}
            onClose={() => setFeedback(null)}
          />
        )}
      </>
    ),
  };
}
