'use client';

import { Globe, Layers, Newspaper, Rss, Settings, UserRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useConnection } from '@/components/session';
import { cn } from '@/lib/utils';

const ITEMS = {
  feed: { href: '/', label: 'Feed', icon: Newspaper },
  world: { href: '/world/', label: 'World', icon: Globe },
  following: { href: '/following/', label: 'Following', icon: Layers },
  sources: { href: '/sources/', label: 'Sources', icon: Rss },
  you: { href: '/you/', label: 'You', icon: UserRound },
};

/** The main items in order: World leads while no AI service reads for the person. Sources shows only for the one-computer store. */
export function useNav() {
  const c = useConnection();
  const status = c.kind === 'ready' ? c.status : null;
  const { feed, world, following, sources, you } = ITEMS;
  const items = status && !status.ai ? [world, following, feed, you] : [feed, world, following, you];
  if (status && /^127\.0\.0\.1:\d+$/.test(status.dataServer.host)) items.splice(items.length - 1, 0, sources);
  return items;
}

export function Rail() {
  const path = usePathname();
  const nav = useNav();
  if (path.startsWith('/start')) return null;
  const active = (href: string) => (href === '/' ? path === '/' : path.startsWith(href.slice(0, -1)));
  return (
    <nav aria-label="Main" className="sticky top-0 hidden h-dvh w-[76px] shrink-0 flex-col items-center gap-[22px] border-r py-[22px] md:flex">
      <Link href="/" aria-label="Mera News" className="rounded-[9px]">
        {/* eslint-disable-next-line @next/next/no-img-element -- a static export has no image server */}
        <img src="/mark.png" alt="" width={34} height={34} className="size-[34px] rounded-[9px]" />
      </Link>
      <ul className="flex flex-col items-center gap-2">
        {nav.map(({ href, label, icon: Icon }) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={active(href) ? 'page' : undefined}
              className={cn(
                'flex size-[52px] flex-col items-center justify-center gap-1 rounded-[12px] text-[11px] text-muted-foreground transition-colors',
                'hover:bg-muted hover:text-foreground aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground',
              )}
            >
              <Icon aria-hidden className="size-5" strokeWidth={1.75} />
              {label}
            </Link>
          </li>
        ))}
      </ul>
      <Link
        href="/settings/"
        aria-label="Settings"
        aria-current={active('/settings/') ? 'page' : undefined}
        className="mt-auto flex size-[52px] flex-col items-center justify-center gap-1 rounded-[12px] text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground"
      >
        <Settings aria-hidden className="size-5" strokeWidth={1.75} />
        Settings
      </Link>
    </nav>
  );
}
