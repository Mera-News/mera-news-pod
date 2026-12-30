'use client';

// The key of the Mera News server, and connecting a news server the reader already runs.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StepGlyph } from '@/components/glyphs/step-glyph';
import { ToastBadge } from '@/components/motion/toast';
import { ApiError, usePost } from '@/components/session';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Reads, RestartReply, SourceCheck } from '@/lib/api';
import { t } from '@/lib/i18n';
import { KEY_PAGE } from '@/lib/key-request';
import { asError, ExtLink, Footer, Problem, Screen, SecretField, SELF_HOST } from './setup-parts';

const k = 'web.newsServer.key';
const c = 'web.newsServer.connect';

/** Refusals the fields cannot mend: the same answers are tried again. */
const AGAIN = ['data_server_unreachable', 'bad_certificate', 'too_old', 'search_off', 'config_unreadable'];

type Saved = RestartReply & { check?: SourceCheck };

export interface KeyProps {
  /** The saved key is to be replaced, so its field is open at once. */
  change?: boolean;
  source: Reads['/api/news-source/'];
  /** In Settings, asks first; else runs at once. */
  ask: (name: string, run: () => void) => void;
  onBack: () => void;
  /** The pod restarts; the flow is done when it is back. */
  finish: () => void;
  /** Nothing to restart: the flow is done. */
  onDone: () => void;
  onUseOwn: () => void;
}

/** Waits to be read, then goes on. */
function useSoon() {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (run: () => void) => void (timer.current = setTimeout(run, 1200));
}

/** What a saved change is called while Mera News still has to restart. */
function Outcome({ good, children }: { good?: boolean; children: ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-3 text-body">
      {good && <ToastBadge tone="success" />}
      {children}
    </p>
  );
}

function Checking({ label }: { label: string }) {
  return (
    <p role="status" className="flex items-center gap-2 text-body text-ink-2">
      <StepGlyph kind="link" moving />
      {label}
    </p>
  );
}

const back = (onBack: () => void) => (
  <Button variant="text" onClick={onBack}>
    {t('common.back')}
  </Button>
);

/** Midnight UTC in the reader's own time: the server counts per UTC day. */
const midnight = () => new Date(new Date().setUTCHours(24, 0, 0, 0)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function KeyScreen({ change = false, source, ask, onBack, finish, onDone, onUseOwn }: KeyProps): ReactNode {
  const post = usePost();
  const soon = useSoon();
  const [another, setAnother] = useState(change);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [outcome, setOutcome] = useState<'good' | 'limit' | 'manual' | null>(null);
  const saved = source.keySaved && !another;

  const send = (apiKey?: string) => {
    if (busy) return;
    if (apiKey !== undefined && (apiKey.length < 16 || apiKey.length > 200)) return setError(new ApiError(t(`${k}.whole`), '', 'bad_input'));
    ask(t('web.newsServer.change.mera'), async () => {
      setBusy(true);
      setError(null);
      try {
        const r = await post<Saved>('/api/news-source/', { kind: 'mera', ...(apiKey !== undefined && { apiKey }) });
        setKey('');
        if (r.restart === 'manual') setOutcome('manual');
        else if (r.check?.state === 'limit') setOutcome('limit');
        else {
          setOutcome('good');
          soon(finish);
        }
      } catch (e) {
        setError(asError(e));
      } finally {
        setBusy(false);
      }
    });
  };

  const done = outcome && (
    <>
      <Outcome good={outcome === 'good'}>{outcome === 'good' ? t(`${k}.good`) : outcome === 'manual' ? t(`${k}.manual`) : t(`${k}.limit`, { time: midnight() })}</Outcome>
      {outcome !== 'good' && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={outcome === 'manual' ? onDone : finish}>{t('web.newsServer.continue')}</Button>
          {outcome === 'limit' && (
            <Button variant="outline" onClick={onUseOwn}>
              {t(`${k}.useOwn`)}
            </Button>
          )}
        </div>
      )}
    </>
  );
  const problem = error && (
    <>
      <Problem message={error.message} />
      {error.code === 'config_unreadable' && <p className="text-small break-all text-ink-2">{error.next}</p>}
      {error.code === 'key_from_app' && (
        <Button className="self-start" onClick={onDone}>
          {t('web.newsServer.continue')}
        </Button>
      )}
    </>
  );

  return (
    <Screen title={t(saved ? `${k}.savedTitle` : `${k}.title`)} width="max-w-[480px]">
      {saved ? (
        !done && (
          <div className="flex flex-wrap gap-2">
            <Button busy={busy} onClick={() => send()}>
              {t(`${k}.useIt`)}
            </Button>
            <Button variant="text" disabled={busy} onClick={() => (setAnother(true), setError(null))}>
              {t(`${k}.useAnother`)}
            </Button>
          </div>
        )
      ) : (
        <ol className="flex list-decimal flex-col gap-5 ps-5">
          <li>
            <div className="flex flex-col items-start gap-2">
              <span>{t(`${k}.ask`)}</span>
              <ExtLink href={KEY_PAGE} className="min-h-9 rounded-full border border-line px-3.5">
                {t(`${k}.open`)}
              </ExtLink>
              <span className="text-small text-ink-2">{t(`${k}.noMail`)}</span>
            </div>
          </li>
          <li>
            <div className="flex flex-col gap-2">
              <label htmlFor="news-key">{t(`${k}.paste`)}</label>
              <SecretField id="news-key" value={key} onChange={setKey} readOnly={busy || !!outcome} onEnter={() => send(key)} />
            </div>
          </li>
        </ol>
      )}
      {busy && <Checking label={t(`${k}.checking`)} />}
      {problem}
      {done}
      <Footer start={!outcome && back(onBack)}>
        {!saved && !outcome && error?.code !== 'key_from_app' && (
          <Button busy={busy} disabled={!key} onClick={() => send(key)}>
            {t(AGAIN.includes(error?.code ?? '') ? 'common.tryAgain' : `${k}.check`)}
          </Button>
        )}
      </Footer>
    </Screen>
  );
}

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'always' });
/** "12 minutes ago", for a sentence. */
function ago(iso: string) {
  const minutes = Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (minutes < 60) return relative.format(-minutes, 'minute');
  return minutes < 1440 ? relative.format(-Math.round(minutes / 60), 'hour') : relative.format(-Math.round(minutes / 1440), 'day');
}

