'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';

const to = (path: string, query: Record<string, string | null>) => {
  const q = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => e[1] !== null));
  return q.size ? `${path}?${q}` : path;
};

/** Where an address the site used before now lives, or null for one it still has. */
export function oldAddress(path: string, search: string, hash: string): string | null {
  const q = new URLSearchParams(search);
  const article = q.get('article');
  switch (path.endsWith('/') ? path : `${path}/`) {
    case '/world/':
      // The words of an old search stay out of the new address.
      return to(q.has('q') ? '/search/' : '/explore/', { article });
    case '/following/':
      return to('/stories/', { story: q.get('id'), article });
    case '/you/':
      return to('/', { page: 'profile', article });
    case '/sources/':
      return to('/settings/', { page: 'server' });
    case '/publication/':
      return to('/explore/', { name: q.get('name'), country: q.get('c') });
    case '/settings/': {
      const page = {
        '#ai': 'ai',
        '#source': 'source',
        '#news-source': 'source',
        '#agent': 'apps',
        '#digest': 'apps',
        '#appearance': 'display',
        '#update': 'update',
        '#login': 'startup',
        '#keep-running': 'startup',
        '#remove': 'remove',
      }[hash];
      return page ? to('/settings/', { page }) : null;
    }
    default:
      return null;
  }
}

/** Sends a bookmark of the old site on to its new place. */
export function OldAddress() {
  const path = usePathname();
  const router = useRouter();
  useEffect(() => {
    const next = oldAddress(path, location.search, location.hash);
    if (next) router.replace(next);
  }, [path, router]);
  return null;
}
