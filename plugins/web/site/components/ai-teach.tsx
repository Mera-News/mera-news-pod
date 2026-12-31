'use client';

import { useCallback, useEffect, useState } from 'react';
import { Command, AiForm, ProviderLink, type Provider } from '@/components/settings/ai-form';
import { useApi, usePost, ApiError } from '@/components/session';
import { Button } from '@/components/ui/button';
import { LineSkeleton } from '@/components/ui/skeleton';
import { CONNECTABLE } from '@/lib/agent-lines';
import { t } from '@/lib/i18n';

interface Detect {
  machine: { memoryGb: number; freeDiskGb: number | null; canRunLocal: boolean };
  local: { id: string; name: string; running: boolean; models: string[] }[];
}

const NOTHING: Detect = { machine: { memoryGb: 0, freeDiskGb: null, canRunLocal: true }, local: [] };
const notLocal = (p: Provider) => !p.local;
const k = 'web.start.ai';
const CARD = 'rounded-group bg-surface p-4';
const PICK = `${CARD} cursor-pointer text-start text-title hover:bg-raised`;

/** Teaches the person what an AI service is for and how to get one, in plain words. `onSkip`: the first run's way on without one. `onConnected`: an AI agent was connected, and it picks. */
export function AiTeach({ onDone, onSkip, onConnected }: { onDone: () => void; onSkip?: () => void; onConnected: () => void }) {
  const [step, setStep] = useState<'found' | 'ask' | 'yes' | 'no' | 'local' | 'provider'>('found');
  // Left by the reader, not because nothing was found: then there is a list to go back to.
  const [left, setLeft] = useState(false);
  const ask = useCallback((byReader: boolean) => {
    setLeft(byReader);
    setStep('ask');
  }, []);
  // In the first run this is half of the page; in Settings the pane has its own title.
  const heading = onSkip ? 'text-page' : 'text-title';
  const without = onSkip && (
    <Button variant="text" onClick={onSkip}>
      {t(`${k}.without`)}
    </Button>
  );
  return (
    <div className="flex flex-col gap-4 min-[1024px]:max-w-[60ch]">
      {step === 'found' && <Found heading={heading} onDone={onDone} onSkip={onSkip} onConnected={onConnected} onOther={ask} />}
      {step === 'ask' && (
        <>
          <p className={heading}>{t(`${k}.question`)}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => setStep('yes')}>{t(`${k}.yes`)}</Button>
            <Button variant="outline" onClick={() => setStep('no')}>
              {t(`${k}.no`)}
            </Button>
          </div>
          <div className="-ms-4 flex flex-wrap items-center gap-2">
            {without}
            {left && (
              <Button variant="text" onClick={() => setStep('found')}>
                {t('common.back')}
              </Button>
            )}
          </div>
        </>
      )}
      {step === 'yes' && <AiForm ai={null} focus submitLabel={t(`${k}.testSave`)} onDone={onDone} onCancel={() => setStep('ask')} />}
      {step === 'no' && (
        <div className="flex flex-col gap-3">
          <button type="button" onClick={() => setStep('local')} className={PICK}>
            {t(`${k}.runHere`)}
          </button>
          <button type="button" onClick={() => setStep('provider')} className={PICK}>
            {t(`${k}.provider`)}
          </button>
          <div className="-ms-4 flex flex-wrap items-center gap-2">
            {without}
            <Button variant="text" onClick={() => setStep('ask')}>
              {t('common.back')}
            </Button>
          </div>
        </div>
      )}
      {step === 'local' && <LocalCard onDone={onDone} onBack={() => setStep('no')} />}
      {step === 'provider' && <ProviderStep onDone={onDone} onBack={() => setStep('no')} />}
    </div>
  );
}

