'use client';

// The publications of the news server on this computer: the third level of its screen.
import Link from 'next/link';
import { useMemo, useState, type ReactNode } from 'react';
import { FeedDot, type FeedState } from '@/components/glyphs/feed-dot';
import { PaneHeader } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { confirm } from '@/components/ui/confirm';
import { Empty } from '@/components/ui/empty';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { More } from '@/components/ui/more';
import { PillSwitch } from '@/components/ui/pill-switch';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useAddress } from '@/lib/address';
import { useRead, useWrite, type FeedView, type PublicationList, type Reads } from '@/lib/api';
import { feedReason } from '@/lib/feed-reason';
import { flag, number } from '@/lib/format';
import { t } from '@/lib/i18n';
import { toast } from '@/lib/toast';
import { AddPublications } from './screen-add';
import { useSources } from './screen-data';
import { removeOne, useRemoving } from './screen-remove';
import { ago, country, publicationHref } from './screen-words';

const S = 'web.newsServer.screen';
const P = `${S}.publications`;
const PAGE = 200;
/** As many as one request removes. */
const STEP = 200;

const stateOf = (status: string): FeedState => (status === 'failed' || status === 'refused' ? 'failed' : status === 'not_fetched' ? 'waiting' : 'fetched');
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function NewsServerPublications(): ReactNode {
  const { get, go } = useAddress();
  const post = useWrite();
  const sources = useSources(true);
  const list = useRead<PublicationList>('/api/sources/list/').data;
  const launcher = useRead<Reads['/api/news-server/']>('/api/news-server/').data;
  const server = launcher?.supervised ? launcher : null;
  const removing = useRemoving();
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [busy, setBusy] = useState(false);

  const data = sources.data;
  const feeds = useMemo(
    // What needs the reader first.
    () => (data?.feeds ?? []).map((f) => ({ ...f, name: f.name || f.url })).sort((a, b) => Number(stateOf(b.status) === 'failed') - Number(stateOf(a.status) === 'failed') || a.name.localeCompare(b.name)),
    [data],
  );
  const rows = feeds.filter((f) => !removing.has(f.url));
  const failed = rows.filter((f) => stateOf(f.status) === 'failed');
  const waiting = rows.filter((f) => stateOf(f.status) === 'waiting');
  const asked = get('show');
  const filter = asked === 'failed' && failed.length ? 'failed' : asked === 'waiting' && waiting.length ? 'waiting' : 'all';
  const needle = plain(query.trim());
  const found = (filter === 'failed' ? failed : filter === 'waiting' ? waiting : rows).filter((f) => !needle || plain(f.name).includes(needle));

  // One reason for most of the list is said once, above it.
  const byItself = server?.everyMinutes !== null;
  const reasons = new Map<string, number>();
  for (const f of found) {
    if (stateOf(f.status) !== 'failed') continue;
    const reason = feedReason(f.status, f.reason, byItself);
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  }
  const common = [...reasons].find(([, n]) => n > 1 && n > found.length / 2)?.[0] ?? null;

  const change = async (remove: string[]) => {
    await post('/api/sources/change/', { list: list?.id, remove });
    await sources.reload();
  };
  const removeFailed = async () => {
    const urls = failed.map((f) => f.url);
    const yes = await confirm({
      title: t(`${P}.removeAsk`, { count: urls.length, formatted: number(urls.length) }),
      body: t(`${P}.removeBody`),
      confirm: t(`${P}.removeConfirm`),
      danger: true,
    });
    if (!yes) return;
    setBusy(true);
    try {
      for (let i = 0; i < urls.length; i += STEP) await change(urls.slice(i, i + STEP));
    } catch (e) {
      toast({ tone: 'error', title: e instanceof Error ? e.message : t('common.tryAgain') });
    } finally {
      setBusy(false);
    }
  };

  const adding = get('add') === '1' && !!list?.id && !!data;
  const close = () => go({ add: null }, { replace: true });
  const choose = () => go({ add: '1' });
  const header = (
    <PaneHeader
      title={data ? `${t(`${P}.title`)} ${number(rows.length)}` : t(`${P}.title`)}
      end={
        !adding &&
        list?.id &&
        data && (
          <Button variant="outline" size="sm" icon="add" onClick={choose}>
            {t(`${P}.add`)}
          </Button>
        )
      }
    />
  );

  let body: ReactNode;
  if (sources.error && !data) body = <Empty scene="failed" title={sources.error.message} body={sources.error.next} />;
  else if (!data) body = <RowSkeleton count={8} />;
  else if (adding)
    body = (
      <AddPublications
        list={list}
        feeds={data.feeds}
        server={server}
        onDone={async () => {
          await sources.reload();
          close();
        }}
      />
    );
  else if (!data.feeds.length)
    body = (
      <Empty
        scene="publication"
        title={t(`${P}.empty`)}
        action={
          list?.id && (
            <Button variant="outline" size="sm" onClick={choose}>
              {t(`${S}.choose`)}
            </Button>
          )
        }
      />
    );
  else
    body = (
      <>
        <div className="flex flex-col gap-2 px-4 pb-2 md:px-5">
          <Input type="search" aria-label={t(`${P}.search`)} placeholder={t(`${P}.search`)} value={query} onChange={(e) => setQuery(e.target.value)} />
          {(failed.length > 0 || waiting.length > 0) && (
            <PillSwitch
              fill
              label={t(`${P}.filter`)}
              value={filter}
              onChange={(show) => go({ show: show === 'all' ? null : show }, { replace: true })}
              options={[
                { value: 'all', label: t(`${P}.all`), count: rows.length },
                ...(failed.length ? [{ value: 'failed' as const, label: t(`${P}.failed`), count: failed.length }] : []),
                ...(waiting.length ? [{ value: 'waiting' as const, label: t(`${P}.waiting`), count: waiting.length }] : []),
              ]}
            />
          )}
          {filter === 'failed' && list?.id && (
            <Button variant="danger" size="sm" className="self-start" busy={busy} onClick={() => void removeFailed()}>
              {t(`${P}.removeThese`, { formatted: number(failed.length) })}
            </Button>
          )}
        </div>
        {found.length === 0 && <Empty scene="search" title={t(`${P}.none`)} />}
        {common && <p className="px-4 pb-2 text-small text-ink-2 md:px-5">{common}</p>}
        <div className="@container">
          <ul className="px-2 md:px-3 @min-[760px]:grid @min-[760px]:grid-cols-2 @min-[760px]:gap-x-3">
            {found.slice(0, shown).map((f) => (
              <PublicationRow
                key={f.id}
                feed={f}
                byItself={byItself}
                common={common}
                onRemove={list?.id ? () => removeOne({ url: f.url, name: f.name, articles: f.articles }, list.id!, () => change([f.url])) : undefined}
              />
            ))}
          </ul>
        </div>
        {found.length > shown && <More loading={false} failed={false} onMore={() => setShown((n) => n + PAGE)} />}
      </>
    );

  return (
    <>
      {header}
      {body}
    </>
  );
}

