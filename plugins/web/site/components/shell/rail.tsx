'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { MeraMark } from '@/components/glyphs/mera-mark';
import { TabIcon } from '@/components/glyphs/tab-icon';
import { useNewsSign } from '@/components/news-server/sign';
import { TAB_PATHS, tabHref, tabOf, useAddress, type Tab } from '@/lib/address';
import { useRead, type Reads } from '@/lib/api';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';
import { useSetup } from '@/lib/setup';
import { cn } from '@/lib/utils';

const TABS: [Tab, string][] = [
  ['feed', 'feed.forYouTitle'],
  ['stories', 'nav.page.stories'],
  ['world', 'tabs.exploreTitle'],
  ['library', 'tabs.library'],
  ['you', 'tabs.settings'],
];
/** The tab setup's question is about. */
const ASKED: Record<string, Tab> = { live: 'world', trust: 'world', follow: 'stories', facts: 'feed', feed: 'feed' };

/** What the rail and the bottom bar both draw. */
/** When the reader left "For you" in this visit; only what came since lights its dot. */
let feedLeft: number | null = null;

export function useTabs() {
  const address = useAddress();
  const router = useRouter();
  const setup = useSetup();
  const alert = !!useNewsSign()?.alert;
  const [played, setPlayed] = useState<Tab | null>(null);
  const here = tabOf(address.path);
  if (here === 'feed') feedLeft = null;
  else feedLeft ??= Date.now();
  const nav = useRead<Reads['/api/nav/']>(feedLeft === null ? '/api/nav/' : `/api/nav/?since=${feedLeft}`, { live: true }).data;
  const asked = setup.step ? ASKED[setup.step] : undefined;

  const click = (e: MouseEvent, tab: Tab) => {
    // A new tab or window is the browser's own business.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (setup.blocked('tab')) return;
    setPlayed(tab);
    if (tab !== here) return router.push(tabHref(tab));
    // The open tab: to its root and to the top; already there, it refreshes.
    const first = document.querySelector<HTMLElement>('[data-pane-scroller]');
    if (address.path !== TAB_PATHS[tab] || location.search) {
      router.push(TAB_PATHS[tab]);
      first?.scrollTo({ top: 0 });
    } else if (first && first.scrollTop > 0) first.scrollTo({ top: 0, behavior: 'smooth' });
    else window.dispatchEvent(new CustomEvent('mera:refresh', { detail: tab }));
  };

  return TABS.map(([id, key]) => {
    const label = t(key);
    const current = id === here;
    // "For you" has a dot only while the reader is elsewhere.
    const news = !!(nav && (id === 'feed' || id === 'stories' || id === 'library') && nav[id] && !(id === 'feed' && current));
    const warn = id === 'you' && alert;
    return {
      id,
      label,
      current,
      dot: warn ? ('warning' as const) : news ? ('mark' as const) : null,
      /** The accessible name, when it says more than the label. */
      name: warn ? t('web.shell.settingsAlert') : news ? t('nav.tabNewA11y', { label }) : undefined,
      href: tabHref(id),
      /** In setup only the question's tab is in full ink, whichever page is open. */
      ink: asked ? id === asked : current,
      off: !!asked && id !== asked,
      play: played === id,
      click: (e: MouseEvent) => click(e, id),
    };
  });
}

export function TabDot({ dot }: { dot: 'mark' | 'warning' | null }) {
  if (!dot) return null;
  return <span aria-hidden className={cn('absolute rounded-full', dot === 'warning' ? '-end-1 -top-1 size-2 bg-warning' : '-end-1 -top-0.5 size-[7px] bg-mark')} />;
}

export function Rail(): ReactNode {
  const tabs = useTabs();
  const wide = useLayout().rail === 'wide';
  const { blocked } = useSetup();
  const list = useRef<HTMLDivElement>(null);
  const [marker, setMarker] = useState<{ top: number; height: number } | null>(null);
  const current = tabs.find((tab) => tab.current)?.id;
  useLayoutEffect(() => {
    const on = list.current?.querySelector<HTMLElement>('[aria-current="page"]');
    setMarker(on ? { top: on.offsetTop, height: on.offsetHeight } : null);
  }, [current, wide]);
  return (
    <nav aria-label={t('web.shell.tabs')} className={cn('flex shrink-0 flex-col gap-4 overflow-y-auto border-e border-line px-2 py-4', wide ? 'w-52' : 'w-21')}>
      <Link href="/" aria-label="Mera News" onClick={(e) => blocked('tab') && e.preventDefault()} className={cn('flex size-11 items-center justify-center rounded-full', wide ? 'ms-1' : 'self-center')}>
        <MeraMark size={32} state="still" />
      </Link>
      <div ref={list} className="relative flex flex-col gap-1">
        {marker && <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 rounded-group bg-surface transition-[translate,height] duration-180 [[data-motion=off]_&]:transition-none" style={{ translate: `0 ${marker.top}px`, height: marker.height }} />}
        {tabs.map((tab) => (
          <a
            key={tab.id}
            href={tab.href}
            onClick={tab.click}
            data-tab={tab.id}
            aria-current={tab.current ? 'page' : undefined}
            aria-label={tab.name}
            className={cn(
              'relative flex items-center rounded-group active:opacity-85',
              wide ? 'min-h-11 gap-3 px-3 text-body' : 'min-h-15 flex-col justify-center gap-1 px-1 py-1.5 text-center text-[0.6875rem] leading-4',
              tab.ink ? 'font-semibold text-ink' : 'text-ink-3 hover:text-ink',
              tab.off && 'opacity-45',
            )}
          >
            <span className="relative flex">
              <TabIcon tab={tab.id} play={tab.play} />
              <TabDot dot={tab.dot} />
            </span>
            {tab.label}
          </a>
        ))}
      </div>
    </nav>
  );
}