/** The local AI programs on this computer, looked for again every few seconds, and the way to use one. */
function useLocal(onDone: () => void) {
  const get = useApi();
  const post = usePost();
  const [detect, setDetect] = useState<Detect | null>(null);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    let t: ReturnType<typeof setTimeout>;
    let known = false;
    const poll = async () => {
      await Promise.all([
        get<Detect>('/api/ai/detect/').then(
          (d) => live && setDetect(d),
          // Nothing found, for now: the page must not wait on this check.
          () => live && setDetect((d) => d ?? NOTHING),
        ),
        known ||
          get<{ providers: Provider[] }>('/api/ai/providers/').then(
            (r) => {
              known = true;
              if (live) setProviders(r.providers);
            },
            () => {},
          ),
      ]);
      if (live) t = setTimeout(() => void poll(), 3000);
    };
    void poll();
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [get]);

  const use = async (id: string, name: string, models: string[]) => {
    const p = providers.find((x) => x.id === id);
    if (!p?.baseUrl) return;
    const model = p.chatModel && models.includes(p.chatModel) ? p.chatModel : models[0];
    setError(null);
    // The pod tests a local model before saving, which can take a minute or two.
    setBusy(true);
    try {
      await post('/api/ai/', { baseUrl: p.baseUrl, model, ...(p.relevanceModel && models.includes(p.relevanceModel) ? { relevanceModel: p.relevanceModel } : {}) });
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? `${e.message} ${e.next}` : t(`${k}.useFailed`, { name }));
    } finally {
      setBusy(false);
    }
  };

  return { detect, providers, error, busy, use };
}

