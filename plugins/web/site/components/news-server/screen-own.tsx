'use client';

// The News server screen of the news server on this computer.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { EmptyScene } from '@/components/glyphs/empty-scene';
import { LightSwitch, MeraMark } from '@/components/glyphs/mera-mark';
import { DownloadRing } from '@/components/motion/download-ring';
import { FeedWall } from '@/components/motion/feed-wall';
import { HexRing } from '@/components/motion/hex-ring';
import { Button } from '@/components/ui/button';
import { confirm } from '@/components/ui/confirm';
import { Menu, MenuItem } from '@/components/ui/menu';
import { Row, RowGroup, SwitchRow } from '@/components/ui/row-group';
import { useAddress } from '@/lib/address';
import { useRead, type NewsHealth, type NewsServerView, type Reads, type SourcesReply } from '@/lib/api';
import { number } from '@/lib/format';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';
import { costOf, megabytes, type Cost } from '@/lib/news-cost';
import { newsState, shownProblems } from '@/lib/news-state';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { IntervalMenu } from './interval';
import { ActError, ArrowLine, Problems, State, useAct, type ProblemAction } from './screen-parts';
import { ago, clock, duration, every, problemText, size, took } from './screen-words';

const S = 'web.newsServer.screen';
const SLOW_START_MS = 40_000;
const EXPECTED = ['firstNews', 'firstAll', 'eachFetch', 'internet', 'disk', 'diskGrows', 'memory'] as const satisfies readonly (keyof Cost)[];