function PublicationRow({ feed, byItself, common, onRemove }: { feed: FeedView & { name: string }; byItself: boolean; common: string | null; onRemove?: () => void }) {
  const state = stateOf(feed.status);
  const reason = state === 'failed' ? feedReason(feed.status, feed.reason, byItself) : null;
  const saidAbove = reason === common;
  const why = [!saidAbove && reason, feed.lastSuccessAt ? t(`${P}.worked`, { ago: ago(feed.lastSuccessAt) }) : !saidAbove && t(`${P}.never`)].filter(Boolean).join(' ');
  const under = [country(feed.countryCode), t(`${S}.line.articles`, { count: feed.articles, formatted: number(feed.articles) })].filter(Boolean).join(', ');
  return (
    // A list of thousands is drawn only where it is looked at.
    <li className="group flex items-start gap-3 rounded-chip px-2 py-2 [contain-intrinsic-size:auto_3.5rem] [content-visibility:auto] hover:bg-surface">
      {/* The dot is for what needs a look or waits; a publication that is fine shows its country. */}
      {state === 'fetched' ? (
        <span aria-hidden className="w-5 shrink-0 text-center">
          {feed.countryCode && flag(feed.countryCode)}
        </span>
      ) : (
        <FeedDot state={state} className="mt-1 shrink-0" />
      )}
      <div className="min-w-0 flex-1">
        <Link href={publicationHref(feed)} className="text-body font-semibold break-words hover:underline">
          {feed.name}
        </Link>
        <p className="text-small text-ink-2 tabular-nums">{under}</p>
        {state === 'failed' && why && <p className="text-small text-ink-2">{why}</p>}
      </div>
      {onRemove && (
        <IconButton icon="close" label={t(`${P}.removeOne`, { name: feed.name })} onClick={onRemove} className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100" />
      )}
    </li>
  );
}
