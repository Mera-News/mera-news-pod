'use client';

// This computer: starting with it, updating, and removing Mera News, on one screen.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useVisibleEvery } from '@/components/news-server/screen-data';
import { Command, Problem } from '@/components/settings/ai-form';
import { useRestarting } from '@/components/session';
import { Button } from '@/components/ui/button';
import { Row, RowGroup, SwitchRow } from '@/components/ui/row-group';
import { Sheet } from '@/components/ui/sheet';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useRead, useWrite, type Reads } from '@/lib/api';
import { t } from '@/lib/i18n';
import { megabytes } from '@/lib/news-cost';
import { Radios, Screen, useAct } from './parts';

const GUIDE = 'https://github.com/Mera-News/mera-news-pod/blob/main/docs/self-hosting.md#keep-it-running';
const K = 'web.settings.startup';

const link = 'font-semibold text-ink underline underline-offset-2';

/**
 * What the Update row says. `asked`: its button was used on this page. `gone`: the pod stopped answering
 * during an update, which is the switch to the new version.
 */
export function updateRow(info: Reads['/api/update/'], unanswered: Error | null, asked: boolean) {
  const run = info.updating;
  const busy = !!run || (asked && !!info.latest && !info.error);
  const caption = !busy
    ? t('web.settings.update.ready')
    : run?.bytes && run.doneBytes
      ? t('web.settings.update.downloadingSize', { done: megabytes(run.doneBytes), total: megabytes(run.bytes) })
      : t('web.settings.update.downloading');
  return { busy, caption, error: busy ? null : (info.error ?? null), gone: busy && !!unanswered };
}

/** `onDone`: Mera News is gone, and so is the pod behind this page. */
export function ComputerScreen({ onDone }: { onDone: () => void }): ReactNode {
  const read = useRead<Reads['/api/keep-running/']>('/api/keep-running/');
  const update = useRead<Reads['/api/update/']>('/api/update/');
  const write = useWrite();
  const act = useAct();
  const updating = useAct();
  const restarting = useRestarting();
  const [wanted, setWanted] = useState<boolean | null>(null);
  const [removing, setRemoving] = useState(false);
  const state = read.data;
  const info = update.data;
  const [asked, setAsked] = useState(false);
  const row = info ? updateRow(info, update.error, asked) : null;
  // The download is followed here, and the page waits for the new version only once this one stops answering.
  useVisibleEvery(row?.busy ? 1000 : null, update.reload);
  useEffect(() => {
    if (row?.gone) restarting();
  }, [row?.gone, restarting]);
  const set = async (on: boolean) => {
    setWanted(on);
    await act.run(async () => {
      await write('/api/keep-running/', { on });
      await read.reload();
    });
    setWanted(null);
  };
  const install = () =>
    void updating.run(async () => {
      await write('/api/update/', {});
      await update.reload();
      setAsked(true);
    });
  const line = (text: ReactNode) => <p className="text-body text-pretty">{text}</p>;

  // Whether the switch can be offered; else what stands in its way is said.
  let offered = false;
  let why: ReactNode = null;
  if (!state) why = read.error ? <Problem error={read.error} /> : <RowSkeleton count={1} />;
  else if (state.app) {
    offered = state.available === 'yes';
    if (!offered) why = line(t(state.available === 'no_systemd' ? `${K}.noSystemd` : `${K}.otherName`));
  } else if (state.available === 'not_mac') why = line(t(`${K}.notMac`));
  else if (state.available === 'other_agent') why = line(t(`${K}.otherAgent`));
  else if (state.available === 'not_bundled')
    why = line(
      <>
        {t(`${K}.ownPod`)}{' '}
        <a href={GUIDE} target="_blank" rel="noopener noreferrer" className={link}>
          {t(`${K}.guide`)}
        </a>
      </>,
    );
  else if (!state.on && !state.node)
    why = (
      <>
        {line(state.oldNode ? t(`${K}.oldNode`, { min: state.minNode, old: state.oldNode }) : t(`${K}.needsNode`, { min: state.minNode }))}
        {state.install ? (
          <>
            {line(t(`${K}.brew`))}
            <Command text={state.install} />
          </>
        ) : (
          <a href={state.download} target="_blank" rel="noopener noreferrer" className={`self-start text-body ${link}`}>
            {t(`${K}.installer`)}
          </a>
        )}
        <Button variant="outline" size="sm" className="self-start" onClick={() => void read.reload()}>
          {t(`${K}.again`)}
        </Button>
      </>
    );
  else offered = true;

  return (
    <Screen title={t('web.settings.groups.computer')}>
      {why}
      {(offered || info?.supervised) && (
        <RowGroup>
          {offered && state && <SwitchRow title={t(state.app ? `${K}.title` : `${K}.keep`)} on={wanted ?? state.on} disabled={act.busy} onChange={(on) => void set(on)} />}
          {info?.supervised && (
            <>
              <Row
                title={info.version ? t('web.settings.update.app', { version: info.version }) : t('web.start.ai.news')}
                caption={info.latest ? row!.caption : undefined}
                value={info.latest ? undefined : !info.version ? t('web.settings.update.unknown') : info.failed ? undefined : t('web.settings.update.current')}
                end={
                  info.latest ? (
                    <Button size="sm" busy={updating.busy || row!.busy} onClick={install}>
                      {t(row!.error ? 'common.retry' : 'web.settings.update.action')}
                    </Button>
                  ) : undefined
                }
              />
              <Row danger title={t('web.settings.remove.title')} onClick={() => setRemoving(true)} />
            </>
          )}
        </RowGroup>
      )}
      {offered && state && !state.app && (
        <>
          {state.on && state.broken && line(t(`${K}.broken`))}
          {state.on && state.broken && state.node && (
            <Button size="sm" className="self-start" busy={act.busy} onClick={() => void set(true)}>
              {t(`${K}.startWith`, { version: state.node.version })}
            </Button>
          )}
          {state.on && state.log && (
            <p className="text-small break-all text-ink-2">
              {t(`${K}.log`)} {state.log}
            </p>
          )}
          {!state.on && state.copiesKey && line(t(`${K}.copiesKey`))}
        </>
      )}
      <Problem error={act.error ?? updating.error ?? (row?.busy ? null : update.error) ?? (row?.error ? { message: row.error, next: '' } : info?.failed ? { message: info.failed, next: '' } : null)} />
      {removing && <RemoveSheet onClose={() => setRemoving(false)} onDone={onDone} />}
    </Screen>
  );
}