/** What is already on this computer, each connected with one click. With nothing found it goes on to the question. */
function Found({ heading, onDone, onSkip, onConnected, onOther }: { heading: string; onDone: () => void; onSkip?: () => void; onConnected: () => void; onOther: (byReader: boolean) => void }) {
  const get = useApi();
  const post = usePost();
  const { detect, providers, error, busy, use } = useLocal(onDone);
  const [apps, setApps] = useState<string[] | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    get<{ apps: string[] }>('/api/agent/apps/').then((r) => setApps(r.apps.filter((id) => Object.hasOwn(CONNECTABLE, id))), () => setApps([]));
  }, [get]);
  const locals = detect?.local.filter((l) => l.running && l.models.length > 0) ?? [];
  // Not while one is tested: a local AI that stops answering then still has its error to show.
  const empty = !!apps && !!detect && !busy && !error && apps.length + locals.length === 0;
  useEffect(() => {
    if (empty) onOther(false);
  }, [empty, onOther]);
  if (!apps || !detect || empty) return <LineSkeleton />;

  const connect = async (id: string) => {
    setFailed(null);
    setConnecting(id);
    try {
      await post('/api/agent/connect/', { id });
      onConnected();
    } catch (e) {
      setFailed(e instanceof ApiError ? `${e.message} ${e.next}` : t(`${k}.connectFailed`, { name: CONNECTABLE[id] }));
    } finally {
      setConnecting(null);
    }
  };
  const off = busy || connecting !== null;
  const card = `${CARD} flex flex-wrap items-center justify-between gap-4`;
  return (
    <div className="flex flex-col gap-3">
      <p className={heading}>{t(`${k}.found`)}</p>
      <ul className="flex flex-col gap-3">
        {apps.map((id, i) => (
          <li key={id} className={card}>
            <div className="min-w-0 flex-1 basis-48">
              <p className="text-title">{CONNECTABLE[id]}</p>
              <p className="text-small text-ink-2">{t(`${k}.agentLine`)}</p>
            </div>
            {/* One filled button: the first one found. */}
            <Button variant={i ? 'outline' : 'main'} disabled={off} aria-label={t(`${k}.connectNamed`, { name: CONNECTABLE[id] })} onClick={() => void connect(id)}>
              {t(connecting === id ? `${k}.connecting` : `${k}.connect`)}
            </Button>
          </li>
        ))}
        {locals.map((l, i) => (
          <li key={l.id} className={card}>
            <div className="min-w-0 flex-1 basis-48">
              <p className="text-title">{l.name}</p>
              <p className="text-small text-ink-2">{t(`${k}.localLine`)}</p>
            </div>
            <Button variant={i || apps.length ? 'outline' : 'main'} disabled={off || providers.length === 0} aria-label={t(`${k}.connectNamed`, { name: l.name })} onClick={() => void use(l.id, l.name, l.models)}>
              {t(busy ? `${k}.testing` : `${k}.connect`)}
            </Button>
          </li>
        ))}
      </ul>
      {(failed ?? error) && <p role="alert" className="text-small text-negative">{failed ?? error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" disabled={off} onClick={() => onOther(true)}>
          {t(`${k}.other`)}
        </Button>
        {onSkip && (
          <Button variant="text" disabled={off} onClick={onSkip}>
            {t(`${k}.without`)}
          </Button>
        )}
      </div>
    </div>
  );
}

function LocalCard({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const { detect, providers, error, busy, use } = useLocal(onDone);
  const locals = providers.filter((p) => p.local);
  const running = detect?.local.filter((l) => l.running) ?? [];
  return (
    <div className="flex flex-col gap-3">
      <p className="text-title">{t(`${k}.runHere`)}</p>
      {detect &&
        locals.map((p) => {
          const l = detect.local.find((x) => x.id === p.id);
          if (!l) return null;
          return (
            <div key={p.id} className={`${CARD} flex flex-col gap-2`}>
              {!l.running ? (
                <p>
                  {t(`${k}.notRunning`, { name: p.name })}
                  {p.setupUrl && (
                    <>
                      {' '}
                      <ProviderLink href={p.setupUrl}>{t(`${k}.get`, { name: p.name })}</ProviderLink>
                    </>
                  )}
                </p>
              ) : l.models.length > 0 ? (
                <>
                  <p>{t(`${k}.running`, { name: p.name })}</p>
                  <Button className="self-start" disabled={busy} onClick={() => void use(p.id, p.name, l.models)}>
                    {t(busy ? `${k}.testing` : `${k}.use`)}
                  </Button>
                </>
              ) : (
                <p>
                  {t(`${k}.noModel`)}
                  {p.setupUrl && (
                    <>
                      {' '}
                      <ProviderLink href={p.setupUrl}>{t(`${k}.howModel`)}</ProviderLink>
                    </>
                  )}
                </p>
              )}
              {p.id === 'ollama' && l.running && l.models.length === 0 && p.chatModel && <Command text={`ollama pull ${p.chatModel}`} />}
            </div>
          );
        })}
      {detect && running.length === 0 && !detect.machine.canRunLocal && (
        <p>{t(detect.machine.freeDiskGb === null ? `${k}.memory` : `${k}.memoryDisk`, { memory: detect.machine.memoryGb, disk: detect.machine.freeDiskGb ?? undefined })}</p>
      )}
      {error && <p role="alert" className="text-small text-negative">{error}</p>}
      <Button variant="text" className="self-start" disabled={busy} onClick={onBack}>
        {t('common.back')}
      </Button>
    </div>
  );
}

function ProviderStep({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const get = useApi();
  const [providers, setProviders] = useState<Provider[]>([]);
  useEffect(() => {
    get<{ providers: Provider[] }>('/api/ai/providers/').then(
      (r) => setProviders(r.providers.filter(notLocal)),
      () => {},
    );
  }, [get]);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-title">{t(`${k}.provider`)}</p>
      <p>{t(`${k}.providerNote`)}</p>
      <ul className="flex flex-col gap-1.5">
        {providers
          .filter((p) => p.termsUrl || p.pricingUrl)
          .map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3">
              <span className="font-semibold">{p.name}</span>
              {p.termsUrl && <ProviderLink href={p.termsUrl}>{t(`${k}.terms`)}</ProviderLink>}
              {p.pricingUrl && <ProviderLink href={p.pricingUrl}>{t(`${k}.pricing`)}</ProviderLink>}
            </li>
          ))}
      </ul>
      <AiForm ai={null} focus={false} only={notLocal} submitLabel={t(`${k}.testSave`)} onDone={onDone} onCancel={onBack} />
    </div>
  );
}
