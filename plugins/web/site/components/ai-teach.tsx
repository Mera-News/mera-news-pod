'use client';

import { useEffect, useState } from 'react';
import { Command, AiForm, ProviderLink, type Provider } from '@/components/settings';
import { useApi, usePost, ApiError } from '@/components/session';
import { Button } from '@/components/ui/button';

interface Detect {
  machine: { memoryGb: number; freeDiskGb: number | null; canRunLocal: boolean };
  local: { id: string; name: string; running: boolean; models: string[] }[];
}

const notLocal = (p: Provider) => !p.local;

/** Teaches the person what an AI service is for and how to get one, in plain words. */
export function AiTeach({ onDone, onSkip }: { onDone: () => void; onSkip: () => void }) {
  const [step, setStep] = useState<'ask' | 'yes' | 'no' | 'local' | 'provider'>('ask');
  return (
    <div className="flex max-w-[60ch] flex-col gap-4">
      <p>Mera News reads the headlines and picks the ones that matter to you.</p>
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
      {step === 'yes' && <AiForm ai={null} focus only={notLocal} submitLabel="Test and save" onDone={onDone} onCancel={() => setStep('ask')} />}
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

function LocalCard({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const get = useApi();
  const post = usePost();
  const [detect, setDetect] = useState<Detect | null>(null);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    const poll = () =>
      get<Detect>('/api/ai/detect/').then(
        (d) => live && setDetect(d),
        () => {},
      );
    void poll();
    const t = setInterval(() => void poll(), 3000);
    get<{ providers: Provider[] }>('/api/ai/providers/').then(
      (r) => live && setProviders(r.providers),
      () => {},
    );
    return () => {
      live = false;
      clearInterval(t);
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
