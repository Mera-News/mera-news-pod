'use client';

// Search by words: the field heads the first pane. The words stay in this page's memory: never in an
// address, a title, a log or storage.
import { useEffect, useRef, useState } from 'react';
import { ArticleRow } from '@/components/article/card';
import { EmptyScene, PaneHint } from '@/components/glyphs/empty-scene';
import { joined } from '@/components/explore/logic';
import { usePaged, type Paged } from '@/components/explore/use-paged';
import { Spinner } from '@/components/motion/hex-ring';
import { ReaderPane } from '@/components/reader/pane';
import { PaneHeader, Panes } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { More } from '@/components/ui/more';
import { useAddress } from '@/lib/address';
import { useWrite, type ArticleView, type Page } from '@/lib/api';
import { useChatRequest } from '@/lib/chat';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';
import { cn } from '@/lib/utils';

function useSettled(value: string, ms: number) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

export function SearchPage() {
  const { get, go } = useAddress();
  const { panes } = useLayout();
  const post = useWrite();
  const [typed, setTyped] = useState('');
  const settled = useSettled(typed.trim(), 300);
  // From 2 characters; a cleared field drops the list at once.
  const words = typed.trim().length >= 2 && settled.length >= 2 ? settled : null;
  const list = usePaged<Page<ArticleView>>(words, (after) => post<Page<ArticleView>>('/api/search/', { text: words, after }));
  const items = joined([], list.page?.items ?? []);

  const article = get('article');
  const reading = !!(article || get('publication') || get('name'));
  const first = useRef<string | null>(null);
  if (!first.current || !items.some((a) => a.id === first.current)) first.current = items[0]?.id ?? null;
  const preview = panes > 1 ? first.current : null;
  const close = () => go({ article: null, from: null, publication: null, name: null, country: null, pub: null });
  // shortcut: one step back, which with an open article closes it first; keep the page came from if the history grows one.
  const leave = () => (history.length > 1 ? history.back() : go({}, { path: '/explore/' }));

  const chat = useChatRequest();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('[data-overlay]')) return;
      const inField = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if (e.key === '/' && !inField) {
        e.preventDefault();
        field.current?.focus();
      } else if (e.key === 'Escape' && !reading && !chat) leave();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const results = (
    <>
      <PaneHeader
        start={
          <div role="search" className={cn('flex w-full min-w-0 items-center gap-1', panes > 1 && 'max-w-[400px]')}>
            <div className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full border border-ink-3 ps-3.5 pe-1 focus-within:border-ink">
              <Icon name="search" size={20} className="shrink-0 text-ink-3" />
              <input
                ref={field}
                autoFocus
                aria-label={t('world.search.placeholder')}
                placeholder={t('world.search.placeholder')}
                value={typed}
                maxLength={200}
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setTyped(e.target.value)}
                className="min-w-0 flex-1 bg-transparent text-body text-ink outline-none placeholder:text-ink-3"
              />
              {typed && <IconButton icon="cancel" size={16} label={t('trackedStories.filter.clear')} onClick={() => (setTyped(''), field.current?.focus())} />}
            </div>
            <Button variant="text" size="sm" onClick={leave}>
              {t('common.cancel')}
            </Button>
          </div>
        }
      />
      <Results words={words} typed={typed.trim()} list={list} items={items} selected={article} preview={reading ? null : preview} onOpen={(a) => go({ article: a.id, from: null, publication: null, name: null, country: null, pub: null })} />
    </>
  );

  return (
    <Panes
      depth={reading ? 1 : 0}
      levels={[
        { id: 'results', label: t('world.search.placeholder'), node: results },
        { id: 'reader', label: t('web.article.pane'), node: <ReaderPane preview={preview ? { id: preview } : null} />, empty: !reading && !preview, parent: close },
      ]}
    />
  );
}

function Results({
  words,
  typed,
  list,
  items,
  selected,
  preview,
  onOpen,
}: {
  words: string | null;
  typed: string;
  list: Paged<Page<ArticleView>>;
  items: ArticleView[];
  selected: string | null;
  preview: string | null;
  onOpen(a: ArticleView): void;
}) {
  const offline = typeof navigator !== 'undefined' && !navigator.onLine;
  if (typed.length < 2) return <PaneHint>{t('world.search.empty')}</PaneHint>;
  if (!words || (!list.page && !list.error)) return <Spinner label={t('subscriptions.searchInFlight')} className="p-8" />;
  if (!list.page)
    return (
      <div role="alert" className="flex flex-1 flex-col">
        <Empty
          scene="failed"
          title={offline ? t('world.offline') : t('world.search.errorRetry')}
          action={
            <Button variant="outline" size="sm" onClick={() => void list.reload()}>
              {t('common.retry')}
            </Button>
          }
        />
      </div>
    );
  if (!items.length)
    return (
      <div role="status" className="flex flex-col items-center gap-3 px-6 py-12 text-center">
        <EmptyScene kind="search" />
        <p className="text-title">{t('world.search.noMatch')}</p>
        <p className="text-body text-ink-2">{t('world.search.noMatchTry')}</p>
      </div>
    );
  return (
    <div className="px-1 md:px-2">
      {items.map((a) => (
        <ArticleRow key={a.id} a={a} surface="search" publicationOpens={false} selected={selected === a.id ? true : preview === a.id ? 'preview' : undefined} onOpen={() => onOpen(a)} />
      ))}
      {list.page.cursor && <More loading={list.moreBusy} failed={list.moreFailed} onMore={list.more} />}
    </div>
  );
}
