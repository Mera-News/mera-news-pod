'use client';

import { useEffect, useState } from 'react';
import { ApiError, useApi, usePost, useRestarting } from '@/components/session';
import { Button } from '@/components/ui/button';

interface UpdateInfo {
  supervised: boolean;
  version: string | null;
  latest: string | null;
  failed: string | null;
}

export function UpdateSection() {
  const get = useApi();
  const post = usePost();
  const restarting = useRestarting();
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  useEffect(() => void get<UpdateInfo>('/api/update/').then(setInfo, () => undefined), [get]);
  if (!info?.supervised) return null;

  const update = async () => {
    setBusy(true);
    setError(null);
    try {
      await post('/api/update/', {});
      restarting();
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError('Mera News could not answer.', 'Try again in a minute.'));
      setBusy(false);
    }
  };

  return (
    <section id="update" aria-labelledby="update-title" className="flex min-w-0 scroll-mt-24 flex-col gap-4">
      <h2 id="update-title" className="text-[17px] font-semibold tracking-[-0.01em]">
        Update
      </h2>
      <p className="text-muted-foreground">
        {info.version ? `Version ${info.version}.` : 'Version unknown.'}
        {info.latest && ' A new version is ready.'}
      </p>
      {info.latest && (
        <Button className="self-start" disabled={busy} onClick={() => void update()}>
          {busy ? 'Updating' : 'Update'}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-[13px]">
          <span className="font-medium">{error.message}</span> <span className="text-muted-foreground">{error.next}</span>
        </p>
      )}
    </section>
  );
}
