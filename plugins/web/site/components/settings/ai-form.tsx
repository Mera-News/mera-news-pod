'use client';

import { Switch } from '@base-ui/react/switch';
import { Check, ChevronDown, Copy, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, useApi, usePost, type Status } from '@/components/session';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { plural } from '@/lib/news';

export const asError = (e: unknown) => (e instanceof ApiError ? e : new ApiError('Mera News could not answer.', 'Try again in a minute.'));

export function Problem({ error }: { error: ApiError | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-[13px]">
      <span className="font-medium">{error.message}</span> <span className="text-muted-foreground">{error.next}</span>
    </p>
  );
}

export const Label = ({ htmlFor, children }: { htmlFor: string; children: ReactNode }) => (
  <label htmlFor={htmlFor} className="text-[12px] text-muted-foreground">
    {children}
  </label>
);

export interface Provider {
  id: string;
  name: string;
  /** Null for a service the person names by address. */
  baseUrl: string | null;
  chatModel: string | null;
  relevanceModel: string | null;
  listsModels: boolean;
  keyUrl?: string | null;
  termsUrl?: string | null;
  pricingUrl?: string | null;
  setupUrl?: string | null;
  local?: boolean | null;
}

const hostOf = (u: string) => {
  try {
    return new URL(u.trim()).host;
  } catch {
    return '';
  }
};

const Hint = ({ id, children }: { id: string; children: ReactNode }) => (
  <p id={id} className="text-[12px] text-pretty text-muted-foreground max-md:text-[14px]">
    {children}
  </p>
);

/** A command to run, with a button that copies it. */
export function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Copying can be blocked; the command can still be selected by hand.
    }
  };
  return (
    <div className="flex min-w-0 items-center gap-1 rounded-[10px] border bg-muted/60 py-1 pr-1 pl-3">
      <code className="min-w-0 flex-1 py-1 text-[12.5px] break-all select-all">{text}</code>
      <Button type="button" size="sm" variant="ghost" onClick={() => void copy()} aria-label={copied ? 'Copied' : 'Copy the command'}>
        {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
      </Button>
    </div>
  );
}

const FIELD = 'h-9 max-md:h-11';

export function ProviderLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">
      {children}
    </a>
  );
}

