'use client';

// Notifications: one switch per way to be told. The pod never gives an address back, only its host.
import { useState, type FormEvent, type ReactNode } from 'react';
import { Problem } from '@/components/settings/ai-form';
import { useRestarting } from '@/components/session';
import { Button } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { RowGroup, SwitchRow } from '@/components/ui/row-group';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useRead, useWrite, type NotifyView, type RestartReply } from '@/lib/api';
import { t } from '@/lib/i18n';
import { Screen, useAct } from './parts';

type Target = keyof NotifyView;

function Way({ target, view, onSaved }: { target: Target; view: NotifyView[Target]; onSaved: (restart: RestartReply['restart']) => Promise<void> }) {
  const write = useWrite();
  const act = useAct();
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState('');
  const [wanted, setWanted] = useState<boolean | null>(null);
  const title = t(`web.settings.notify.${target}`);

  const save = async (change: { on: boolean; url?: string }) => {
    setWanted(change.on);
    const ok = await act.run(async () => {
      const r = await write<RestartReply>('/api/notify/', { [target]: change });
      await onSaved(r.restart);
    });
    setWanted(null);
    if (ok) close();
  };
  // The address is a secret: nothing of it stays behind.
  const close = () => {
    setEditing(false);
    setUrl('');
  };
  const turn = (on: boolean) => {
    if (on && !view.saved) return setEditing(true);
    if (!on && !view.on) return close();
    void save({ on });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save({ on: true, url });
  };

  return (
    <RowGroup>
      <SwitchRow
        title={title}
        caption={view.saved && view.host ? t('web.settings.notify.savedAt', { host: view.host }) : undefined}
        on={wanted ?? (view.on || editing)}
        disabled={act.busy}
        onChange={turn}
      />
      {editing ? (
        <form onSubmit={submit} className="flex flex-col gap-2 p-3">
          <Input
            type="url"
            required
            pattern="https://.*"
            maxLength={500}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            aria-label={t(`web.settings.notify.${target}Address`)}
            placeholder={t(`web.settings.notify.${target}Address`)}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <div className="flex gap-2">
            <Button type="submit" size="sm" busy={act.busy}>
              {t('common.save')}
            </Button>
            <Button type="button" variant="text" size="sm" onClick={close}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      ) : (
        view.saved && (
          <div className="px-3 pb-2">
            <Button variant="text" size="sm" onClick={() => setEditing(true)}>
              {t('web.settings.notify.change')}
            </Button>
          </div>
        )
      )}
      {act.error && (
        <div className="px-3 pb-2">
          <Problem error={act.error} />
        </div>
      )}
    </RowGroup>
  );
}

export function NotificationsScreen(): ReactNode {
  const read = useRead<NotifyView>('/api/notify/');
  const restarting = useRestarting();
  const [manual, setManual] = useState(false);
  const saved = async (restart: RestartReply['restart']) => {
    if (restart === 'now') return restarting();
    setManual(true);
    await read.reload();
  };
  return (
    <Screen title={t('preferences.notifications')}>
      {read.data ? (
        <>
          <Way target="ntfy" view={read.data.ntfy} onSaved={saved} />
          <Way target="webhook" view={read.data.webhook} onSaved={saved} />
          {manual && (
            <p role="status" className="text-small text-ink-2">
              {t('web.settings.notify.manual')}
            </p>
          )}
        </>
      ) : read.error ? (
        <Empty
          scene="failed"
          title={read.error.message}
          body={read.error.next}
          action={
            <Button variant="outline" size="sm" onClick={() => void read.reload()}>
              {t('common.retry')}
            </Button>
          }
        />
      ) : (
        <RowSkeleton count={2} />
      )}
    </Screen>
  );
}
