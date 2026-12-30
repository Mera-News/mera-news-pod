'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo } from 'react';

export interface Address {
  path: string;
  get(key: string): string | null;
  /** Sets keys of the query; null deletes. `path` goes to another tab and drops every key not in the patch. */
  go(patch: Record<string, string | null>, opts?: { replace?: boolean; path?: string }): void;
}

export type Tab = 'feed' | 'stories' | 'world' | 'library' | 'you';
export const TAB_PATHS: Record<Tab, string> = { feed: '/', stories: '/stories/', world: '/explore/', library: '/library/', you: '/settings/' };

const slashed = (path: string) => (path.endsWith('/') ? path : `${path}/`);

/** The tab an address belongs to; Search is part of Explore. */
export function tabOf(url: string): Tab | null {
  const path = slashed(url.split('?')[0]!);
  if (path === '/search/') return 'world';
  return (Object.keys(TAB_PATHS) as Tab[]).find((tab) => TAB_PATHS[tab] === path) ?? null;
}

/** The address `go` makes from where the page is now. */
export function nextUrl(path: string, query: string, patch: Record<string, string | null>, to?: string): string {
  const target = slashed(to ?? path);
  const q = new URLSearchParams(target === slashed(path) ? query : '');
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) q.delete(k);
    else q.set(k, v);
  }
  const s = q.toString();
  return s ? `${target}?${s}` : target;
}

// Where each tab was left, for the visit only.
const kept = new Map<Tab, string>();
export function remember(url: string) {
  const tab = tabOf(url);
  if (tab) kept.set(tab, url);
}
/** What the rail links to. */
export const tabHref = (tab: Tab) => kept.get(tab) ?? TAB_PATHS[tab];

/** The only code that reads or writes the query. */
export function useAddress(): Address {
  const path = slashed(usePathname());
  const search = useSearchParams();
  const router = useRouter();
  return useMemo(
    () => ({
      path,
      get: (key) => search.get(key),
      go(patch, opts) {
        // From the address bar, not from the last render: two calls in one click keep each other's keys.
        const from = slashed(location.pathname);
        const url = nextUrl(from, location.search, patch, opts?.path);
        if (url === nextUrl(from, location.search, {})) return;
        // The same page changes only its query, without a page load.
        if (url.split('?')[0] === from) history[opts?.replace ? 'replaceState' : 'pushState'](null, '', url);
        else router[opts?.replace ? 'replace' : 'push'](url);
      },
    }),
    [path, search, router],
  );
}
