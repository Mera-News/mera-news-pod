'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { TabIcon } from '@/components/glyphs/tab-icon';
import { useAddress } from '@/lib/address';
import { t } from '@/lib/i18n';
import { useSetup } from '@/lib/setup';
import { cn } from '@/lib/utils';
import { TabDot, useTabs } from './rail';

/** True while the reader scrolls down a pane, so the bar makes room. */
function useFolded(path: string) {
  const [folded, setFolded] = useState(false);
  useEffect(() => {
    setFolded(false);
    const tops = new WeakMap<Element, number>();
    const onScroll = (e: Event) => {
      const el = e.target;
      if (!(el instanceof Element)) return;
      const was = tops.get(el);
      tops.set(el, el.scrollTop);
      if (was === undefined) return;
      const moved = el.scrollTop - was;
      if (moved > 4 && el.scrollTop > 56) setFolded(true);
      else if (moved < -4) setFolded(false);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, [path]);
  return folded;
}

/** Under 768 px: the five tabs, icons only. */
export function TabBar({ inert }: { inert?: boolean }): ReactNode {
  const tabs = useTabs();
  const setup = useSetup().on;
  // Setup's card points at the bar, so it stays.
  const folded = useFolded(useAddress().path) && !setup;
  return (
    <nav
      aria-label={t('web.shell.tabs')}
      inert={inert}
      className={cn('fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-base pb-[env(safe-area-inset-bottom)] transition-transform duration-150 [[data-motion=off]_&]:transition-none', folded && 'translate-y-full focus-within:translate-y-0')}
    >
      {tabs.map((tab) => (
        <a
          key={tab.id}
          href={tab.href}
          onClick={tab.click}
          data-tab={tab.id}
          aria-current={tab.current ? 'page' : undefined}
          aria-label={tab.name ?? tab.label}
          className={cn('flex h-14 flex-1 items-center justify-center active:opacity-85', tab.ink ? 'text-ink' : 'text-ink-3', tab.off && 'opacity-45')}
        >
          <span className="relative flex">
            <TabIcon tab={tab.id} play={tab.play} />
            <TabDot dot={tab.dot} />
          </span>
        </a>
      ))}
    </nav>
  );
}
