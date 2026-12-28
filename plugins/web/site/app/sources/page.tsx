'use client';

import Link from 'next/link';
import { useCallback, useState } from 'react';
import { PhoneHeader } from '@/components/phone/ui';
import { ApiError, useConnection, usePost } from '@/components/session';
import { SourceProgress, type SourcesReply } from '@/components/source-progress';
import { TopBar } from '@/components/top-bar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { usePhone } from '@/lib/use-phone';
import { feedState } from './state';

const asError = (e: unknown) => (e instanceof ApiError ? e : new ApiError('Mera News could not answer.', 'Try again in a minute.'));

const host = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

export default function SourcesPage() {
  const c = useConnection();
  const phone = usePhone();
  const post = usePost();
  const [data, setData] = useState<SourcesReply | null>(null);
  const [nonce, setNonce] = useState(0);
  const [address, setAddress] = useState('');
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const run = useCallback(async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setNonce((n) => n + 1);
    } catch (e) {
      setError(asError(e));
    } finally {
      setBusy(false);
    }
  }, []);

  if (c.kind !== 'ready') return null;
  const own = /^127\.0\.0\.1:\d{1,5}$/.test(c.status.dataServer.host);
  const title = <h1 className={phone ? 'text-[22px] font-bold' : 'text-[17px] font-semibold tracking-[-0.01em]'}>Sources</h1>;
  const head = phone ? <PhoneHeader>{title}</PhoneHeader> : <TopBar>{title}</TopBar>;

  if (!own) {
    return (
      <>
        {head}
        <p className="px-7 pt-6 max-md:px-5">
          Your news comes from Mera News.{' '}
          <Link href="/settings/" className="text-accent-foreground underline decoration-primary/60 underline-offset-[3px] hover:decoration-primary">
            Settings
          </Link>
        </p>
      </>
    );
  }

  return (
    <>
      {head}
      <div className="flex max-w-[720px] flex-col gap-5 px-7 pt-6 pb-12 max-md:px-5">
        <SourceProgress nonce={nonce} onData={setData} />
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (address.trim()) void run(async () => (await post('/api/sources/add/', { address: address.trim() }), setAddress('')));
          }}
        >
          <label htmlFor="add-source" className="sr-only">
            Add a site or feed address
          </label>
          <Input id="add-source" placeholder="Add a site or feed address" inputMode="url" autoCapitalize="off" spellCheck={false} maxLength={500} value={address} disabled={busy} onChange={(e) => setAddress(e.target.value)} />
          <Button type="submit" disabled={busy || !address.trim()}>
            Add
          </Button>
        </form>
        <div>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(() => post('/api/sources/fetch/', {}))}>
            Fetch now
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-[13px]">
            <span className="font-medium">{error.message}</span> <span className="text-muted-foreground">{error.next}</span>
          </p>
        )}
        <ul className="flex flex-col divide-y">
          {data?.feeds.map((f) => (
            <li key={f.url} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{f.name}</p>
                <p className="truncate text-[13px] text-muted-foreground">
                  {host(f.url)} · {feedState(f)} · {f.articles.toLocaleString('en')} {f.articles === 1 ? 'article' : 'articles'}
                </p>
              </div>
              {confirming === f.url ? (
                <div className="flex items-center gap-2">
                  <span className="text-[13px]">Remove {f.name}?</span>
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await post('/api/sources/remove/', { url: f.url });
                        setConfirming(null);
                      })
                    }
                  >
                    Remove
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirming(null)}>
                    Keep
                  </Button>
                </div>
              ) : (
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirming(f.url)}>
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
        {data && data.feeds.length === 0 && <p className="text-muted-foreground">No sources yet. Add a site or feed address above.</p>}
      </div>
    </>
  );
}