export function ConnectScreen({ source, ask, onBack, finish, onDone }: Omit<KeyProps, 'onUseOwn' | 'change'>): ReactNode {
  const post = usePost();
  const soon = useSoon();
  const [another, setAnother] = useState(false);
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [outcome, setOutcome] = useState<{ text: string; then: 'soon' | 'finish' | 'done' } | null>(null);
  const before = !another && source.kind !== 'other' ? source.other : null;

  const send = (change: { url?: string; apiKey?: string }) => {
    if (busy) return;
    const host = change.url ?? before?.host ?? '';
    ask(host.replace(/^https?:\/\//, '').replace(/\/.*$/, ''), async () => {
      setBusy(true);
      setError(null);
      try {
        const r = await post<Saved>('/api/news-source/', { kind: 'other', ...change });
        if (r.restart === 'manual') return setOutcome({ text: t(`${k}.manual`), then: 'done' });
        const at = r.check?.state === 'ok' ? r.check.lastArticleAt : null;
        if (at) {
          setOutcome({ text: t(`${c}.good`, { ago: ago(at) }), then: 'soon' });
          soon(finish);
        } else setOutcome({ text: t(r.check?.state === 'getting_ready' ? `${c}.gettingReady` : `${c}.empty`), then: 'finish' });
      } catch (e) {
        setError(asError(e));
      } finally {
        setBusy(false);
      }
    });
  };
  const fresh = () => send({ url: url.trim(), apiKey: key.trim() });

  return (
    <Screen title={before ? t(`${c}.savedTitle`, { host: before.host }) : t(`${c}.title`)} width="max-w-[480px]">
      {before ? (
        !outcome && (
          <div className="flex flex-wrap gap-2">
            <Button busy={busy} onClick={() => send({})}>
              {t(`${c}.useAgain`)}
            </Button>
            <Button variant="text" disabled={busy} onClick={() => (setAnother(true), setError(null))}>
              {t(`${c}.another`)}
            </Button>
          </div>
        )
      ) : (
        <div className="flex flex-col gap-3">
          <label htmlFor="news-url" className="flex flex-col gap-1">
            <span>{t(`${c}.address`)}</span>
            <Input id="news-url" inputMode="url" autoCapitalize="off" spellCheck={false} maxLength={500} placeholder="https://news.example.org" value={url} readOnly={busy || !!outcome} onChange={(e) => setUrl(e.target.value)} />
          </label>
          <label htmlFor="news-other-key">{t(`${c}.key`)}</label>
          <SecretField id="news-other-key" value={key} onChange={setKey} readOnly={busy || !!outcome} onEnter={fresh} />
          <p className="text-small text-ink-2">{t(`${c}.owner`)}</p>
          <p className="text-small text-ink-2">{t(`${c}.full`)}</p>
          <ExtLink href={SELF_HOST} className="self-start text-small">
            {t(`${c}.howRun`)}
          </ExtLink>
        </div>
      )}
      {busy && <Checking label={t(`${c}.checking`)} />}
      <Problem message={error?.message} />
      {error?.code === 'config_unreadable' && <p className="text-small break-all text-ink-2">{error.next}</p>}
      {error?.code === 'too_old' && (
        <ExtLink href={SELF_HOST} className="self-start text-small">
          {t(`${c}.howUpdate`)}
        </ExtLink>
      )}
      {outcome && (
        <>
          <Outcome good={outcome.then === 'soon'}>{outcome.text}</Outcome>
          {outcome.then !== 'soon' && (
            <Button className="self-start" onClick={outcome.then === 'done' ? onDone : finish}>
              {t('web.newsServer.continue')}
            </Button>
          )}
        </>
      )}
      <Footer start={!outcome && back(onBack)}>
        {!before && !outcome && error?.code !== 'key_from_app' && (
          <Button busy={busy} disabled={!url.trim()} onClick={fresh}>
            {t(AGAIN.includes(error?.code ?? '') ? 'common.tryAgain' : `${c}.check`)}
          </Button>
        )}
      </Footer>
    </Screen>
  );
}
