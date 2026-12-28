'use client';

import { ExternalLink } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { Headline } from '@/components/headline';
import { ApiError, useApi } from '@/components/session';
import { Meta } from '@/components/story-card';
import { PublisherLine, TopBar } from '@/components/top-bar';
import { Button, buttonVariants } from '@/components/ui/button';
import { languageName, type Story } from '@/lib/news';
import { cn } from '@/lib/utils';

interface Profile {
  newsPublisherId: string;
  name: string;
  displayName: string;
  countryCode: string;
  languages: string[];
  homepageUrl: string | null;
  subscriptionUri: string | null;
}

interface Page {
  articles: Story[];
  endCursor: string | null;
  hasNextPage: boolean;
}

const asError = (e: unknown) => (e instanceof ApiError ? e : new ApiError('Mera News could not answer.', 'Try again in a minute.'));

export default function PublicationPage() {
  return (
    <Suspense fallback={null}>
      <Publication />
    </Suspense>
  );
}

function Publication() {
  const params = useSearchParams();
  const get = useApi();
  const name = (params.get('name') ?? '').trim().slice(0, 200);
  const c = params.get('c') ?? '';
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    setProfile(null);
    setError(null);
    if (!name) return setError(new ApiError('This publication is not in the news Mera News reads.', 'Go back to your news.'));
    get<{ profile: Profile }>(`/api/publication/?name=${encodeURIComponent(name)}${/^[A-Z]{2,3}$/.test(c) ? `&c=${c}` : ''}`).then(
      (r) => setProfile(r.profile),
      (e) => setError(asError(e)),
    );
  }, [get, name, c]);

  if (error) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3 px-7 py-10 max-md:px-5">
        <p>
          <span className="font-medium">{error.message}</span> <span className="text-muted-foreground">{error.next}</span>
        </p>
        <Button variant="outline" size="sm" onClick={() => history.back()}>
          Go back
        </Button>
      </div>
    );
  }
  if (!profile) return <div aria-busy aria-hidden className="m-7 h-6 w-1/3 animate-pulse rounded bg-muted" />;

  const title = profile.displayName || profile.name || name;
  const where = [profile.countryCode, ...profile.languages.map(languageName)].filter(Boolean).join(' · ');
  return (
    <>
      <TopBar>
        <h1 className="text-[17px] font-semibold tracking-[-0.01em]">{title}</h1>
      </TopBar>
      <div className="flex flex-wrap items-center gap-3 px-7 pt-5 max-md:px-5">
        {where && <p className="text-muted-foreground">{where}</p>}
        <div className="flex flex-wrap gap-2.5">
          {profile.homepageUrl && (
            <a href={profile.homepageUrl} target="_blank" rel="noopener noreferrer" className={cn(buttonVariants({ variant: 'outline' }))}>
              <ExternalLink aria-hidden />
              Visit site
            </a>
          )}
          {profile.subscriptionUri && (
            <a href={profile.subscriptionUri} target="_blank" rel="noopener noreferrer" className={cn(buttonVariants({ variant: 'outline' }))}>
              Subscribe
            </a>
          )}
        </div>
      </div>
      <Articles id={profile.newsPublisherId} />
      <PublisherLine className="max-md:px-5" />
    </>
  );
}

/** The newest headlines of one publication, a page at a time. */
function Articles({ id }: { id: string }) {
  const get = useApi();
  const [list, setList] = useState<Story[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'idle' | 'error'>('loading');
  const [error, setError] = useState<ApiError | null>(null);

  const load = useCallback(
    async (after: string | null) => {
      setState('loading');
      try {
        const page = await get<Page>(`/api/publication/articles/?id=${encodeURIComponent(id)}${after ? `&after=${encodeURIComponent(after)}` : ''}`);
        setList((l) => {
          const seen = new Set(l.map((s) => s.id));
          return [...l, ...page.articles.filter((s) => !seen.has(s.id))];
        });
        setNext(page.hasNextPage ? page.endCursor : null);
        setState('idle');
      } catch (e) {
        setError(asError(e));
        setState('error');
      }
    },
    [get, id],
  );
  useEffect(() => void load(null), [load]);

  return (
    <section aria-label="Newest headlines" className="flex flex-col gap-3 px-7 py-5 max-md:px-4">
      <ul className="flex flex-col">
        {list.map((s) => (
          <li key={s.id} className="flex flex-col gap-1 border-b py-3.5 last:border-b-0">
            <Meta report={s} />
            <Headline report={s} size="row" />
          </li>
        ))}
      </ul>
      {state === 'loading' && <div aria-busy aria-hidden className="h-6 w-1/3 animate-pulse rounded bg-muted" />}
      {state === 'idle' && list.length === 0 && <p className="text-muted-foreground">Mera News has no recent headlines from this publication.</p>}
      {state === 'error' && error && (
        <p role="alert">
          <span className="font-medium">{error.message}</span> <span className="text-muted-foreground">{error.next}</span>
        </p>
      )}
      {state !== 'loading' && (next || state === 'error') && (
        <div>
          <Button variant="outline" size="sm" onClick={() => void load(next)}>
            {state === 'error' ? 'Try again' : 'Load more'}
          </Button>
        </div>
      )}
    </section>
  );
}
