'use client';

// AI apps: whether one is connected, how to connect one, and when it shows the digest.
import { useState, type FormEvent, type ReactNode } from 'react';
import { Command, Problem } from '@/components/settings/ai-form';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { Row, RowGroup } from '@/components/ui/row-group';
import { RowSkeleton } from '@/components/ui/skeleton';
import { agentLines, CONNECTABLE, type AgentLine } from '@/lib/agent-lines';
import { useRead, useWrite, type Reads, type StatusReply } from '@/lib/api';
import { t } from '@/lib/i18n';
import { Radios, Screen, useAct } from './parts';

const GUIDE = 'https://github.com/Mera-News/mera-news-pod/blob/main/docs/plugins.md';

const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Copying can be blocked; the text stays selectable.
    return false;
  }
};

/** The token stays hidden until asked for, and is never kept once the screen is left. */
function Token() {
  const write = useWrite();
  const act = useAct();
  const [token, setToken] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);
  const fetched = async () => {
    if (token) return token;
    let got = '';
    await act.run(async () => {
      got = (await write<{ token: string }>('/api/agent/token/', {})).token;
      setToken(got);
    });
    return got;
  };
  return (
    <RowGroup>
      <Row
        title={t('web.settings.apps.token')}
        value={<span className="break-all">{shown && token ? token : '••••••••'}</span>}
        end={
          <span className="flex gap-2">
            {!shown && (
              <Button variant="outline" size="sm" disabled={act.busy} onClick={() => void fetched().then((v) => v && setShown(true))}>
                {t('web.settings.apps.showToken')}
              </Button>
            )}
            <Button variant="outline" size="sm" disabled={act.busy} onClick={() => void fetched().then(async (v) => v && setCopied(await copyText(v)))}>
              {t(copied ? 'web.settings.apps.copied' : 'web.settings.apps.copy')}
            </Button>
          </span>
        }
      />
      {act.error && (
        <div className="px-3 pb-2">
          <Problem error={act.error} />
        </div>
      )}
    </RowGroup>
  );
}

function Connect({ onConnected }: { onConnected: () => void }) {
  const agent = useRead<Reads['/api/agent/']>('/api/agent/');
  const found = useRead<Reads['/api/agent/apps/']>('/api/agent/apps/').data;
  const write = useWrite();
  const act = useAct();
  const [picked, setPicked] = useState<string>('desktop');
  const [linked, setLinked] = useState<string | null>(null);
  if (!agent.data) return agent.error ? <Problem error={agent.error} /> : <RowSkeleton count={3} />;
  const a = agent.data;
  const lines = agentLines(a.command === null ? null : { command: a.command, args: a.args }, a.platform, a);
  const line: AgentLine = lines.find((l) => l.id === picked) ?? lines[0]!;
  const connect = () =>
    void act.run(async () => {
      await write('/api/agent/connect/', { id: line.id });
      setLinked(line.name);
      onConnected();
    });
  return (
    <>
      <section aria-label={t('web.settings.apps.connectOne')} className="flex flex-col gap-3">
        <h3 className="px-1 text-small text-ink-3">{t('web.settings.apps.connectOne')}</h3>
        <Radios
          label={t('web.settings.apps.connectOne')}
          value={line.id}
          options={lines.map((l) => ({ value: l.id, label: l.name }))}
          onChange={(id: string) => {
            setPicked(id);
            setLinked(null);
          }}
        />
        {found?.apps.includes(line.id) && Object.hasOwn(CONNECTABLE, line.id) && (
          <Button className="self-start" size="sm" busy={act.busy} onClick={connect}>
            {t('web.settings.apps.connect', { name: line.name })}
          </Button>
        )}
        {linked && (
          <p role="status" className="text-small">
            {t('web.settings.apps.linked', { name: linked })}
          </p>
        )}
        <Problem error={act.error} />
        {line.kind === 'download' ? (
          <a href={line.text} target="_blank" rel="noopener noreferrer" className="self-start text-body underline underline-offset-2">
            {t('web.settings.apps.download')}
          </a>
        ) : (
          <Command key={line.id} text={line.text} />
        )}
        {line.hint && <p className="text-small break-words text-ink-2">{line.hint}</p>}
        {a.command === null && <p className="text-small text-ink-2">{t('web.settings.apps.install')}</p>}
      </section>
      <Token />
      <a href={GUIDE} target="_blank" rel="noopener noreferrer" className="self-start text-body underline underline-offset-2">
        {t('web.settings.apps.build')}
      </a>
    </>
  );
}

