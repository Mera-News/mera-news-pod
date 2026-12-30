'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Empty } from '@/components/top-bar';
import { useConnection } from '@/components/session';

const ASK = 'Open Mera News from its icon, or ask your assistant to open it.';

/** Shows the page once the pod has let this tab in, and says what to do until then. */
export function Gate({ children }: { children: ReactNode }) {
  const c = useConnection();
  const router = useRouter();
  const path = usePathname();
  const step = c.kind === 'ready' ? c.status.firstRun?.step : undefined;
  // Setup's questions stand over the real pages; every step before it is a screen of /start/.
  const toStart = !!step && step !== 'done' && step !== 'setup' && !path.startsWith('/start/');
  useEffect(() => {
    if (toStart) router.replace('/start/');
  }, [toStart, router]);
  switch (c.kind) {
    case 'ready':
      return toStart ? null : children;
    case 'connecting':
      return (
        <div role="status" className="flex flex-col items-center gap-4 px-6 py-16 text-center text-muted-foreground max-md:flex-1 max-md:justify-center max-md:text-[16px] md:px-7">
          {/* eslint-disable-next-line @next/next/no-img-element -- a static export has no image server */}
          <img src="/mark.png" alt="" width={64} height={64} className="size-16 rounded-[16px] md:hidden" />
          <p>Connecting to Mera News</p>
        </div>
      );
    case 'restarting':
      return (
        <div role="status" className="flex flex-col items-center gap-4 px-6 py-16 text-center text-muted-foreground max-md:flex-1 max-md:justify-center max-md:text-[16px] md:px-7">
          <p>Mera News is restarting</p>
        </div>
      );
    case 'restart-failed':
      return (
        <Empty title="Mera News did not come back.">
          <Button className="mt-4" onClick={() => location.reload()}>
            Try again
          </Button>
        </Empty>
      );
    case 'no-link':
      return (
        <Empty title="Open Mera News">
          <p>{ASK}</p>
          <p className="mt-2">
            Running your own pod? Get a link with <code>mera-news-pod-web link</code>.
          </p>
        </Empty>
      );
    case 'link-refused':
      return (
        <Empty title="This link has expired">
          <p>A link works once and for 10 minutes. {ASK}</p>
        </Empty>
      );
    case 'ended':
      return (
        <Empty title="This page needs a new link">
          <p>This page was signed out, left unused for 30 days, or opened in too many other tabs. {ASK}</p>
        </Empty>
      );
    case 'offline':
      return (
        <Empty title="Mera News is not running">
          <p>Open Mera News, or start your pod, then try again.</p>
          <Button className="mt-4" onClick={() => location.reload()}>
            Try again
          </Button>
        </Empty>
      );
    case 'unavailable':
      return (
        <Empty title="The Mera News website could not start">
          <p>Restart your AI app or your pod. If it happens again, the pod&apos;s log says why.</p>
        </Empty>
      );
  }
}
