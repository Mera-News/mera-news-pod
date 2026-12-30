'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Headline } from '@/components/headline';
import { PublisherLink } from '@/components/publisher-link';
import { ApiError, useApi, useConnection } from '@/components/session';
import { FIRST_READ, useFirstRead } from '@/components/source-progress';
import { Meta } from '@/components/story-card';
import { detailLink } from '@/lib/detail';
import { storyHref, updated, type FollowedStory } from '@/lib/followed';
import { type Country, type Story } from '@/lib/news';

const WORLD = 'GLOBAL';
const LINK = 'text-accent-foreground underline decoration-primary/60 underline-offset-[3px] hover:decoration-primary';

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

const Lane = ({ title, children, end }: { title: string; children: ReactNode; end?: ReactNode }) => (
  <section aria-label={title} className="flex min-w-0 flex-col gap-2.5">
    <div className="flex items-center justify-between gap-2">
      <h2 className="font-semibold tracking-[-0.01em]">{title}</h2>
      {end}
    </div>
    {children}
  </section>
);

const Note = ({ children }: { children: ReactNode }) => <p className="text-[13px] text-muted-foreground">{children}</p>;

/** What to read with no AI and no topics: the world's top stories, the stories followed, and the publications behind them. */
export function Browse() {
  const get = useApi();
  const [countries, setCountries] = useState<{ yours: Country[]; all: Country[] } | null>(null);
  const [scope, setScope] = useState<string | null>(null);
  const [stories, setStories] = useState<Story[] | null>(null);
  const [failed, setFailed] = useState<ApiError | null>(null);
  const [followed, setFollowed] = useState<FollowedStory[] | null>(null);

  useEffect(() => {
    get<{ yours: Country[]; all: Country[] }>('/api/countries/').then(
      (r) => {
        setCountries(r);
        setScope(r.yours[0]?.code ?? WORLD);
      },
      () => {
        setCountries({ yours: [], all: [] });
        setScope(WORLD);
      },
    );
    get<{ stories: FollowedStory[] }>('/api/followed/').then((r) => setFollowed(r.stories), () => setFollowed([]));
  }, [get]);

  useEffect(() => {
    if (!scope) return;
    setStories(null);
    setFailed(null);
    get<{ stories: Story[] }>(`/api/top/?c=${scope}`).then(
      (r) => setStories(r.stories),
      (e) => setFailed(e instanceof ApiError ? e : new ApiError('Mera News could not answer.', 'Try again in a minute.')),
    );
  }, [get, scope]);

  const first = useFirstRead(stories?.length ?? null, scope, async () => {
    const r = await get<{ stories: Story[] }>(`/api/top/?c=${scope}`);
    return r.stories.length ? () => setStories(r.stories) : null;
  });

  const publishers = useMemo(() => [...new Set((stories ?? []).map((s) => s.publisher).filter(Boolean))], [stories]);
  const newest = useMemo(() => [...(followed ?? [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [followed]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-7 py-5 max-md:px-4">
      <AiLine />
      <div className="grid grid-cols-1 items-start gap-[18px] min-[1100px]:grid-cols-3">
        <Lane
          title="World"
          end={
            <label>
              <span className="sr-only">Country</span>
              <select
                value={scope ?? ''}
                disabled={!countries?.all.length}
                onChange={(e) => setScope(e.target.value)}
                className="h-8 max-w-[160px] cursor-pointer rounded-full border bg-transparent px-3 text-[13px] text-muted-foreground outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring disabled:opacity-50"
              >
                <option value={WORLD}>World</option>
                {countries?.all.map((x) => (
                  <option key={x.code} value={x.code}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          }
        >
          {failed ? (
            <Note>{failed.message} {failed.next}</Note>
          ) : stories === null || (stories.length === 0 && !first) ? (
            <div aria-busy aria-hidden className="h-16 animate-pulse rounded-[12px] bg-muted" />
          ) : stories.length === 0 ? (
            <p role="status" className="text-[13px] text-muted-foreground">{first?.reading ? FIRST_READ : 'No top stories to show right now.'}</p>
          ) : (
            stories.map((s) => (
              <article key={s.id} className="flex flex-col gap-1.5 rounded-[12px] border bg-card p-3.5">
                <Meta report={s} />
                <Headline report={s} size="row" opens={detailLink(s)} />
              </article>
            ))
          )}
        </Lane>
        <Lane title="Following">
          {followed === null ? (
            <div aria-busy aria-hidden className="h-16 animate-pulse rounded-[12px] bg-muted" />
          ) : newest.length === 0 ? (
            <Note>Stories you follow show here.</Note>
          ) : (
            newest.map((s) => (
              <article key={s.id} className="flex flex-col gap-1 rounded-[12px] border bg-card p-3.5">
                <Link href={storyHref(s.id)} className="font-medium text-pretty hover:underline">
                  {s.title}
                </Link>
                <Note>{updated(s.updatedAt)}</Note>
              </article>
            ))
          )}
        </Lane>
        <Lane title="Publications">
          {publishers.length === 0 ? (
            <Note>Publications show here once the World lane has stories.</Note>
          ) : (
            <ul className="flex flex-col gap-2">
              {publishers.map((p) => (
                <li key={p} className="rounded-[12px] border bg-card px-3.5 py-2.5">
                  <PublisherLink name={p} className="font-medium" />
                </li>
              ))}
            </ul>
          )}
        </Lane>
      </div>
    </div>
  );
}
