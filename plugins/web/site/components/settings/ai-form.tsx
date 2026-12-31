'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, useApi, usePost, type Status } from '@/components/session';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { useOwnSources } from '@/components/source-progress';
import { LineSkeleton } from '@/components/ui/skeleton';
import { aiLine } from '@/lib/ai-words';
import { canListModels } from './logic';
import { t } from '@/lib/i18n';

export const asError = (e: unknown) => (e instanceof ApiError ? e : new ApiError(t('web.settings.ai.failed'), t('web.settings.ai.failedNext')));

/** What went wrong and what to do, as the pod said it. */
export function Problem({ error }: { error: { message: string; next: string } | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-small break-words">
      <span className="font-semibold text-negative">{error.message}</span> <span className="text-ink-2">{error.next}</span>
    </p>
  );
}

const Label = ({ htmlFor, children }: { htmlFor: string; children: ReactNode }) => (
  <label htmlFor={htmlFor} className="text-small text-ink-2">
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
  <p id={id} className="text-small text-pretty text-ink-2">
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
    <div className="flex min-w-0 items-center gap-1 rounded-chip border border-line bg-surface py-1 ps-3 pe-1">
      <code className="min-w-0 flex-1 py-1 text-small break-all select-all">{text}</code>
      <IconButton icon={copied ? 'check' : 'content-copy'} label={copied ? t('web.settings.apps.copied') : t('web.settings.ai.copyCommand')} onClick={() => void copy()} />
    </div>
  );
}

