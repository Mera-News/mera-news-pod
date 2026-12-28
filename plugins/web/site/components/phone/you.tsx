'use client';

import { ChevronDown, ChevronRight, Settings } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Panel, PhoneHeader } from '@/components/phone/ui';
import { AddFactNote, FactBoard, reviewDue, statusLine, type Fact } from '@/components/profile';
import type { ApiError, Status } from '@/components/session';
import { Button } from '@/components/ui/button';
import { plural } from '@/lib/news';
import { cn } from '@/lib/utils';

function FactRow({ fact, hasAi, onChanged }: { fact: Fact; hasAi: boolean; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const toReview = reviewDue(fact);
  return (
    <li className="border-t first:border-t-0">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left">
        <span className="flex-1 text-[16px] leading-snug text-pretty">{fact.statement}</span>
        <span className={cn('max-w-[40%] text-right text-[14px] text-muted-foreground tabular-nums', toReview && 'text-accent-foreground')}>{toReview || fact.topics.length === 0 || (fact.topicsStatus === 'pending' && hasAi) ? statusLine(fact, hasAi, 0) : plural(fact.topics.length, 'topic')}</span>
        <ChevronDown aria-hidden className="size-5 shrink-0 text-muted-foreground transition-transform in-aria-expanded:rotate-180" />
      </button>
      {open && (
        <div className="px-4 pb-4">
          <FactBoard bare fact={fact} hasAi={hasAi} onChanged={onChanged} />
        </div>
      )}
    </li>
  );
}

/** You on a phone, as in the app: the profile (facts and their topics, and how to add one), and a row to Settings. */
export function PhoneYou({ status, profile, error, reload }: { status: Status; profile: { facts: Fact[] } | null; error: ApiError | null; reload: () => void }) {
  const hasAi = !!status.ai;
  return (
    <>
      <PhoneHeader>
        <h1 className="text-[22px] font-bold">You</h1>
      </PhoneHeader>
        <div className="flex flex-col gap-3 px-4 pt-3 pb-6">
          <p className="px-1 text-[14px] text-pretty text-muted-foreground">
            What Mera News knows about you. It stays on this computer, and Mera Labs keeps no copy.
          </p>
          {error && (
            <Panel role="alert" className="flex flex-col items-start gap-3 p-4">
              <p>
                <span className="font-semibold">{error.message}</span> <span className="text-muted-foreground">{error.next}</span>
              </p>
              <Button variant="outline" onClick={reload}>
                Try again
              </Button>
            </Panel>
          )}
          <Panel as="section" aria-labelledby="facts-title" className="overflow-hidden">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <h2 id="facts-title" className="text-[17px] font-bold">
                Facts
              </h2>
              <span className="text-muted-foreground tabular-nums">{(profile?.facts.length ?? status.counts.facts).toLocaleString('en')}</span>
            </div>
            {profile === null && !error ? (
              <div aria-busy className="flex flex-col gap-2 p-4">
                {[0, 1, 2].map((i) => (
                  <div key={i} aria-hidden className="h-6 animate-pulse rounded bg-muted" />
                ))}
              </div>
            ) : profile && profile.facts.length === 0 ? (
              <p className="p-4 text-pretty text-muted-foreground">No facts yet. Where you live, your work and the news you follow are good places to start.</p>
            ) : (
              <ul>{profile?.facts.map((f) => <FactRow key={f.id} fact={f} hasAi={hasAi} onChanged={reload} />)}</ul>
            )}
          </Panel>
          <Panel className="p-4">
            <AddFactNote className="text-[15px]" />
          </Panel>
          <Link href="/settings/" className="flex min-h-14 items-center gap-3 rounded-[16px] border bg-card px-4 py-3 text-[16px]">
            <Settings aria-hidden className="size-5 text-muted-foreground" />
            <span className="flex-1">Settings</span>
            <ChevronRight aria-hidden className="size-5 text-muted-foreground" />
          </Link>
        </div>
    </>
  );
}
