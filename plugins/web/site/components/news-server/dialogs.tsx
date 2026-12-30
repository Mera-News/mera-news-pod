'use client';

import { useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { useWrite, type NewsServerView } from '@/lib/api';
import { t } from '@/lib/i18n';
import { toast } from '@/lib/toast';
import { size } from './screen-words';

const D = 'web.newsServer.screen';

/** "Use {name} from now on? Mera News restarts." */
export interface ChangeServerDialogProps {
  name: string;
  onClose: () => void;
  onConfirm: () => void;
}
export function ChangeServerDialog({ name, onClose, onConfirm }: ChangeServerDialogProps): ReactNode {
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <Sheet
      open
      size="small"
      title={t(`${D}.changeDialog.title`, { name })}
      onClose={onClose}
      initialFocus={cancel}
      footer={
        <>
          <Button ref={cancel} variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={onConfirm}>{t(`${D}.changeDialog.confirm`)}</Button>
        </>
      }
    >
      <p className="text-body text-ink-2">{t(`${D}.changeDialog.body`)}</p>
    </Sheet>
  );
}

/** "Remove the news server from this computer?", and the removing. */
export interface RemoveServerDialogProps {
  server: NewsServerView;
  onClose: () => void;
  onRemoved: () => void;
}
export function RemoveServerDialog({ server, onClose, onRemoved }: RemoveServerDialogProps): ReactNode {
  const post = useWrite();
  const cancel = useRef<HTMLButtonElement>(null);
  const [deleteData, setDeleteData] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await post('/api/news-server/remove/', { deleteData });
      const left = !deleteData && server.dataBytes > 0;
      toast({
        tone: 'success',
        title: left ? t(`${D}.removeDialog.kept`, { size: size(server.dataBytes) }) : t(`${D}.removeDialog.${deleteData ? 'all' : 'plain'}`),
      });
      onRemoved();
    } catch (e) {
      // The launcher's refusal says why: in use, downloading or updating.
      setError(e instanceof Error ? e.message : t('common.tryAgain'));
      setBusy(false);
    }
  };
  return (
    <Sheet
      open
      size="small"
      title={t(`${D}.removeDialog.title`)}
      onClose={onClose}
      initialFocus={cancel}
      footer={
        <>
          <Button ref={cancel} variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" busy={busy} onClick={() => void remove()}>
            {t(`${D}.removeDialog.confirm`)}
          </Button>
        </>
      }
    >
      <p className="text-body text-ink-2">{t(`${D}.removeDialog.body`, { size: size(server.diskBytes ?? 0) })}</p>
      {server.dataBytes > 0 && (
        <label className="mt-4 flex cursor-pointer items-center gap-3 text-body">
          <input type="checkbox" checked={deleteData} onChange={(e) => setDeleteData(e.target.checked)} className="size-5 shrink-0 accent-ink" />
          {t(`${D}.removeDialog.data`, { size: size(server.dataBytes) })}
        </label>
      )}
      {error && (
        <p role="alert" className="mt-3 text-small text-negative">
          {error}
        </p>
      )}
    </Sheet>
  );
}
