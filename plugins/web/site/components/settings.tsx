'use client';

import { Switch } from '@base-ui/react/switch';
import { Check, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react';
import { AiTeach } from '@/components/ai-teach';
import { ApiError, useApi, usePost, type Status } from '@/components/session';
import { AiForm, asError, Command, Label, Problem } from '@/components/settings/ai-form';
import { useOwnSources } from '@/components/source-progress';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { currentAppearance, setAppearance, type Appearance } from '@/lib/appearance';
import { plural } from '@/lib/news';

// The id is on the section, so a link to it (#ai) lands on the whole card, below the sticky bar.
function Section({ id, title, lead, children, ref }: { id: string; title: string; lead?: ReactNode; children: ReactNode; ref?: Ref<HTMLElement> }) {
  return (
    <section id={id} ref={ref} aria-labelledby={`${id}-title`} className="flex min-w-0 scroll-mt-24 flex-col gap-4">
      <div>
        <h2 id={`${id}-title`} className="text-[17px] font-semibold tracking-[-0.01em]">
          {title}
        </h2>
        {lead && <p className="mt-1 max-w-[60ch] text-pretty text-muted-foreground">{lead}</p>}
      </div>
      {children}
    </section>
  );
}

const clock = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null);
const andList = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** How Mera News reads the news, in plain words. With no AI service it reads nothing on its own, so "paused" would mislead. */
export function readingLine(s: Status, own: boolean): string {
  if (!s.ai && own) return 'Mera News reads your sources every 30 minutes.';
  if (!s.ai) return 'Your assistant fetches the news when you ask, or when your digest runs.';
  if (s.reading !== 'on') return 'Reading is paused. Your profile can still change while it is paused.';
  if (s.readingNow) return 'Mera News is reading the news now.';
  const next = clock(s.nextReadAt);
  return `Mera News reads the news every ${s.everyMinutes} minutes.${next ? ` The next read is at ${next}.` : ''}`;
}

export function PodSection({ status }: { status: Status }) {
  const own = useOwnSources();
  // Fixes addressed to the assistant are for it to act on, not for this page.
  const problems = status.problems.filter((p) => p.who === 'person');
  const here = 'this computer';
  return (
    <Section id="pod" title={`Mera News on ${here}`} lead={`Mera Labs keeps no copy of your profile. It stays on ${here}${status.ai ? ', and your AI service sees your facts to make topics and picks' : ''}.`}>
      <dl className="grid grid-cols-[minmax(96px,auto)_1fr] gap-x-6 gap-y-3">
        <dt className="text-muted-foreground">Reading</dt>
        <dd>{readingLine(status, own)}</dd>
        {status.ai && status.lastRunAt && (
          <>
            <dt className="text-muted-foreground">Last read</dt>
            <dd className="tabular-nums">{clock(status.lastRunAt)}</dd>
          </>
        )}
        <dt className="text-muted-foreground">News from</dt>
        <dd>{own ? 'Your own sources' : status.dataServer.host}</dd>
        {problems.length > 0 && (
          <>
            <dt className="text-muted-foreground">To fix</dt>
            <dd>
              <ul className="flex flex-col gap-1.5">
                {problems.map((p) => (
                  <li key={p.code}>{p.fix}</li>
                ))}
              </ul>
            </dd>
          </>
        )}
      </dl>
    </Section>
  );
}

interface Digest {
  times: string[];
  everyMinutes: number | null;
  assistant: boolean;
}

