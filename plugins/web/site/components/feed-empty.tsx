'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useConnection } from '@/components/session';
import { Empty } from '@/components/top-bar';

const LINK = 'text-accent-foreground underline decoration-primary/60 underline-offset-[3px] hover:decoration-primary';

/** How often an empty Feed asks again while the tab is in front, so a profile saved in an AI app shows by itself. */
const AGAIN_MS = 5000;

/** The one line that points to an AI, shown over the lanes while no AI picks the news. */
export function AiLine() {
  const c = useConnection();
  if (c.kind === 'ready' && c.status.firstRun?.agent) return <p className="text-pretty text-muted-foreground">Ask your AI app for your news. What it picks for you shows here.</p>;
  return (
    <p className="text-pretty text-muted-foreground">
      Add an AI to pick news by what you care about.{' '}
      <Link href="/settings/#ai" className={LINK}>
        Add an AI
      </Link>
    </p>
  );
}

/** The Feed with no topics to find news for: no stories, only how to start. */
export function FeedEmpty() {
  const c = useConnection();
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === 'visible' && window.dispatchEvent(new Event('mera:profile-changed')), AGAIN_MS);
    return () => clearInterval(timer);
  }, []);
  if (c.kind !== 'ready') return null;
  const { ai, counts, firstRun } = c.status;
  const you = (
    <Link href="/you/" className={LINK}>
      You
    </Link>
  );
  if (firstRun?.agent) {
    return (
      <Empty title="Tell your AI app what you care about">
        <p>Start a new session in it and say “Set up my Mera News profile”. Your news shows here after that.</p>
      </Empty>
    );
  }
  if (!ai) {
    return (
      <Empty title="Add an AI to start your Feed">
        <p>
          It picks news by what you care about.{' '}
          <Link href="/settings/#ai" className={LINK}>
            Add an AI
          </Link>
        </p>
      </Empty>
    );
  }
  return (
    <Empty title={counts.facts ? 'Mera News is getting your topics ready' : 'Mera News has no profile for you yet'}>
      <p>{counts.facts ? <>See them on {you}.</> : <>Add a fact about yourself on {you}. Each fact gets its own news here.</>}</p>
    </Empty>
  );
}
