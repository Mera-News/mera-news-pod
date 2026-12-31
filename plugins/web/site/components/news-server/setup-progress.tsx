'use client';

// The work: download, restart, publications, search model, first fetch. What to do next is asked of
// `nextMove` again after every step, so a reload or the restart in the middle goes on by itself.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { EmptyScene } from '@/components/glyphs/empty-scene';
import { LightSwitch } from '@/components/glyphs/mera-mark';
import { StateGlyph } from '@/components/glyphs/state-glyph';
import { DownloadRing } from '@/components/motion/download-ring';
import { FeedWall } from '@/components/motion/feed-wall';
import { HexRing } from '@/components/motion/hex-ring';
import { SetupDone } from '@/components/motion/setup';
import { ApiError, usePost, useRestarting } from '@/components/session';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import type { NewsServerView, PublicationList, Reads, RestartReply, SourcesReply, Writes } from '@/lib/api';
import { useRead } from '@/lib/api';
import { feedReason } from '@/lib/feed-reason';
import { number } from '@/lib/format';
import { t } from '@/lib/i18n';
import { megabytes } from '@/lib/news-cost';
import { nextMove, saveDraft, type Draft, type Move } from '@/lib/news-setup';
import { cn } from '@/lib/utils';
import { LONG_LIST } from './screen-data';
import { asError, Footer, Problem, Screen } from './setup-parts';

const k = 'web.newsServer.progress';
const CHUNK = 500;
const LOST_MS = 30_000;

export interface ProgressProps {
  draft: Draft;
  /** Changes the kept choices, while the reader is still here. */
  onNote: (patch: Partial<Draft>) => void;
  list: PublicationList;
  source: Reads['/api/news-source/'] | null;
  server: Reads['/api/news-server/'] | null;
  reload: () => Promise<unknown>;
  /** Setup may go on: nothing needs this page any more. */
  onContinue: () => void;
  onMera: () => void;
  /** Back to the last look. */
  onBack: () => void;
  /** Back to choosing publications. */
  onWhich: () => void;
}

