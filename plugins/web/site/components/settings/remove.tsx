'use client';

import { useEffect, useRef, useState } from 'react';
import { ApiError, useApi, usePost } from '@/components/session';
import { Button } from '@/components/ui/button';

// A modal <dialog>, as article-detail uses: the page under it is inert and Escape closes it.
export function RemoveSection() {
  const get = useApi();
  const post = usePost();
  const ref = useRef<HTMLDialogElement>(null);
  const [supervised, setSupervised] = useState(false);
  const [deleteData, setDeleteData] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  useEffect(() => void get<{ supervised: boolean }>('/api/update/').then((u) => setSupervised(u.supervised), () => undefined), [get]);
  if (!supervised) return null;

  const open = () => {
    setDeleteData(false);
    setConfirm(false);
    setError(null);
    ref.current?.showModal();
  };
  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await post('/api/remove/', { deleteData });
      ref.current?.close();
      setDone(true);
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError('Mera News could not answer.', 'Try again in a minute.'));
      setBusy(false);
    }
  };

  return (
    <section id="remove" aria-labelledby="remove-title" className="flex min-w-0 scroll-mt-24 flex-col gap-4">
      <h2 id="remove-title" className="text-[17px] font-semibold tracking-[-0.01em]">
        Remove Mera News
      </h2>
      {done ? (
        <p role="status">Mera News was removed. You can close this tab.</p>
      ) : (
        <Button variant="outline" className="self-start" onClick={open}>
          Remove Mera News
        </Button>
      )}
      <dialog ref={ref} aria-labelledby="remove-dialog-title" className="m-auto w-[min(92vw,440px)] rounded-[16px] border bg-background p-6 text-foreground backdrop:bg-black/40">
        <h3 id="remove-dialog-title" className="text-[17px] font-semibold">
          Remove Mera News
        </h3>
        <fieldset className="mt-4 flex flex-col gap-3" disabled={busy}>
          <legend className="sr-only">What happens to your data</legend>
          <label className="flex items-start gap-2">
            <input type="radio" name="data" checked={!deleteData} onChange={() => { setDeleteData(false); setConfirm(false); }} className="mt-1" />
            <span>
              Keep my data
              <span className="block text-[13px] text-muted-foreground">Your profile and news stay on this computer, so you can install Mera News again.</span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input type="radio" name="data" checked={deleteData} onChange={() => setDeleteData(true)} className="mt-1" />
            <span>Delete my data too</span>
          </label>
        </fieldset>
        {error && (
          <p role="alert" className="mt-3 text-[13px]">
            <span className="font-medium">{error.message}</span> <span className="text-muted-foreground">{error.next}</span>
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={() => ref.current?.close()}>
            Cancel
          </Button>
          {deleteData && confirm ? (
            <Button className="bg-red-600 text-white hover:bg-red-600/85" disabled={busy} onClick={() => void remove()}>
              Delete and remove
            </Button>
          ) : deleteData ? (
            <Button className="bg-red-600 text-white hover:bg-red-600/85" onClick={() => setConfirm(true)}>
              Delete my data and remove
            </Button>
          ) : (
            <Button disabled={busy} onClick={() => void remove()}>
              Remove
            </Button>
          )}
        </div>
      </dialog>
    </section>
  );
}
