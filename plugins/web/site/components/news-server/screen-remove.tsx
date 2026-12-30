'use client';

// Removing one publication: its row goes at once, the call waits for the undo toast to go, and a tab
// that closes before that sends it on its way out.
import { useSyncExternalStore } from 'react';
import { sessionToken } from '@/components/session';
import { number } from '@/lib/format';
import { t } from '@/lib/i18n';
import { toast } from '@/lib/toast';

const P = 'web.newsServer.screen.publications';

/** Address to the list it was removed under, until the removal is sent and read back. */
const pending = new Map<string, string>();
let gone: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const changed = () => {
  gone = new Set(pending.keys());
  listeners.forEach((l) => l());
};
const keep = (url: string) => {
  pending.delete(url);
  changed();
};

function leaving() {
  for (const [url, list] of pending) {
    void fetch('/api/sources/change/', {
      method: 'POST',
      keepalive: true,
      headers: { authorization: `Bearer ${sessionToken() ?? ''}`, 'content-type': 'application/json' },
      body: JSON.stringify({ list, remove: [url] }),
    }).catch(() => {});
  }
  pending.clear();
}

/** The addresses whose rows are not shown. */
export const useRemoving = (): ReadonlySet<string> =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    () => gone,
    () => gone,
  );

export function removeOne(feed: { url: string; name: string; articles: number }, list: string, send: () => Promise<unknown>): void {
  window.addEventListener('pagehide', leaving);
  pending.set(feed.url, list);
  changed();
  toast({
    title: t(`${P}.removing`, { name: feed.name, count: feed.articles, formatted: number(feed.articles) }),
    undo: async () => keep(feed.url),
    onGone: () => {
      if (!pending.has(feed.url)) return;
      void send()
        .catch((e: unknown) => toast({ tone: 'error', title: e instanceof Error ? e.message : t('common.tryAgain') }))
        .finally(() => keep(feed.url));
    },
  });
}