/** A screen reader hears the stage at most once in 5 s. */
function useSpoken(text: string) {
  const [said, setSaid] = useState('');
  const at = useRef(0);
  useEffect(() => {
    const timer = setTimeout(
      () => {
        at.current = Date.now();
        setSaid(text);
      },
      Math.max(0, at.current + 5000 - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [text]);
  return said;
}

interface Stage {
  picture: ReactNode;
  title: string;
  line?: string;
  /** Work with nothing to count: a small ring turns before the title. */
  spin?: boolean;
}

const PICTURE = 132;
const full = <DownloadRing size={PICTURE} value={1} />;
const ring = (done: number | null, of: number | null) => (of && done !== null && done < of ? { picture: <DownloadRing size={PICTURE} value={done / of} /> } : { picture: full, spin: true });
const ofMb = (a: number, b: number) => t(`${k}.of`, { a: number(megabytes(a)), b: number(megabytes(b)) });

function stageOf(server: NewsServerView | null, sources: SourcesReply | null, adding: { done: number; total: number } | null, now: number): Stage {
  if (!server || server.state === 'not_downloaded' || server.state === 'downloading') {
    const done = server?.doneBytes ?? 0;
    return { picture: <DownloadRing size={PICTURE} value={server?.bytes ? done / server.bytes : 0} />, title: t(`${k}.downloading`), line: server?.bytes ? ofMb(done, server.bytes) : undefined };
  }
  if (server.state !== 'downloaded') return { picture: full, spin: true, title: t(`${k}.installing`) };
  if (adding)
    return {
      picture: <LightSwitch size={PICTURE} on />,
      title: t(`${k}.adding`),
      line: adding.total > CHUNK ? t(`${k}.addingOf`, { a: number(adding.done), b: number(adding.total) }) : undefined,
    };
  if (server.running !== 'ready' || !sources) return { picture: <LightSwitch size={PICTURE} on play />, title: t(`${k}.starting`) };
  const { model, ingest } = sources.status;
  if (model.state !== 'ready' && !ingest?.feedsDone) {
    if (model.state === 'downloading')
      return { ...ring(model.doneBytes, model.totalBytes), title: t(`${k}.model`), line: model.doneBytes !== null && model.totalBytes !== null ? ofMb(model.doneBytes, model.totalBytes) : undefined };
    return { picture: full, spin: true, title: t(`${k}.loading`) };
  }
  const feeds = sources.feeds.map((f) => {
    const fresh = !ingest || (f.lastFetchAt ?? '') >= ingest.startedAt;
    return { id: f.id, state: !fresh || f.status === 'not_fetched' ? ('waiting' as const) : f.status === 'ok' ? ('fetched' as const) : ('failed' as const) };
  });
  let line: string | undefined;
  if (ingest) {
    line = t(`${k}.fetched`, { a: number(ingest.feedsDone), b: number(ingest.feedsTotal), n: number(ingest.articlesNew) });
    const spent = now - Date.parse(ingest.startedAt);
    if (spent > 30_000 && ingest.feedsDone >= 10 && ingest.feedsDone < ingest.feedsTotal) {
      const left = Math.max(1, Math.round(((spent / ingest.feedsDone) * (ingest.feedsTotal - ingest.feedsDone)) / 60_000));
      line = `${line}, ${t(`${k}.left`, { count: left, n: left })}`;
    }
  }
  return { picture: <FeedWall feeds={feeds} className="mx-auto max-w-[400px]" />, title: t(`${k}.fetching`), line };
}

type RowState = 'done' | 'now' | 'waiting';
function StepRow({ label, state, size, end }: { label: string; state: RowState; size?: number | null; end?: ReactNode }) {
  return (
    <li className={cn('flex min-h-10 items-center gap-3', state === 'waiting' && 'text-ink-3')}>
      <span className="inline-flex w-5 justify-center">
        {state === 'done' && <Icon name="check" size={18} className="text-positive" />}
        {state === 'now' && <StateGlyph kind="tray" size={20} moving />}
        {state === 'waiting' && <span aria-hidden className="size-2 rounded-full border border-ink-3" />}
      </span>
      <span className="min-w-0 flex-1">
        {label}
        {state !== 'waiting' && <span className="sr-only">, {t(`${k}.${state}`)}</span>}
      </span>
      {state === 'done' && size ? <span className="text-small text-ink-2">{t(`${k}.size`, { mb: number(megabytes(size)) })}</span> : null}
      {end}
    </li>
  );
}

export function ProgressScreen({ draft, onNote, list, source, server, reload, onContinue, onMera, onBack, onWhich }: ProgressProps): ReactNode {
  const post = usePost();
  const restarting = useRestarting();
  const view = server?.supervised ? server : null;
  const read = useRead<SourcesReply>(source?.kind === 'own' && view?.running === 'ready' ? '/api/sources/' : null);
  const sources = read.data;
  const [now, setNow] = useState(() => Date.now());
  const next: Move | null = view && source ? nextMove(draft, view, source, sources, list) : null;
  // A fetch that was asked for starts a moment after the model is ready. Asked again only when it does not:
  // a second request would fetch everything twice.
  const lostSince = useRef<number | null>(null);
  if (next?.do !== 'fetch' || !draft.asked) lostSince.current = null;
  else lostSince.current ??= now;
  const move: Move | null = lostSince.current !== null && now - lostSince.current < LOST_MS ? { do: 'wait' } : next;

  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<{ done: number; total: number } | null>(null);
  const [problem, setProblem] = useState<{ of: Move['do']; error: ApiError } | null>(null);
  const inFlight = useRef(false);
  const stopped = useRef(false);
  const startingSince = useRef<number | null>(null);

  const reloadSources = read.reload;
  const refresh = useCallback(() => Promise.all([reload(), reloadSources()]), [reload, reloadSources]);
  const asking = useRef(false);
  const long = (sources?.feeds.length ?? 0) > LONG_LIST;
  // In a hidden tab too: the next step starts from here.
  useEffect(() => {
    const timer = setInterval(
      () => {
        setNow(Date.now());
        if (asking.current) return;
        asking.current = true;
        void refresh().finally(() => (asking.current = false));
      },
      long ? 15_000 : 1000,
    );
    return () => clearInterval(timer);
  }, [refresh, long]);

  if (view?.running !== 'starting') startingSince.current = null;
  else startingSince.current ??= now;
  const slow = startingSince.current !== null && now - startingSince.current > 40_000;

  /** One change to the pod, then what is true is read again. */
  const run = async (of: Move['do'], work: () => Promise<unknown>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (e) {
      setProblem({ of, error: asError(e) });
    }
    await refresh();
    inFlight.current = false;
    setBusy(false);
    setAdding(null);
  };

  const sendAddresses = async (addresses: string[]) => {
    setAdding({ done: 0, total: addresses.length });
    const failed = [...(draft.failed ?? [])];
    for (const address of addresses) {
      try {
        await post('/api/sources/add/', { address, first: true });
      } catch (e) {
        failed.push({ address, message: asError(e).message });
      }
    }
    onNote({ failed, sent: [...(draft.sent ?? []), ...addresses] });
  };

  const switchSource = async () => {
    const r = await post<RestartReply>('/api/news-source/', { kind: 'own' });
    if (r.restart === 'manual') throw new ApiError(t('web.newsServer.key.manual'), '');
    restarting();
  };

  useEffect(() => {
    if (!move || busy || problem || stopped.current) return;
    if (move.do === 'download') void run(move.do, () => post('/api/news-server/download/', {}));
    else if (move.do === 'schedule') void run(move.do, () => post('/api/news-server/settings/', { everyMinutes: draft.everyMinutes }));
    else if (move.do === 'switch') void run(move.do, switchSource);
    else if (move.do === 'load')
      void run(move.do, async () => {
        const rows = move.rows;
        for (let at = 0; at < rows.length; at += CHUNK) {
          setAdding({ done: at, total: rows.length });
          await post<Writes['/api/sources/change/'][1]>('/api/sources/change/', { list: list.id!, add: rows.slice(at, at + CHUNK) });
        }
        const pasted = draft.selection.way === 'myself' ? draft.selection.addresses.filter((a) => !draft.sent?.includes(a) && !sources?.feeds.some((f) => f.url === a)) : [];
        if (pasted.length) await sendAddresses(pasted);
        // One pass only: a server that keeps an address in another form must not be sent it for ever.
        onNote({ loaded: true });
      });
    else if (move.do === 'addresses') void run(move.do, () => sendAddresses(move.addresses));
    else if (move.do === 'fetch')
      void run(move.do, async () => {
        await post('/api/sources/fetch/', { first: true });
        lostSince.current = null;
        onNote({ asked: true });
      });
    else if (move.do === 'stuck' && (move.code === 'list_changed' || (move.code === 'no_publications' && !draft.failed?.length))) onWhich();
    // Only a new move, or the end of the last one, starts another.
  }, [move?.do, move?.do === 'stuck' && move.code, busy, problem]); // eslint-disable-line react-hooks/exhaustive-deps

  // Once the publications are in the running server, nothing needs this page.
  const [mayGoOn, setMayGoOn] = useState(false);
  if (!mayGoOn && move && (move.do === 'fetch' || move.do === 'wait' || move.do === 'done') && view?.running === 'ready' && !view.doing && sources?.feeds.length) setMayGoOn(true);
  // From here a return to this page must not add back what was removed meanwhile.
  useEffect(() => {
    if (mayGoOn) onNote({ loaded: true });
  }, [mayGoOn, onNote]);

  const stage = stageOf(view, sources, adding, now);
  const spoken = useSpoken([stage.title, stage.line].filter(Boolean).join('. '));
  const failed = draft.failed ?? [];
  const feeds = sources?.feeds ?? [];
  const okFeeds = feeds.filter((f) => f.status === 'ok').length;
  const allFailed = move?.do === 'done' && feeds.length > 0 && okFeeds === 0;
  const offline = allFailed && feeds.every((f) => feedReason(f.status, f.reason, false) === t('web.newsServer.reason.noAnswer'));
  const fetchAgain = () => void run('fetch', () => post('/api/sources/fetch/', {}));

  const useMera = (
    <Button variant="outline" onClick={onMera}>
      {t('web.newsServer.cost.useMera')}
    </Button>
  );
  const retry = (go: () => void, label = t('common.tryAgain')) => (
    <Button busy={busy} onClick={go}>
      {label}
    </Button>
  );

  let fault: { picture: ReactNode; title: string; next?: string | null; actions: ReactNode } | null = null;
  if (problem) {
    fault = {
      picture: <EmptyScene kind="failed" size={96} />,
      title: problem.error.message,
      next: problem.error.next,
      actions: (
        <>
          {retry(() => setProblem(null))}
          <Button variant="text" onClick={onBack}>
            {t('common.back')}
          </Button>
        </>
      ),
    };
  } else if (view?.state === 'not_downloaded' && view.error) {
    fault = {
      picture: <DownloadRing value={view.bytes ? view.doneBytes / view.bytes : 0} failed />,
      title: view.error.message,
      next: view.error.next,
      actions: (
        <>
          {retry(() => void run('download', () => post('/api/news-server/download/', {})))}
          {useMera}
        </>
      ),
    };
  } else if (move?.do === 'stuck' && (move.code === 'stopped' || move.code === 'news_server_unsupported')) {
    fault = {
      picture: <EmptyScene kind="failed" size={96} />,
      title: move.code === 'stopped' ? t(`${k}.stopped`) : t('web.newsServer.choice.intel'),
      next: move.message,
      actions: (
        <>
          {move.code === 'stopped' && retry(() => void run('wait', () => post('/api/news-server/restart/', {})), t(`${k}.restartIt`))}
          {useMera}
        </>
      ),
    };
  } else if (move?.do === 'stuck' && move.code === 'model') {
    fault = { picture: <EmptyScene kind="failed" size={96} />, title: t(`${k}.modelFailed`), actions: retry(fetchAgain) };
  } else if (allFailed) {
    fault = {
      picture: <EmptyScene kind="failed" size={96} />,
      title: t(offline ? `${k}.offline` : `${k}.allFailed`, { n: number(feeds.length) }),
      actions: (
        <>
          {retry(fetchAgain)}
          {!offline && (
            // shortcut: what failed stays in the server and is removed on the News server screen.
            <Button variant="outline" onClick={onWhich}>
              {t(`${k}.chooseOthers`)}
            </Button>
          )}
          <Button variant="text" onClick={onContinue}>
            {t('web.newsServer.continue')}
          </Button>
        </>
      ),
    };
  }

  const done = move?.do === 'done' && !allFailed && !problem;
  // Nothing is left to do, so a later visit must not start these choices again.
  useEffect(() => {
    if (done) saveDraft(null);
  }, [done]);

  const serverDone = view?.state === 'downloaded' && view.running === 'ready';
  const modelDone = sources?.status.model.state === 'ready';
  const state = (ready: boolean | undefined, current: boolean): RowState => (ready ? 'done' : current ? 'now' : 'waiting');

  return (
    <Screen short title="" width="max-w-[640px]">
      <p role="status" className="sr-only">
        {done ? t(`${k}.ready`) : spoken}
      </p>
      <div className="flex flex-col items-center gap-3 text-center">
        {done ? (
          <>
            <SetupDone title={t(`${k}.ready`)} />
            <p>
              {t(`${k}.readyLine`, { n: number(sources!.status.articles), p: number(okFeeds) })}
              {feeds.length - okFeeds > 0 && ` ${t(`${k}.failedCount`, { n: number(feeds.length - okFeeds) })}`}
            </p>
            <p className="text-small text-ink-2">{t(`${k}.see`)}</p>
          </>
        ) : fault ? (
          <>
            {fault.picture}
            <h3 role="alert" className="text-title">
              {fault.title}
            </h3>
            {fault.next && <p className="text-small break-words text-ink-2">{fault.next}</p>}
            <div className="flex flex-wrap justify-center gap-2">{fault.actions}</div>
          </>
        ) : (
          <>
            {stage.picture}
            <h3 className="flex items-center justify-center gap-2 text-page">
              {stage.spin && <HexRing size={16} label="" />}
              {stage.title}
            </h3>
            {stage.line && <p className="text-ink-2 tabular-nums">{stage.line}</p>}
            {slow && (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <p>{t(`${k}.slow`)}</p>
                <Button variant="outline" size="sm" busy={busy} onClick={() => void run('wait', () => post('/api/news-server/restart/', {}))}>
                  {t(`${k}.restartIt`)}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
      {!done && (
        <ul className="pt-2">
          <StepRow
            label={t(`${k}.rowServer`)}
            state={state(serverDone, true)}
            size={view?.bytes}
            end={
              view?.state === 'downloading' && (
                <Button
                  variant="text"
                  size="sm"
                  onClick={() => {
                    stopped.current = true;
                    void post('/api/news-server/cancel/', {}).then(onBack, (e) => {
                      stopped.current = false;
                      setProblem({ of: 'download', error: asError(e) });
                    });
                  }}
                >
                  {t(`${k}.cancel`)}
                </Button>
              )
            }
          />
          <StepRow label={t(`${k}.rowModel`)} state={state(modelDone, !!serverDone)} size={view?.modelBytes} />
          <StepRow label={t(`${k}.rowFetch`)} state={state(move?.do === 'done', !!modelDone)} />
        </ul>
      )}
      {failed.length > 0 && (
        <ul className="flex flex-col gap-2 text-small">
          {failed.map((f) => (
            <li key={f.address} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span role="alert" className="min-w-0 flex-1 basis-60 break-all">
                {t(`${k}.addressFailed`, { address: f.address, sentence: f.message })}
              </span>
              <Button variant="text" size="sm" onClick={onWhich}>
                {t(`${k}.edit`)}
              </Button>
              <Button
                variant="text"
                size="sm"
                onClick={() =>
                  onNote({ failed: failed.filter((x) => x !== f), selection: { ...draft.selection, addresses: draft.selection.addresses.filter((a) => a !== f.address) } })
                }
              >
                {t(`${k}.leave`)}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Problem error={mayGoOn ? null : read.error} />
      {done ? (
        <Button className="mt-auto self-center md:mt-6" onClick={onContinue}>
          {t('web.newsServer.continue')}
        </Button>
      ) : mayGoOn ? (
        <Footer above={<p className="text-small text-ink-2">{t(`${k}.goesOn`)}</p>}>
          <Button onClick={onContinue}>{t('web.newsServer.continue')}</Button>
        </Footer>
      ) : (
        !fault && (
          <div className="mt-auto flex flex-col gap-1 py-4 text-small text-ink-2 md:mt-0">
            <p>{t(`${k}.restartOnce`)}</p>
            <p className="break-words">{t(`${k}.close`, { address: typeof location === 'undefined' ? '' : location.host })}</p>
          </div>
        )
      )}
    </Screen>
  );
}
