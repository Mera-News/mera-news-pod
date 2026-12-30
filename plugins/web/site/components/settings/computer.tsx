'use client';

// This computer: starting with it, updating, and removing Mera News.
import { useRef, useState, type ReactNode } from 'react';
import { Command, Problem } from '@/components/settings/ai-form';
import { useRestarting } from '@/components/session';
import { Button } from '@/components/ui/button';
import { RowGroup, SwitchRow } from '@/components/ui/row-group';
import { Sheet } from '@/components/ui/sheet';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useRead, useWrite, type Reads } from '@/lib/api';
import { t } from '@/lib/i18n';
import { Radios, Screen, useAct } from './parts';

const GUIDE = 'https://github.com/Mera-News/mera-news-pod/blob/main/docs/self-hosting.md#keep-it-running';
const K = 'web.settings.startup';

const link = 'font-semibold text-ink underline underline-offset-2';

export function StartupScreen(): ReactNode {
  const read = useRead<Reads['/api/keep-running/']>('/api/keep-running/');
  const write = useWrite();
  const act = useAct();
  const [wanted, setWanted] = useState<boolean | null>(null);
  const state = read.data;
  const title = t(state && !state.app ? `${K}.keep` : `${K}.title`);
  const set = async (on: boolean) => {
    setWanted(on);
    await act.run(async () => {
      await write('/api/keep-running/', { on });
      await read.reload();
    });
    setWanted(null);
  };
  const line = (text: ReactNode) => <p className="text-body text-pretty">{text}</p>;
  const toggle = state && (
    <RowGroup>
      <SwitchRow title={title} on={wanted ?? state.on} disabled={act.busy} onChange={(on) => void set(on)} />
    </RowGroup>
  );

  let body: ReactNode;
  if (!state) body = read.error ? <Problem error={read.error} /> : <RowSkeleton count={1} />;
  else if (state.app) body = state.available === 'yes' ? toggle : line(t(state.available === 'no_systemd' ? `${K}.noSystemd` : `${K}.otherName`));
  else if (state.available === 'not_mac') body = line(t(`${K}.notMac`));
  else if (state.available === 'other_agent') body = line(t(`${K}.otherAgent`));
  else if (state.available === 'not_bundled')
    body = line(
      <>
        {t(`${K}.ownPod`)}{' '}
        <a href={GUIDE} target="_blank" rel="noopener noreferrer" className={link}>
          {t(`${K}.guide`)}
        </a>
      </>,
    );
  else if (!state.on && !state.node)
    body = (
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
  else
    body = (
      <>
        {toggle}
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
    );

  return (
    <Screen title={title}>
      {body}
      <Problem error={act.error} />
    </Screen>
  );
}

export function UpdateScreen(): ReactNode {
  const read = useRead<Reads['/api/update/']>('/api/update/');
  const write = useWrite();
  const act = useAct();
  const restarting = useRestarting();
  const info = read.data;
  const update = () =>
    void act.run(async () => {
      await write('/api/update/', {});
      restarting();
    });
  return (
    <Screen title={t('web.settings.update.title')}>
      {!info ? (
        read.error ? <Problem error={read.error} /> : <RowSkeleton count={1} />
      ) : (
        <>
          <p className="text-body">{info.version ? t('web.settings.update.version', { version: info.version }) : t('web.settings.update.unknown')}</p>
          {info.latest && <p className="text-body font-semibold">{t('web.settings.update.ready')}</p>}
          {info.latest && (
            <Button size="sm" className="self-start" busy={act.busy} onClick={update}>
              {t('web.settings.update.action')}
            </Button>
          )}
          <Problem error={act.error ?? (info.failed ? { message: info.failed, next: '' } : null)} />
        </>
      )}
    </Screen>
  );
}

/** The step's button comes in under the pointer: a double click must not delete a profile. */
const SURE_AFTER_MS = 600;

/** Two steps before anything is deleted. `onDone`: Mera News is gone, and so is the pod behind this page. */
export function RemoveScreen({ onDone }: { onDone: () => void }): ReactNode {
  const write = useWrite();
  const act = useAct();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<'keep' | 'delete'>('keep');
  const [sure, setSure] = useState(false);
  const sureAt = useRef(0);
  const R = 'web.settings.remove';
  const remove = () => {
    if (data === 'delete' && Date.now() - sureAt.current < SURE_AFTER_MS) return;
    void act.run(async () => {
      await write('/api/remove/', { deleteData: data === 'delete' });
      setOpen(false);
      onDone();
    });
  };
  const start = () => {
    setData('keep');
    setSure(false);
    setOpen(true);
  };
  return (
    <Screen title={t(`${R}.title`)}>
      <Button variant="danger" size="sm" className="self-start" onClick={start}>
        {t(`${R}.title`)}
      </Button>
      <Sheet
        open={open}
        size="small"
        title={t(`${R}.title`)}
        onClose={() => !act.busy && setOpen(false)}
        footer={
          <>
            <Button variant="outline" disabled={act.busy} onClick={() => setOpen(false)}>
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
    </Screen>
  );
}