/** The hours of the last day as bars; pointer, focus and arrow keys name one. */
function DayChart({ day }: { day: { from: string; articles: number }[] }) {
  const [at, setAt] = useState<number | null>(null);
  const most = Math.max(1, ...day.map((h) => h.articles));
  const line = (h: (typeof day)[number]) => t(`${S}.hourLine`, { hour: clock(h.from), count: h.articles });
  return (
    <div>
      <div
        role="group"
        tabIndex={0}
        aria-label={t(`${S}.chart`)}
        onFocus={() => setAt((i) => i ?? day.length - 1)}
        onBlur={() => setAt(null)}
        onPointerLeave={() => setAt(null)}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          setAt((i) => Math.max(0, Math.min(day.length - 1, (i ?? day.length) + step)));
        }}
        dir="ltr"
        className="flex h-[73px] items-end gap-0.5 border-b border-line"
      >
        {day.map((h, i) => (
          <span key={h.from} aria-hidden onPointerEnter={() => setAt(i)} className="flex h-full min-w-0 flex-1 items-end">
            <span className={cn('w-full', i === at || i === day.length - 1 ? 'bg-ink' : 'bg-ink-3')} style={{ height: `${(100 * h.articles) / most}%` }} />
          </span>
        ))}
      </div>
      <div aria-hidden dir="ltr" className="flex justify-between pt-1 text-caption text-ink-3 tabular-nums">
        {day.filter((_, i) => i % 6 === 0).map((h) => <span key={h.from}>{clock(h.from)}</span>)}
      </div>
      <p aria-live="polite" className="min-h-5 text-caption text-ink-2 tabular-nums">
        {at !== null && line(day[at]!)}
      </p>
      <table className="sr-only">
        <thead>
          <tr>
            <th>{t(`${S}.hour`)}</th>
            <th>{t(`${S}.newArticles`)}</th>
          </tr>
        </thead>
        <tbody>
          {day.map((h) => (
            <tr key={h.from}>
              <td>{clock(h.from)}</td>
              <td>{number(h.articles)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function OwnScreen({ health, server, sources, reload }: { health: NewsHealth; server: NewsServerView | null; sources: SourcesReply | null; reload: () => Promise<void> }) {
  const { go } = useAddress();
  const { panes } = useLayout();
  const act = useAct(reload);
  const keep = useRead<Reads['/api/keep-running/']>('/api/keep-running/');
  const [deleteAt, setDeleteAt] = useState<HTMLElement | null>(null);
  const deleteRow = useRef<HTMLDivElement>(null);
  const state = newsState(health, server, sources);

  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (state !== 'starting') return;
    const timer = setTimeout(() => setSlow(true), SLOW_START_MS);
    return () => clearTimeout(timer);
  }, [state]);

  // The deletion is done by the launcher after its answer, so its count is said when the work is over.
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    if (!deleting || !server || server.doing) return;
    setDeleting(false);
    if (server.fault) toast({ tone: 'error', title: server.fault.message ?? t(`${S}.line.stopped`) });
    else toast({ tone: 'success', title: t(`${S}.deleted`, { count: server.deleted ?? 0, formatted: number(server.deleted ?? 0) }) });
  }, [deleting, server]);

  const own = health.own;
  const feeds = sources?.feeds ?? [];
  const status = sources?.status;
  const ingest = status?.ingest ?? null;
  const fetching = !!status && (status.fetching || !!ingest);
  const everyMinutes = server?.everyMinutes ?? null;
  // The program is here, so it has a size and can be restarted.
  const installed = server?.state === 'downloaded';
  const cuts = fetching ? ` ${t(`${S}.fetchCuts`)}` : '';

  const toSource = () => go({ page: 'source', view: null });
  const toPublications = (patch: Record<string, string> = {}) => go({ view: 'publications', show: null, add: null, ...patch });
  const fetchNow = (id: string) => act.post(id, '/api/sources/fetch/');
  const setEvery = (id: string, minutes: number | null) =>
    act.post(id, '/api/news-server/settings/', { everyMinutes: minutes }, () =>
      toast({ tone: 'success', title: t(`${S}.fetchesNow`, { every: every(minutes) }), ...(minutes === null && { body: t(`${S}.serverRestarts`) }) }),
    );

  const actionsFor = ({ code, vars }: NewsHealth['problems'][number]): ProblemAction[] => {
    const one = (label: string, run: (at: HTMLElement) => void) => [{ label, run }];
    switch (code) {
      case 'model':
        return one(t(`${S}.tryAgain`), () => fetchNow(code));
      case 'offline':
      case 'late':
        return one(t('web.newsServer.sign.fetchNow'), () => fetchNow(code));
      case 'not_read':
        return health.read?.paused
          ? one(t('web.newsServer.sign.openReading'), () => go({ page: 'reading', view: null }))
          : one(t('web.newsServer.sign.readNow'), () => act.post(code, '/api/reading/now/'));
      case 'all_failed':
      case 'many_failed':
      case 'some_failed':
        return one(t(`${S}.showThem`), () => toPublications({ show: 'failed' }));
      case 'disk_low':
        return [...one(t(`${S}.askedOnly`), () => setEvery(code, null)), ...one(t(`${S}.change`), toSource)];
      case 'disk_grows':
        return one(t(`${S}.deleteOld`), setDeleteAt);
      case 'too_long':
        return one(t(`${S}.fetchEvery`, { every: every(Number(vars.better)) }), () => setEvery(code, Number(vars.better)));
      case 'update':
        return one(t(`${S}.update`), () => go({ page: 'update', view: null }));
      default:
        return [];
    }
  };

  const stops = health.problems.find((p) => p.stops);
  const problems = shownProblems(state, health.problems).map((p) => ({ code: p.code, text: problemText(health, p), actions: actionsFor(p) }));

  const main = (label: string, onClick: () => void, id = 'main') => (
    <Button busy={act.busy === id} onClick={onClick}>
      {label}
    </Button>
  );
  const post = (route: string) => () => act.post('main', route);
  const restart = post('/api/news-server/restart/');
  const fetchButton = main(t('web.newsServer.sign.fetchNow'), () => fetchNow('main'));
  const still = <MeraMark size={96} />;
  const ring = (done: number, total: number | null | undefined) => <DownloadRing value={total ? done / total : 0} />;
  const installing = (
    <span className="flex items-center gap-2">
      <DownloadRing value={1} />
      <HexRing size={16} label="" />
    </span>
  );
  const articles = status?.articles ?? 0;
  const newest = own?.lastFetch?.endedAt;
  const late = String(health.problems.find((p) => p.code === 'late')?.vars.at ?? '');
  const readAt = String(health.problems.find((p) => p.code === 'not_read')?.vars.at ?? '');

  let mark: ReactNode = still;
  let lines: (string | null | false)[] = [];
  let buttons: ReactNode = null;
  switch (state) {
    case 'unsupported':
      mark = <DownloadRing value={0} failed />;
      lines = [t(`${S}.line.unsupported`)];
      buttons = main(t(`${S}.change`), toSource);
      break;
    case 'downloading':
      mark = ring(server!.doneBytes, server!.bytes);
      lines = [t(`${S}.line.downloading`, { done: megabytes(server!.doneBytes), total: megabytes(server!.bytes ?? 0) })];
      buttons = main(t(`${S}.cancel`), post('/api/news-server/cancel/'));
      break;
    case 'installing':
      mark = installing;
      lines = [t(`${S}.line.kept`)];
      break;
    case 'missing':
      mark = <DownloadRing value={0} failed={!!server!.error} />;
      lines = server!.error ? [server!.error.message, server!.error.next] : [t(`${S}.line.kept`)];
      if (server!.bytes !== null) buttons = main(t(`${S}.download`, { size: size(server!.bytes) }), post('/api/news-server/download/'));
      break;
    case 'deleting':
      mark = <HexRing size={40} label="" />;
      lines = [t(`${S}.line.deleting`)];
      break;
    case 'restarting':
      mark = <LightSwitch on play />;
      break;
    case 'starting':
      mark = <LightSwitch on play />;
      lines = [slow && t(`${S}.line.slow`)];
      if (slow) buttons = main(t(`${S}.restartIt`), restart);
      break;
    case 'stopped':
      mark = <EmptyScene kind="failed" size={96} />;
      if (server!.fault?.code === 'store_too_old') {
        lines = [t(`${S}.line.tooOld`)];
        buttons = main(t(`${S}.update`), () => go({ page: 'update', view: null }));
      } else {
        lines = [server!.fault?.message ?? t(`${S}.line.stopped`)];
        buttons = main(t(`${S}.restartIt`), restart);
      }
      break;
    case 'empty':
      mark = <EmptyScene kind="publication" size={96} />;
      buttons = main(t(`${S}.choose`), () => toPublications({ add: '1' }));
      break;
    case 'preparing': {
      const model = status!.model;
      const loading = model.state === 'loading';
      mark = loading ? installing : ring(model.doneBytes ?? 0, model.totalBytes);
      lines = [loading ? t(`${S}.line.loadingModel`) : t(`${S}.line.model`, { done: megabytes(model.doneBytes ?? 0), total: megabytes(model.totalBytes ?? server?.modelBytes ?? 0) })];
      break;
    }
    case 'fetching':
      mark = null;
      lines = [ingest && t(`${S}.line.fetching`, { done: number(ingest.feedsDone), total: number(ingest.feedsTotal), articles: number(ingest.articlesNew) })];
      buttons = <Button busy>{t(`${S}.state.fetching`)}</Button>;
      break;
    case 'noNews':
    case 'unreachable':
      lines = [stops ? problemText(health, stops) : null];
      buttons = stops && actionsFor(stops).map((a) => <Button key={a.label} busy={act.busy === stops.code} onClick={(e) => a.run!(e.currentTarget)}>{a.label}</Button>);
      break;
    case 'checking':
      mark = <HexRing size={40} label="" />;
      break;
    case 'late': {
      const within = t(`${S}.time.within`, { time: duration(everyMinutes ?? 30) });
      lines = [t(`${S}.line.late`, { ago: ago(late), within }), Date.now() - Date.parse(late) > 86_400_000 && t(`${S}.line.gap`)];
      buttons = fetchButton;
      break;
    }
    case 'notReading':
      if (health.read?.paused) {
        lines = [t('web.newsServer.sign.paused')];
        buttons = main(t('web.newsServer.sign.openReading'), () => go({ page: 'reading', view: null }));
      } else {
        lines = [readAt ? t(`${S}.line.notRead`, { ago: ago(readAt) }) : t('web.newsServer.sign.notReadYet')];
        buttons = main(t('web.newsServer.sign.readNow'), post('/api/reading/now/'));
      }
      break;
    case 'asked':
      lines = [newest ? t(`${S}.line.asked`, { ago: ago(newest) }) : t(`${S}.line.neverFetched`)];
      buttons = fetchButton;
      break;
    case 'ok':
      mark = <MeraMark size={96} state="here" />;
      lines = [
        sources &&
          t(`${S}.line.size`, {
            publications: t(`${S}.line.publications`, { count: feeds.length, formatted: number(feeds.length) }),
            articles: t(`${S}.line.articles`, { count: articles, formatted: number(articles) }),
          }),
      ];
      buttons = fetchButton;
  }

  const wall = state === 'fetching' && (
    <FeedWall
      feeds={feeds.map((f) => {
        const asked = !!ingest && !!f.lastFetchAt && f.lastFetchAt > ingest.startedAt;
        const known = ingest ? asked : f.status !== 'not_fetched';
        return { id: f.id, state: !known ? ('waiting' as const) : f.status === 'failed' || f.status === 'refused' ? ('failed' as const) : ('fetched' as const) };
      })}
    />
  );

  const cost = server && feeds.length ? costOf(feeds.length, everyMinutes, server) : null;
  const interval = server && (
    <Row
      title={t(`${S}.fetches`)}
      caption={cost?.internet || undefined}
      end={
        <IntervalMenu
          value={server.everyMinutes}
          publications={feeds.length}
          server={server}
          withAsk
          note={`${t(`${S}.fetchNote`)}${cuts}`}
          disabled={act.busy === 'every'}
          onChange={(minutes) => setEvery('every', minutes)}
        />
      }
    />
  );
  const startWith = keep.data?.available === 'yes' && (
    <SwitchRow title={t(`${S}.startWith`)} on={keep.data.on} disabled={act.busy === 'keep'} onChange={(on) => act.post('keep', '/api/keep-running/', { on }, () => void keep.reload())} />
  );

  return (
    <>
      <div className="flex flex-col gap-4">
        <State mark={mark} word={t(`${S}.state.${state}`)} lines={lines}>
          {buttons}
        </State>
        <ActError act={act} id={stops && state === 'noNews' ? ['main', stops.code] : 'main'} />
        {sources && (
          <ArrowLine
            nodes={[t(`${S}.arrow.publications`), t(`${S}.arrow.server`), t(`${S}.arrow.app`)]}
            links={[
              ingest
                ? t(`${S}.arrow.fetching`, { done: number(ingest.feedsDone), total: number(ingest.feedsTotal) })
                : status?.lastIngestAt
                  ? t(`${S}.arrow.fetched`, { ago: ago(status.lastIngestAt) })
                  : t(`${S}.arrow.notFetched`),
              !health.read ? t(`${S}.arrow.onOpen`) : health.read.lastAt ? t(`${S}.arrow.read`, { ago: ago(health.read.lastAt) }) : t(`${S}.arrow.notRead`),
            ]}
          />
        )}
        {wall}
        <Problems rows={problems} act={act} />
      </div>

      {panes < 3 && sources && (
        <RowGroup>
          <Row icon="newspaper" title={t(`${S}.publications.title`)} value={number(feeds.length)} onClick={() => toPublications()} />
        </RowGroup>
      )}

      {own && !own.lastFetch ? (
        <RowGroup title={t(`${S}.expected`)}>
          {cost && EXPECTED.map((key) => cost[key] && <Row key={key} title={t(`${S}.est.${key}`)} caption={cost[key]} />)}
          {interval}
          <ActError act={act} id="every" />
          {startWith}
          <ActError act={act} id="keep" />
        </RowGroup>
      ) : (
        <section className="flex flex-col gap-3">
          {own && own.new24h !== null && (
            <>
              <h3 className="px-4 text-small text-ink-3">{t(`${S}.fetching`)}</h3>
              <p className="px-4 text-body tabular-nums">{t(`${S}.new24`, { count: own.new24h, formatted: number(own.new24h) })}</p>
              {own.day && (
                <div className="px-4">
                  <DayChart day={own.day} />
                </div>
              )}
            </>
          )}
          <RowGroup>
            {own?.lastFetch && (
              <Row
                title={t(`${S}.lastFetch`)}
                value={own.lastFetch.seconds === null ? ago(own.lastFetch.endedAt) : t(`${S}.took`, { ago: ago(own.lastFetch.endedAt), took: took(own.lastFetch.seconds) })}
              />
            )}
            {own?.lastFetch && (
              <Row
                title={t(`${S}.nextFetch`)}
                value={
                  fetching
                    ? t(`${S}.runningNow`)
                    : own.nextFetchAt
                      ? t(`${S}.time.in`, { time: duration(Math.max(1, (Date.parse(own.nextFetchAt) - Date.now()) / 60_000)) })
                      : everyMinutes === null
                        ? every(null)
                        : t(`${S}.time.within`, { time: duration(everyMinutes) })
                }
              />
            )}
            {interval}
            <ActError act={act} id="every" />
            {startWith}
            <ActError act={act} id="keep" />
          </RowGroup>
        </section>
      )}

      <RowGroup title={t(`${S}.onComputer`)}>
        {own && <Row title={t(`${S}.newsOnDisk`)} value={size(own.newsBytes)} caption={own.growsPerDay ? t(`${S}.moreEachDay`, { size: size(own.growsPerDay) }) : undefined} />}
        {server && articles > 0 && (
          <div ref={deleteRow}>
            <Row title={t(`${S}.deleteOld`)} onClick={() => setDeleteAt(deleteRow.current)} />
          </div>
        )}
        <ActError act={act} id="delete" />
        {own && own.freeBytes !== null && <Row title={t(`${S}.freeDisk`)} value={size(own.freeBytes)} />}
        {installed && server.diskBytes !== null && <Row title={t(`${S}.program`)} value={size(server.diskBytes)} caption={<span className="break-all">{server.program}</span>} />}
        {server && <Row title={t(`${S}.data`)} value={size(server.dataBytes)} caption={<span className="break-all">{server.data}</span>} />}
        {installed && (
          <Row
            title={t(`${S}.restart`)}
            onClick={() =>
              void confirm({
                title: t(`${S}.restartAsk`),
                body: everyMinutes === null ? '' : `${t(`${S}.restartFetches`)}${cuts}`,
                confirm: t(`${S}.restartConfirm`),
              }).then((yes) => yes && act.post('restart', '/api/news-server/restart/'))
            }
          />
        )}
        <ActError act={act} id="restart" />
        <Row title={t(`${S}.change`)} onClick={toSource} />
        {server && <Row title={t(`${S}.remove`)} caption={t(`${S}.chooseOther`)} onClick={toSource} />}
      </RowGroup>

      <Menu label={t(`${S}.deleteOld`)} at={deleteAt} onClose={() => setDeleteAt(null)}>
        {([7, 30, 90] as const).map((days) => (
          <MenuItem
            key={days}
            label={t(`${S}.olderThan`, { count: days })}
            onClick={() =>
              void confirm({ title: t(`${S}.deleteAsk`, { count: days }), body: `${t(`${S}.deleteBody`)}${cuts}`, confirm: t('common.delete'), danger: true }).then(
                (yes) => yes && act.post('delete', '/api/news-server/delete-old/', { days }, () => setDeleting(true)),
              )
            }
          />
        ))}
      </Menu>
    </>
  );
}