const TIME = /^\d\d:\d\d$/;

function DigestForm({ saved, onSaved }: { saved: Reads['/api/digest/']; onSaved: () => Promise<void> }) {
  const write = useWrite();
  const act = useAct();
  const [times, setTimes] = useState(saved.times);
  const [every, setEvery] = useState(saved.everyMinutes ? String(saved.everyMinutes) : '');
  const [adding, setAdding] = useState('08:00');
  const [done, setDone] = useState(false);
  const minutes = every.trim() ? Number(every) : null;
  const bad = minutes !== null && !(Number.isInteger(minutes) && minutes >= 1 && minutes <= 10080);
  const changed = times.join() !== saved.times.join() || minutes !== saved.everyMinutes;
  const change = (next: string[]) => {
    setTimes(next);
    setDone(false);
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (TIME.test(adding) && !times.includes(adding)) change([...times, adding].sort());
  };
  const save = async () => {
    const ok = await act.run(async () => {
      await write('/api/digest/', { times, everyMinutes: minutes });
      await onSaved();
    });
    setDone(ok);
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <span className="text-small text-ink-2">{t('web.settings.digest.times')}</span>
        {times.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {times.map((time) => (
              <li key={time} className="inline-flex min-h-9 items-center gap-0.5 rounded-full border border-line ps-3 text-body tabular-nums">
                {time}
                <IconButton icon="close" size={16} label={t('web.settings.digest.remove', { time })} onClick={() => change(times.filter((x) => x !== time))} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-small text-ink-2">{t('web.settings.digest.noTimes')}</p>
        )}
        <form onSubmit={add} className="flex items-center gap-2">
          <Input type="time" required aria-label={t('web.settings.digest.addLabel')} value={adding} onChange={(e) => setAdding(e.target.value)} className="w-40 tabular-nums" />
          <Button type="submit" size="sm" variant="outline" disabled={times.length >= 48}>
            {t('web.settings.digest.add')}
          </Button>
        </form>
      </div>
      <label className="flex flex-col gap-2">
        <span className="text-small text-ink-2">{t('web.settings.digest.every')}</span>
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          max={10080}
          placeholder={t('web.settings.digest.off')}
          value={every}
          aria-invalid={bad}
          onChange={(e) => {
            setEvery(e.target.value);
            setDone(false);
          }}
          className="w-40 tabular-nums aria-invalid:border-negative"
        />
        {bad && <span className="text-small text-negative">{t('web.settings.digest.badEvery')}</span>}
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" busy={act.busy} disabled={!changed || bad} onClick={() => void save()}>
          {t('web.settings.digest.save')}
        </Button>
        {done && (
          <span role="status" className="text-small text-ink-2">
            {t('web.settings.digest.saved')}
          </span>
        )}
      </div>
      <Problem error={act.error} />
    </div>
  );
}

export function AppsScreen({ connected, onConnected }: { connected: boolean; onConnected: () => void }): ReactNode {
  const digest = useRead<Reads['/api/digest/']>('/api/digest/');
  return (
    <Screen title={t('web.settings.apps.title')}>
      {connected && (
        <RowGroup>
          <Row icon="check-circle" title={t('web.settings.apps.connected')} />
        </RowGroup>
      )}
      <Connect onConnected={onConnected} />
      <section aria-label={t('web.settings.digest.title')} className="flex flex-col gap-3 pt-3">
        <h3 className="text-title">{t('web.settings.digest.title')}</h3>
        {!digest.data ? (
          digest.error ? <Problem error={digest.error} /> : <RowSkeleton count={2} />
        ) : digest.data.assistant ? (
          <DigestForm saved={digest.data} onSaved={digest.reload} />
        ) : (
          <p className="text-body text-ink-2">{t('web.settings.digest.none')}</p>
        )}
      </section>
    </Screen>
  );
}