export function AiForm({
  ai,
  focus = false,
  onDone,
  onCancel,
  only,
  submitLabel = 'Save AI service',
}: {
  ai: Status['ai'];
  focus?: boolean;
  onDone: () => void;
  /** Absent, there is no Cancel button. */
  onCancel?: () => void;
  only?: (p: Provider) => boolean;
  submitLabel?: string;
}) {
  const get = useApi();
  const post = usePost();
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [providerId, setProviderId] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [chat, setChat] = useState('');
  const [relevance, setRelevance] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [reasons, setReasons] = useState(ai?.reasons ?? true);
  const [models, setModels] = useState<string[] | null>(null);
  const [listing, setListing] = useState(false);
  const [listError, setListError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState<'Testing' | 'Saving' | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const select = useRef<HTMLSelectElement>(null);
  const asked = useRef(0);
  /** The service as it was when the form opened, to tell a change of reasons alone. */
  const start = useRef({ baseUrl: '', chat: '', relevance: '' });

  const provider = providers?.find((p) => p.id === providerId);
  const isCurrent = !!ai && hostOf(baseUrl) === ai.host;

  /** The address and key the list was last asked with, so leaving the key field asks again only for a new key. */
  const listedWith = useRef('');
  const listModels = async (url: string, key: string) => {
    listedWith.current = `${url}\n${key.trim()}`;
    const n = ++asked.current;
    setListing(true);
    setListError(null);
    try {
      const r = await post<{ models: string[] }>('/api/ai/models/', { baseUrl: url, ...(key.trim() ? { apiKey: key } : {}) });
      if (n !== asked.current) return;
      setModels(r.models);
      // On this computer only a downloaded model works, so a suggested one that is not there makes way.
      if (r.models.length && providers?.find((p) => p.baseUrl === url)?.local) {
        const there = (m: string) => (r.models.includes(m) ? m : r.models[0]);
        setChat(there);
        setRelevance(there);
      }
    } catch (e) {
      if (n === asked.current) (setModels(null), setListError(asError(e)));
    } finally {
      if (n === asked.current) setListing(false);
    }
  };

  useEffect(() => {
    get<{ providers: Provider[] }>('/api/ai/providers/').then(
      ({ providers: all }) => {
        const list = only ? all.filter(only) : all;
        setProviders(list);
        if (!ai) return;
        // The saved service opens as it is: its provider by address, or Other.
        const p = list.find((x) => x.baseUrl && hostOf(x.baseUrl) === ai.host) ?? list.find((x) => x.baseUrl === null);
        if (!p) return;
        const url = p.baseUrl ?? '';
        setProviderId(p.id);
        setBaseUrl(url);
        setChat(ai.model);
        setRelevance(ai.relevanceModel);
        start.current = { baseUrl: url, chat: ai.model, relevance: ai.relevanceModel };
        if (p.listsModels && url) void listModels(url, '');
      },
      (e) => setError(asError(e)),
    );
    // Once, when the form opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [get]);
  useEffect(() => {
    if (providers && focus) select.current?.focus({ preventScroll: true });
  }, [providers, focus]);

  const choose = (id: string) => {
    const p = providers?.find((x) => x.id === id);
    if (!p) return;
    const url = p.baseUrl ?? (hostOf(baseUrl) && !provider?.baseUrl ? baseUrl : '');
    const same = !!ai && hostOf(url) === ai.host;
    setProviderId(id);
    setBaseUrl(url);
    setChat(same ? ai.model : (p.chatModel ?? ''));
    setRelevance(same ? ai.relevanceModel : (p.relevanceModel ?? ''));
    setModels(null);
    setListError(null);
    asked.current++;
    setListing(false);
    // A key typed for one service never goes to another: a new service starts with an empty key field.
    if (id !== providerId) {
      setApiKey('');
      listedWith.current = '';
    }
    if (p.listsModels && url && (same || p.local)) void listModels(url, '');
  };

  const canList = !!hostOf(baseUrl) && (!!apiKey.trim() || isCurrent || !!provider?.local);
  const same = !!ai && baseUrl === start.current.baseUrl && chat.trim() === start.current.chat && relevance.trim() === start.current.relevance && !apiKey.trim();
  const reasonsOnly = same && reasons !== ai.reasons;
  const unchanged = same && reasons === ai.reasons;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(reasonsOnly ? 'Saving' : 'Testing');
    setError(null);
    try {
      if (reasonsOnly) await post('/api/ai/reasons/', { on: reasons });
      else await post('/api/ai/', { baseUrl, model: chat, ...(relevance.trim() ? { relevanceModel: relevance } : {}), ...(apiKey.trim() ? { apiKey } : {}), reasons });
      onDone();
    } catch (err) {
      setError(asError(err));
      setBusy(null);
    } finally {
      // The key leaves the page as soon as it is sent, whatever the answer.
      setApiKey('');
      listedWith.current = '';
    }
  };

  if (!providers) {
    if (!error) return <div aria-hidden className="h-9 w-56 animate-pulse rounded-full bg-muted" />;
    return (
      <div className="flex flex-col items-start gap-2">
        <Problem error={error} />
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    );
  }

  const notListed = (m: string) => !!models && !!m.trim() && !models.includes(m.trim());
  const modelField = (id: string, label: string, hint: string, value: string, set: (v: string) => void) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        required={id === 'ai-chat'}
        maxLength={200}
        list="ai-models"
        value={value}
        spellCheck={false}
        autoCapitalize="off"
        aria-describedby={`${id}-hint${notListed(value) ? ` ${id}-note` : ''}`}
        onChange={(e) => set(e.target.value)}
        className={FIELD}
      />
      <Hint id={`${id}-hint`}>{hint}</Hint>
      {notListed(value) && (
        <Hint id={`${id}-note`}>
          Not in the list from {provider?.baseUrl ? provider.name : 'this service'}. Mera News tests it when you save.
        </Hint>
      )}
    </div>
  );

  return (
    <form onSubmit={save} className="flex flex-col gap-4" autoComplete="off">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ai-provider">Service</Label>
        <div className="relative">
          <select
            id="ai-provider"
            ref={select}
            required
            value={providerId}
            onChange={(e) => choose(e.target.value)}
            className="h-9 w-full cursor-pointer appearance-none rounded-full border bg-card pr-9 pl-3.5 text-[13px] text-foreground transition-colors outline-none hover:border-primary/60 focus-visible:border-primary max-md:h-11 max-md:pl-4 max-md:text-[16px]"
          >
            <option value="" disabled>
              Choose a service
            </option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
        </div>
      </div>

      {provider && (
        <>
          {(provider.keyUrl || provider.setupUrl || provider.termsUrl || provider.pricingUrl) && (
            <p className="-mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[13px] max-md:text-[14px]">
              {provider.keyUrl && <ProviderLink href={provider.keyUrl}>Where do I find my key?</ProviderLink>}
              {provider.setupUrl && <ProviderLink href={provider.setupUrl}>Get {provider.name}</ProviderLink>}
              {provider.termsUrl && <ProviderLink href={provider.termsUrl}>Terms</ProviderLink>}
              {provider.pricingUrl && <ProviderLink href={provider.pricingUrl}>Pricing</ProviderLink>}
            </p>
          )}
          {provider.baseUrl ? (
            <p className="-mt-2 text-[12px] break-all text-muted-foreground max-md:text-[14px]">At {provider.baseUrl}</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ai-url">Address</Label>
              <Input
                id="ai-url"
                type="url"
                required={!reasonsOnly}
                value={baseUrl}
                placeholder="https://api.example.com/v1"
                spellCheck={false}
                aria-describedby="ai-url-hint"
                onChange={(e) => (setBaseUrl(e.target.value), setModels(null))}
                className={FIELD}
              />
              <Hint id="ai-url-hint">Any service with a chat completions API.</Hint>
            </div>
          )}
          {/* A model on this computer needs no key. */}
          {!provider.local && <div className="flex flex-col gap-1.5">
            <Label htmlFor="ai-key">Key</Label>
            <Input
              id="ai-key"
              type="password"
              value={apiKey}
              autoComplete="new-password"
              spellCheck={false}
              aria-describedby="ai-key-hint"
              placeholder={isCurrent ? 'Saved key' : undefined}
              onChange={(e) => setApiKey(e.target.value)}
              onBlur={() => provider.listsModels && apiKey.trim() && hostOf(baseUrl) && listedWith.current !== `${baseUrl}\n${apiKey.trim()}` && void listModels(baseUrl, apiKey)}
              className={FIELD}
            />
            <Hint id="ai-key-hint">Kept on this computer.{isCurrent ? ' Leave it empty to keep the saved key.' : error ? ' Type the key again to save.' : ''}</Hint>
          </div>}
          {modelField('ai-chat', 'Chat model', 'For chat, your profile and topics.', chat, setChat)}
          {modelField('ai-relevance', 'Relevance model', 'Decides which stories are for you. A smaller, faster model works well.', relevance, setRelevance)}
          <datalist id="ai-models">{models?.map((m) => <option key={m} value={m} />)}</datalist>
          <div className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground max-md:text-[14px]">
            <span aria-live="polite">
              {listing ? 'Getting the models' : models ? `${plural(models.length, 'model')} to choose from, or type any name.` : canList ? 'Type a model name, or get the list.' : 'Type a model name. Add the key to get the list.'}
            </span>
            <Button type="button" variant="ghost" size="sm" disabled={!canList || listing} onClick={() => void listModels(baseUrl, apiKey)} className="-ml-3 max-md:-ml-4">
              <RefreshCw aria-hidden />
              Refresh models
            </Button>
          </div>
          {listError && (
            <p className="-mt-2 text-[12px] text-pretty text-muted-foreground max-md:text-[14px]">
              {listError.message} {listError.next}
            </p>
          )}
          <label className="flex cursor-pointer items-start gap-3">
            <Switch.Root
              checked={reasons}
              onCheckedChange={setReasons}
              aria-labelledby="ai-reasons-label"
              aria-describedby="ai-reasons-hint"
              className="relative mt-px inline-flex h-6 w-10 shrink-0 items-center rounded-full bg-foreground/20 p-0.5 transition-colors data-checked:bg-primary max-md:h-[31px] max-md:w-[51px]"
            >
              <Switch.Thumb className="size-5 rounded-full bg-white shadow-[0_1px_2px_rgb(0_0_0/0.3)] transition-transform duration-200 ease-out data-checked:translate-x-4 max-md:size-[27px] max-md:data-checked:translate-x-5" />
            </Switch.Root>
            <span className="flex flex-col gap-0.5">
              <span id="ai-reasons-label">Write a reason for each story</span>
              <Hint id="ai-reasons-hint">Off is faster, and suits sifting many stories.</Hint>
            </span>
          </label>
          <p className="text-[13px] text-pretty text-muted-foreground">Mera News sends your facts and the headlines it reads to this service to make topics and picks.</p>
        </>
      )}
      <Problem error={error} />
      <div className="flex gap-2">
        <Button type="submit" disabled={!!busy || unchanged || (!reasonsOnly && (!provider || !hostOf(baseUrl) || !chat.trim()))}>
          {busy ?? submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" disabled={!!busy} onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