/** The step's button comes in under the pointer: a double click must not delete a profile. */
const SURE_AFTER_MS = 600;

/** Two steps before anything is deleted. Mounted when asked for, so it starts from keeping the data. */
function RemoveSheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const write = useWrite();
  const act = useAct();
  const [data, setData] = useState<'keep' | 'delete'>('keep');
  const [sure, setSure] = useState(false);
  const sureAt = useRef(0);
  const R = 'web.settings.remove';
  const remove = () => {
    if (data === 'delete' && Date.now() - sureAt.current < SURE_AFTER_MS) return;
    void act.run(async () => {
      await write('/api/remove/', { deleteData: data === 'delete' });
      onClose();
      onDone();
    });
  };
  return (
    <Sheet
      open
      size="small"
      title={t(`${R}.title`)}
      onClose={() => !act.busy && onClose()}
      footer={
        <>
          <Button variant="outline" disabled={act.busy} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          {data === 'keep' ? (
            <Button busy={act.busy} onClick={remove}>
              {t(`${R}.action`)}
            </Button>
          ) : sure ? (
            <Button key="sure" variant="danger" busy={act.busy} onClick={remove}>
              {t(`${R}.deleteAction`)}
            </Button>
          ) : (
            <Button key="step" variant="danger" onClick={() => {
              sureAt.current = Date.now();
              setSure(true);
            }}>
              {t(`${R}.deleteStep`)}
            </Button>
          )}
        </>
      }
    >
      <Radios
        list
        disabled={act.busy}
        label={t(`${R}.title`)}
        value={data}
        options={[
          { value: 'keep', label: t(`${R}.keep`) },
          { value: 'delete', label: t(`${R}.delete`) },
        ]}
        onChange={(v: 'keep' | 'delete') => {
          setData(v);
          setSure(false);
        }}
      />
      {data === 'keep' && <p className="px-3 pt-2 text-small text-ink-2">{t(`${R}.keepHint`)}</p>}
      <Problem error={act.error} />
    </Sheet>
  );
}