/** When the assistant shows the person their news: times of day, every so many minutes, or both. */
export function DigestSection() {
  const get = useApi();
  const post = usePost();
  const [saved, setSaved] = useState<Digest | null>(null);
  const [times, setTimes] = useState<string[]>([]);
  const [every, setEvery] = useState('');
  const [adding, setAdding] = useState('08:00');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const take = (d: Digest) => {
    setSaved(d);
    setTimes(d.times);
    setEvery(d.everyMinutes ? String(d.everyMinutes) : '');
  };
  useEffect(() => {
    get<Digest>('/api/digest/').then(take, (e) => setError(asError(e)));
  }, [get]);

  const lead = 'When your assistant shows you the news picked for you. Two or three times a day suits most people.';
  if (!saved) {
    return (
      <Section id="digest" title="Your digest" lead={lead}>
        {error ? <Problem error={error} /> : <div aria-hidden className="h-9 w-48 animate-pulse rounded-full bg-muted" />}
      </Section>
    );
  }
  if (!saved.assistant) {
    return (
      <Section id="digest" title="Your digest" lead="Your assistant shows your digest. Add the Mera News plugin to your AI app to get one.">
        {null}
      </Section>
    );
  }

  const add = (e: FormEvent) => {
    e.preventDefault();
    if (/^\d\d:\d\d$/.test(adding) && !times.includes(adding)) setTimes([...times, adding].sort());
    setDone(null);
  };
  const minutes = every.trim() ? Number(every) : null;
  const badEvery = minutes !== null && !(Number.isInteger(minutes) && minutes >= 1 && minutes <= 10080);
  const changed = times.join() !== saved.times.join() || minutes !== saved.everyMinutes;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const d = await post<Digest>('/api/digest/', { times, everyMinutes: minutes });
      take(d);
      const when = [d.times.length ? `at ${andList(d.times)}` : '', d.everyMinutes ? `every ${d.everyMinutes} minutes` : ''].filter(Boolean).join(' and ');
      setDone(
        when
          ? `Your news will come ${when}. If your AI app is closed then, it comes when you next open it. If your assistant can schedule tasks, ask it to set one up for these times.`
          : 'No digest is set. Your assistant shows your news when you ask.',
      );
    } catch (e) {
      setError(asError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section id="digest" title="Your digest" lead={lead}>
      <div className="flex flex-col gap-1.5">
        <span id="digest-times" className="text-[12px] text-muted-foreground">
          Times of day
        </span>
        {times.length ? (
          <ul aria-labelledby="digest-times" className="flex flex-wrap gap-1.5">
            {times.map((t) => (
              <li key={t} className="inline-flex h-8 items-center gap-0.5 rounded-full border border-primary/70 pr-1 pl-3 text-[13px] text-accent-foreground tabular-nums max-md:h-11 max-md:pl-4 max-md:text-[15px]">
                {t}
                <button
                  type="button"
                  aria-label={`Remove ${t}`}
                  onClick={() => (setTimes(times.filter((x) => x !== t)), setDone(null))}
                  className="flex size-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground max-md:size-11"
                >
                  <X aria-hidden className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-muted-foreground">No times yet.</p>
        )}
        <form onSubmit={add} className="mt-1 flex items-center gap-2">
          <label htmlFor="digest-add" className="sr-only">
            A time to add
          </label>
          <Input id="digest-add" type="time" required value={adding} onChange={(e) => setAdding(e.target.value)} className="w-[120px] tabular-nums" />
          <Button type="submit" size="sm" variant="outline" disabled={times.length >= 48}>
            Add time
          </Button>
        </form>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="digest-every">Every so many minutes, as well or instead</Label>
        <div className="flex items-center gap-2">
          <Input
            id="digest-every"
            type="number"
            inputMode="numeric"
            min={1}
            max={10080}
            placeholder="Off"
            value={every}
            aria-invalid={badEvery}
            aria-describedby={badEvery ? 'digest-every-bad' : undefined}
            onChange={(e) => (setEvery(e.target.value), setDone(null))}
            className="w-[120px] tabular-nums aria-invalid:border-red-500"
          />
          <span className="text-[13px] text-muted-foreground">minutes</span>
        </div>
        {badEvery && (
          <p id="digest-every-bad" className="text-[12px]">
            Use a whole number from 1 to 10080, or leave it empty.
          </p>
        )}
      </div>
      <div className="flex flex-col items-start gap-2">
        <Button onClick={() => void save()} disabled={!changed || badEvery || busy}>
          {busy ? 'Saving' : 'Save schedule'}
        </Button>
        <Problem error={error} />
        {done && (
          <p role="status" className="max-w-[60ch] text-[13px] text-muted-foreground">
            {done}
          </p>
        )}
      </div>
    </Section>
  );
}

/** The person's own AI service. The key goes to the pod's secrets and is never shown again. Set on this computer only. */
export function AiServiceSection({ status, onSaved, ready = true }: { status: Status; onSaved: () => void; ready?: boolean }) {
  const ai = status.ai;
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [jump, setJump] = useState(0);
  const [teach, setTeach] = useState(false);
  const section = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  // "Add an AI service" links land here as #ai: once the page around it has loaded, so the card stays where it was scrolled to.
  useEffect(() => {
    if (!ready) return;
    const go = () => {
      if (location.hash !== '#ai') return;
      setOpen(true);
      setJump((n) => n + 1);
    };
    go();
    window.addEventListener('hashchange', go);
    return () => window.removeEventListener('hashchange', go);
  }, [ready]);
  useEffect(() => {
    if (jump) section.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [jump]);
  // Closing the form (saved or cancelled) unmounts the focused control: give focus back to the button that opened it.
  useEffect(() => {
    if (!open && wasOpen.current) toggle.current?.focus();
    wasOpen.current = open;
  }, [open]);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(null), 8000);
    return () => clearTimeout(t);
  }, [saved]);

  const done = (line = 'Saved and working.') => {
    setOpen(false);
    setSaved(line);
    onSaved();
  };

  return (
    <Section
      id="ai"
      ref={section}
      title="AI service"
      lead={ai ? 'Mera News makes topics and picks with it while Mera News is running, without waiting for your assistant.' : 'None. Your assistant picks for you when you ask. Add an AI service to have Mera News pick while you are away.'}
    >
      {ai && !open && (
        <div className="flex flex-col gap-1">
          <p className="break-words">
            {ai.model === ai.relevanceModel ? (
              <>
                <span className="font-medium">{ai.model}</span> for chat and relevance
              </>
            ) : (
              <>
                <span className="font-medium">{ai.model}</span> for chat, <span className="font-medium">{ai.relevanceModel}</span> for relevance
              </>
            )}
            <span className="text-muted-foreground">, at {ai.host}</span>
          </p>
          {!ai.reasons && <p className="text-[13px] text-muted-foreground">No reason is written for each story.</p>}
        </div>
      )}
      {saved && (
        <p role="status" className="flex items-center gap-1.5 text-[13px] font-medium text-accent-foreground">
          <Check aria-hidden className="size-4" />
          {saved}
        </p>
      )}
      {teach ? (
        <AiTeach
          onDone={() => (setTeach(false), done())}
          onSkip={() => setTeach(false)}
          onConnected={() => (setTeach(false), done('Connected. Start a new session in your AI app and ask it for your news.'))}
        />
      ) : open ? (
        <AiForm ai={ai} focus={jump > 0} onDone={() => done()} onCancel={() => setOpen(false)} />
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button ref={toggle} variant="outline" onClick={() => (setOpen(true), setSaved(null))}>
            {ai ? 'Change' : 'Add an AI service'}
          </Button>
          <Button variant="ghost" onClick={() => (setTeach(true), setSaved(null))}>
            Set up an AI step by step
          </Button>
        </div>
      )}
    </Section>
  );
}

const APPEARANCE: { value: Appearance; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/** Light, dark or the device's own setting, kept in this browser only. */
export function AppearanceSection() {
  const [value, setValue] = useState<Appearance>(currentAppearance);
  const choose = (a: Appearance) => {
    setAppearance(a);
    setValue(a);
  };
  return (
    <Section id="appearance" title="Appearance" lead="Match your device, or always use light or dark. This browser remembers your choice.">
      <ToggleGroup aria-label="Appearance" value={[value]} onValueChange={(v: unknown[]) => typeof v[0] === 'string' && choose(v[0] as Appearance)}>
        {APPEARANCE.map((a) => (
          <ToggleGroupItem key={a.value} value={a.value}>
            {a.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </Section>
  );
}

const GUIDE = 'https://github.com/Mera-News/mera-news-pod/blob/main/docs/self-hosting.md#keep-it-running';

interface KeepRunningState {
  /** Installed with the one command: its own login entry, and an icon to open it. */
  app?: boolean;
  available: 'yes' | 'not_mac' | 'not_bundled' | 'other_agent' | 'no_systemd';
  on: boolean;
  /** On, but naming a Node.js that was removed, so macOS cannot start it. */
  broken?: boolean;
  node?: { path: string; version: string } | null;
  oldNode?: string | null;
  minNode?: string;
  install?: string | null;
  download?: string;
  copiesKey?: boolean;
  log?: string;
}

/** Keep the pod going after the AI app quits, through a macOS login item that runs the same Mera News. */
export function KeepRunningSection() {
  const get = useApi();
  const post = usePost();
  const [state, setState] = useState<KeepRunningState | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const load = () => get<KeepRunningState>('/api/keep-running/').then(setState, (e) => setError(asError(e)));
  useEffect(() => void load(), [get]);

  const set = async (on: boolean) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      setState(await post<KeepRunningState>('/api/keep-running/', { on }));
      setDone(
        on
          ? 'Done. Mera News takes over within a minute after you quit your AI app, and starts again when you log in.'
          : 'Done. If Mera News was running on its own, it stops in a few seconds, and starts again the next time you open your AI app.',
      );
    } catch (e) {
      setError(asError(e));
    } finally {
      setBusy(false);
    }
  };

  if (state?.app) {
    const name = 'Start when my computer starts';
    const why =
      state.available === 'no_systemd'
        ? 'This computer has no systemd user session, so Mera News cannot start by itself when you log in.'
        : state.available === 'other_agent'
          ? 'A login item you set up yourself already uses the name Mera News needs, so Mera News leaves it as it is.'
          : 'Mera News runs until you stop it or restart your computer. Open it again from its icon.';
    return (
      <Section id="keep-running" title={name} lead={why}>
        {state.available === 'yes' ? (
          <div className="flex flex-col items-start gap-2">
            {state.on && <p>On. Mera News starts when you log in to this computer.</p>}
            <Button variant={state.on ? 'outline' : 'default'} disabled={busy} onClick={() => void set(!state.on)}>
              {busy ? 'Saving' : state.on ? 'Turn off' : name}
            </Button>
            <Problem error={error} />
          </div>
        ) : null}
      </Section>
    );
  }

  const title = 'Keep Mera News running';
  const lead = 'Mera News runs while your AI app is open. Keep it running to have it read the news after you quit the app, while this Mac is awake.';
  if (!state) {
    return (
      <Section id="keep-running" title={title} lead={lead}>
        {error ? <Problem error={error} /> : <div aria-hidden className="h-9 w-48 animate-pulse rounded-full bg-muted" />}
      </Section>
    );
  }
  if (state.available === 'not_mac') {
    return (
      <Section id="keep-running" title={title} lead="Mera News can keep running on its own on macOS only, for now. On this computer, it runs while your AI app is open.">
        {null}
      </Section>
    );
  }
  if (state.available === 'other_agent') {
    return (
      <Section
        id="keep-running"
        title={title}
        lead="A login item you set up yourself already starts a Mera News pod on this Mac (news.mera.pod in your LaunchAgents folder). Mera News leaves it as it is."
      >
        {null}
      </Section>
    );
  }
  if (state.available === 'not_bundled') {
    return (
      <Section
        id="keep-running"
        title={title}
        lead={
          <>
            This pod runs for as long as you keep it running. To start it when you log in, see{' '}
            <a href={GUIDE} target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-2">
              Keep it running
            </a>{' '}
            in the pod&apos;s self-hosting guide.
          </>
        }
      >
        {null}
      </Section>
    );
  }
  if (!state.on && !state.node) {
    return (
      <Section id="keep-running" title={title} lead={lead}>
        <p className="max-w-[60ch] text-pretty">
          {state.oldNode
            ? `This needs Node.js ${state.minNode} or newer, and this Mac has Node.js ${state.oldNode}.`
            : `This needs Node.js ${state.minNode} or newer, and none was found on this Mac.`}{' '}
          Mera News does not install it for you.
        </p>
        {state.install ? (
          <div className="flex flex-col gap-2">
            <p className="text-[13px] text-muted-foreground">To install it with Homebrew, run this in Terminal:</p>
            <Command text={state.install} />
          </div>
        ) : (
          <p className="text-[13px] text-muted-foreground">
            Get the macOS installer from{' '}
            <a href={state.download} target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-2">
              nodejs.org
            </a>
            .
          </p>
        )}
        <Button variant="outline" className="self-start" onClick={() => void load()}>
          Check again
        </Button>
        <Problem error={error} />
      </Section>
    );
  }
  return (
    <Section id="keep-running" title={title} lead={lead}>
      {state.on ? (
        <dl className="grid grid-cols-[minmax(96px,auto)_1fr] gap-x-6 gap-y-3">
          <dt className="text-muted-foreground">Status</dt>
          <dd>
            {state.broken
              ? `Not running. The Node.js it used was removed from this Mac.${state.node ? '' : ` Install Node.js ${state.minNode} or newer, then reload this page.`}`
              : 'On. Mera News starts when you log in to this Mac.'}
          </dd>
          <dt className="text-muted-foreground">Log</dt>
          <dd className="min-w-0 text-[13px] break-all">{state.log}</dd>
        </dl>
      ) : (
        state.copiesKey && (
          <p className="max-w-[60ch] text-[13px] text-muted-foreground">
            Your news key is saved in secrets.json in the Mera News folder, readable by you only, so Mera News can start without your AI app.
          </p>
        )
      )}
      <div className="flex flex-col items-start gap-2">
        {state.broken && state.node && (
          <Button disabled={busy} onClick={() => void set(true)}>
            {busy ? 'Saving' : `Start it with Node.js ${state.node.version}`}
          </Button>
        )}
        <Button variant={state.on ? 'outline' : 'default'} disabled={busy} onClick={() => void set(!state.on)}>
          {busy ? 'Saving' : state.on ? 'Stop keeping it running' : 'Keep Mera News running'}
        </Button>
        <Problem error={error} />
        {done && (
          <p role="status" className="max-w-[60ch] text-[13px] text-muted-foreground">
            {done}
          </p>
        )}
      </div>
    </Section>
  );
}

/** Open tabs outlive a restart, so this is the way to sign every one out, this tab too. */
export function SignOutSection() {
  const post = usePost();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const get = useApi();
  const [app, setApp] = useState(false);
  useEffect(() => void get<KeepRunningState>('/api/keep-running/').then((s) => setApp(Boolean(s.app)), () => undefined), [get]);
  const signOut = async () => {
    setBusy(true);
    setError(null);
    try {
      await post('/api/sign-out/', {});
      // The pod no longer knows this tab: reloading shows the page that asks for a new link.
      location.reload();
    } catch (e) {
      setError(asError(e));
      setBusy(false);
    }
  };
  return (
    <Section id="sign-out" title="Sign out" lead={`Tabs stay signed in when Mera News restarts. Sign out every tab on this computer, this one too. To open Mera News again, ${app ? 'use its icon' : 'ask your assistant'}.`}>
      <Button variant="outline" className="self-start" disabled={busy} onClick={() => void signOut()}>
        {busy ? 'Signing out' : 'Sign out every tab'}
      </Button>
      <Problem error={error} />
    </Section>
  );
}