export function ProviderLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-ink underline underline-offset-2">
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
  submitLabel = t('web.settings.ai.save'),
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
  const own = useOwnSources();
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [providerId, setProviderId] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [chat, setChat] = useState('');
  const [relevance, setRelevance] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [models, setModels] = useState<string[] | null>(null);
  const [listing, setListing] = useState(false);
  const [listError, setListError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const select = useRef<HTMLSelectElement>(null);
  const asked = useRef(0);
  /** The service as it was when the form opened, to tell whether anything changed. */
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

  const canList = canListModels(hostOf(baseUrl), apiKey, isCurrent, !!provider?.local);
  const same = !!ai && baseUrl === start.current.baseUrl && chat.trim() === start.current.chat && relevance.trim() === start.current.relevance && !apiKey.trim();

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post('/api/ai/', { baseUrl, model: chat, ...(relevance.trim() ? { relevanceModel: relevance } : {}), ...(apiKey.trim() ? { apiKey } : {}) });
      onDone();
    } catch (err) {
      setError(asError(err));
      setBusy(false);
    } finally {
      // The key leaves the page as soon as it is sent, whatever the answer.
      setApiKey('');
      listedWith.current = '';
    }
  };

  if (!providers) {
    if (!error) return <LineSkeleton />;
    return (
      <div className="flex flex-col items-start gap-2">
        <Problem error={error} />
        {onCancel && (
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        )}
      </div>
    );
  }

  const notListed = (m: string) => !!models && !!m.trim() && !models.includes(m.trim());
  const modelField = (id: string, label: string, value: string, set: (v: string) => void) => (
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
        aria-describedby={notListed(value) ? `${id}-note` : undefined}
        onChange={(e) => set(e.target.value)}
      />
      {notListed(value) && <Hint id={`${id}-note`}>{t('web.settings.ai.notListed', { name: provider?.baseUrl ? provider.name : t('web.settings.ai.thisService') })}</Hint>}
    </div>
  );
  const host = hostOf(baseUrl);

  return (
    <form onSubmit={save} className="flex flex-col gap-4" autoComplete="off">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ai-provider">{t('web.settings.ai.service')}</Label>
        <div className="relative">
          <select
            id="ai-provider"
            ref={select}
            required
            value={providerId}
            onChange={(e) => choose(e.target.value)}
            className="h-11 w-full cursor-pointer appearance-none rounded-full border border-line bg-surface ps-4 pe-10 text-body text-ink outline-none hover:border-ink-3 focus-visible:border-ink-3 max-md:text-[16px]"
          >
            <option value="" disabled>
              {t('web.settings.ai.choose')}
            </option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <Icon name="expand-more" size={16} className="pointer-events-none absolute end-4 top-1/2 -translate-y-1/2 text-ink-2" />
        </div>
      </div>

      {provider && (
        <>
          {(provider.keyUrl || provider.setupUrl || provider.termsUrl || provider.pricingUrl) && (
            <p className="-mt-2 flex flex-wrap gap-x-3 gap-y-1 text-small">
              {provider.keyUrl && <ProviderLink href={provider.keyUrl}>{t('web.settings.ai.findKey')}</ProviderLink>}
              {provider.setupUrl && <ProviderLink href={provider.setupUrl}>{t('web.settings.ai.get', { name: provider.name })}</ProviderLink>}
              {provider.termsUrl && <ProviderLink href={provider.termsUrl}>{t('web.settings.ai.terms')}</ProviderLink>}
              {provider.pricingUrl && <ProviderLink href={provider.pricingUrl}>{t('web.settings.ai.pricing')}</ProviderLink>}
            </p>
          )}
          {provider.baseUrl ? (
            <p className="-mt-2 text-small break-all text-ink-2">{t('web.settings.ai.at', { url: provider.baseUrl })}</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ai-url">{t('web.settings.ai.address')}</Label>
              <Input
                id="ai-url"
                type="url"
                required
                value={baseUrl}
                placeholder="https://api.example.com/v1"
                spellCheck={false}
                onChange={(e) => (setBaseUrl(e.target.value), setModels(null))}
              />
            </div>
          )}
          {/* A model on this computer needs no key. */}
          {!provider.local && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ai-key">{t('web.settings.ai.key')}</Label>
              <Input
                id="ai-key"
                type="password"
                value={apiKey}
                autoComplete="new-password"
                spellCheck={false}
                aria-describedby={isCurrent || error ? 'ai-key-hint' : undefined}
                placeholder={isCurrent ? t('web.settings.ai.savedKey') : undefined}
                onChange={(e) => setApiKey(e.target.value)}
                onBlur={() => provider.listsModels && apiKey.trim() && hostOf(baseUrl) && listedWith.current !== `${baseUrl}\n${apiKey.trim()}` && void listModels(baseUrl, apiKey)}
              />
              {(isCurrent || error) && <Hint id="ai-key-hint">{t(isCurrent ? 'web.settings.ai.keepKey' : 'web.settings.ai.typeAgain')}</Hint>}
            </div>
          )}
          {modelField('ai-chat', t('web.settings.ai.chatModel'), chat, setChat)}
          {modelField('ai-relevance', t('web.settings.ai.relevanceModel'), relevance, setRelevance)}
          <datalist id="ai-models">{models?.map((m) => <option key={m} value={m} />)}</datalist>
          <div className="-mt-1 flex flex-wrap items-center justify-between gap-2 text-small text-ink-2">
            <span aria-live="polite">
              {listing
                ? t('web.settings.ai.gettingModels')
                : models
                  ? t('web.settings.ai.models', { count: models.length })
                  : t(canList ? 'web.settings.ai.typeOrList' : 'web.settings.ai.typeKeyFirst')}
            </span>
            <Button type="button" variant="text" size="sm" icon="refresh" disabled={!canList || listing} onClick={() => void listModels(baseUrl, apiKey)}>
              {t('web.settings.ai.refresh')}
            </Button>
          </div>
          {listError && <Problem error={listError} />}
          {host && <p className="text-small text-ink-2">{aiLine({ host, model: chat, relevanceModel: relevance }, own)}</p>}
        </>
      )}
      <Problem error={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={busy} disabled={same || !provider || !hostOf(baseUrl) || !chat.trim()}>
          {busy ? t('web.settings.ai.testing') : submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="text" disabled={busy} onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        )}
      </div>
    </form>
  );
}
