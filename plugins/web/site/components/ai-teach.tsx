'use client';

import { useCallback, useEffect, useState } from 'react';
import { Command, AiForm, ProviderLink, type Provider } from '@/components/settings/ai-form';
import { useApi, usePost, ApiError } from '@/components/session';
import { Button } from '@/components/ui/button';
import { CONNECTABLE } from '@/lib/agent-lines';

interface Detect {
  machine: { memoryGb: number; freeDiskGb: number | null; canRunLocal: boolean };
  local: { id: string; name: string; running: boolean; models: string[] }[];
}

const NOTHING: Detect = { machine: { memoryGb: 0, freeDiskGb: null, canRunLocal: true }, local: [] };
const notLocal = (p: Provider) => !p.local;

/** Teaches the person what an AI service is for and how to get one, in plain words. `onConnected`: an AI agent was connected, and it picks. */
export function AiTeach({ onDone, onSkip, onConnected }: { onDone: () => void; onSkip: () => void; onConnected: () => void }) {
  const [step, setStep] = useState<'found' | 'ask' | 'yes' | 'no' | 'local' | 'provider'>('found');
  const none = useCallback(() => setStep('ask'), []);
  return (
    <div className="flex max-w-[60ch] flex-col gap-4">
      <p>Mera News reads the headlines and picks the ones that matter to you.</p>
      {step === 'found' && <Found onDone={onDone} onSkip={onSkip} onConnected={onConnected} onOther={none} />}
      {step === 'ask' && (
        <>
          <p className="font-medium">Do you already use an AI?</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => setStep('yes')}>Yes</Button>
            <Button variant="outline" onClick={() => setStep('no')}>
              No
            </Button>
            <Button variant="ghost" onClick={onSkip}>
              Skip
            </Button>
          </div>
        </>
      )}
      {step === 'yes' && <AiForm ai={null} focus submitLabel="Test and save" onDone={onDone} onCancel={() => setStep('ask')} />}
      {step === 'no' && (
        <div className="flex flex-col gap-3">
          <button type="button" onClick={() => setStep('local')} className="rounded-[14px] border bg-card p-4 text-left hover:border-primary/60">
            <span className="font-medium">Run an AI on this computer</span>
          </button>
          <button type="button" onClick={() => setStep('provider')} className="rounded-[14px] border bg-card p-4 text-left hover:border-primary/60">
            <span className="font-medium">Use an AI provider you trust</span>
          </button>
          <Button variant="ghost" className="self-start" onClick={onSkip}>
            Skip
          </Button>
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
      setError(e instanceof ApiError ? `${e.message} ${e.next}` : `Mera News could not use ${name}.`);
    } finally {
      setBusy(false);
    }
  };

  return { detect, providers, error, busy, use };
}

/** What is already on this computer, each connected with one click. With nothing found it goes on to the question. */
function Found({ onDone, onSkip, onConnected, onOther }: { onDone: () => void; onSkip: () => void; onConnected: () => void; onOther: () => void }) {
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
    if (empty) onOther();
  }, [empty, onOther]);
  if (!apps || !detect || empty) return <div aria-busy aria-hidden className="h-6 w-1/3 animate-pulse rounded bg-muted" />;

  const connect = async (id: string) => {
    setFailed(null);
    setConnecting(id);
    try {
      await post('/api/agent/connect/', { id });
      onConnected();
    } catch (e) {
      setFailed(e instanceof ApiError ? `${e.message} ${e.next}` : `Mera News could not connect ${CONNECTABLE[id]}.`);
      setConnecting(null);
    }
  };
  const off = busy || connecting !== null;
  const card = 'flex items-center justify-between gap-4 rounded-[14px] border bg-card p-4';
  return (
    <div className="flex flex-col gap-3">
      <p className="font-medium">Found on this computer</p>
      <ul className="flex flex-col gap-3">
        {apps.map((id) => (
          <li key={id} className={card}>
            <div>
              <p className="font-medium">{CONNECTABLE[id]}</p>
              <p className="text-[13px] text-muted-foreground">Picks your news when you ask it.</p>
            </div>
            <Button disabled={off} aria-label={`Connect ${CONNECTABLE[id]}`} onClick={() => void connect(id)}>
              {connecting === id ? 'Connecting' : 'Connect'}
            </Button>
          </li>
        ))}
        {locals.map((l) => (
          <li key={l.id} className={card}>
            <div>
              <p className="font-medium">{l.name}</p>
              <p className="text-[13px] text-muted-foreground">Picks your news by itself, on this computer.</p>
            </div>
            <Button disabled={off || providers.length === 0} aria-label={`Connect ${l.name}`} onClick={() => void use(l.id, l.name, l.models)}>
              {busy ? 'Testing' : 'Connect'}
            </Button>
          </li>
        ))}
      </ul>
      {(failed ?? error) && <p role="alert" className="text-[13px] text-destructive">{failed ?? error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" disabled={off} onClick={onOther}>
          Use another AI
        </Button>
        <Button variant="ghost" disabled={off} onClick={onSkip}>
          Continue without an AI
        </Button>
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
      <p className="font-medium">Run an AI on this computer</p>
      {detect &&
        locals.map((p) => {
          const l = detect.local.find((x) => x.id === p.id);
          if (!l) return null;
          return (
            <div key={p.id} className="flex flex-col gap-2 rounded-[14px] border bg-card p-4">
              {!l.running ? (
                <p>
                  {p.name} is not running. Open it, then come back.
                  {p.setupUrl && (
                    <>
                      {' '}
                      <ProviderLink href={p.setupUrl}>Get {p.name}</ProviderLink>
                    </>
                  )}
                </p>
              ) : l.models.length > 0 ? (
                <>
                  <p>{p.name} is running.</p>
                  <Button className="self-start" disabled={busy} onClick={() => void use(p.id, p.name, l.models)}>
                    {busy ? 'Testing' : 'Use it'}
                  </Button>
                </>
              ) : (
                <p>
                  No model is downloaded yet.
                  {p.setupUrl && (
                    <>
                      {' '}
                      <ProviderLink href={p.setupUrl}>How to get one</ProviderLink>
                    </>
                  )}
                </p>
              )}
              {p.id === 'ollama' && l.running && l.models.length === 0 && p.chatModel && <Command text={`ollama pull ${p.chatModel}`} />}
            </div>
          );
        })}
      {detect && running.length === 0 && !detect.machine.canRunLocal && (
        <p>
          This computer has {detect.machine.memoryGb} GB of memory{detect.machine.freeDiskGb === null ? '' : ` and ${detect.machine.freeDiskGb} GB free`}. An AI provider will work better.
        </p>
      )}
      {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
      <Button variant="ghost" className="self-start" disabled={busy} onClick={onBack}>
        Back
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
      <p className="font-medium">Use an AI provider you trust</p>
      <p>What you care about and the headlines go to this provider. Read its terms before you choose.</p>
      <ul className="flex flex-col gap-1.5">
        {providers
          .filter((p) => p.termsUrl || p.pricingUrl)
          .map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3">
              <span className="font-medium">{p.name}</span>
              {p.termsUrl && <ProviderLink href={p.termsUrl}>Terms</ProviderLink>}
              {p.pricingUrl && <ProviderLink href={p.pricingUrl}>Pricing</ProviderLink>}
            </li>
          ))}
      </ul>
      <AiForm ai={null} focus={false} only={notLocal} submitLabel="Test and save" onDone={onDone} onCancel={onBack} />
    </div>
  );
}
