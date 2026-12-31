'use client';

// Activity's pages, in the last pane: what each card was counted from. All of it covers 30 days.
import { Fragment, useState } from 'react';
import { PaneHeader } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useAddress } from '@/lib/address';
import { useRead, type ActivityFigures, type Read, type Reads } from '@/lib/api';
import { languageName, number } from '@/lib/format';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { HEAT } from './activity';
import { calendar, shareText, type CardId, type Detail } from './logic';
import { Bar, countryLabel, Failed, Flag, TILE } from './parts';
import { ShareDialog } from './share-dialog';

const AT_PANE = { article: null, from: null, publication: null, name: null, country: null, pub: null };

function ShareButton({ onClick }: { onClick(): void }) {
  // One pane: beside a long title only the round button fits.
  if (useLayout().panes === 1) return <IconButton icon="ios-share" label={t('library.stats.share')} onClick={onClick} />;
  return (
    <Button variant="outline" size="sm" icon="ios-share" onClick={onClick}>
      {t('library.stats.share')}
    </Button>
  );
}

/** The system's share box, else the words are copied. */
async function share(heading: string, lines: string[]) {
  const text = shareText(t('shareStats.card.windowLine', { label: heading }), lines);
  try {
    if (navigator.share) await navigator.share({ text });
    else {
      await navigator.clipboard.writeText(text);
      toast({ tone: 'success', title: t('support.copied') });
    }
  } catch (e) {
    // Closing the share box is not a failure.
    if (!(e instanceof Error && e.name === 'AbortError')) toast({ tone: 'error', title: t('shareStats.shareFailed') });
  }
}

const date = (iso: string) => new Date(iso);
/** `YYYY-MM-DD` on this computer's clock. */
const localDay = (iso: string) => new Date(iso).toLocaleDateString('en-CA');
const dayMonth = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const time = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const lastRead = (daysAgo: number, lastAt: string) => (daysAgo <= 0 ? t('common.today') : daysAgo === 1 ? t('common.yesterday') : dayMonth(date(lastAt)));
/** Midday of a `YYYY-MM-DD`, so no time zone shifts it over midnight. */
const midday = (day: string) => new Date(`${day}T12:00:00`);
const dayHeading = (day: string) => {
  const d = midday(day);
  const ago = Math.round((midday(localDay(new Date().toISOString())).getTime() - d.getTime()) / 86_400_000);
  if (ago === 0) return `${t('common.today')}, ${dayMonth(d)}`;
  if (ago === 1) return `${t('common.yesterday')}, ${dayMonth(d)}`;
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
};

const COLUMNS = 'grid grid-cols-[minmax(0,1fr)_3.5rem_5rem_1.125rem] items-center gap-2 px-3.5';
const PLATE = 'overflow-hidden rounded-card border border-line bg-surface [&>*+*]:border-t [&>*+*]:border-line';
const ROW = 'min-h-13 w-full cursor-pointer py-2 text-start hover:bg-raised';

interface DetailProps {
  view: Detail;
  figures: Read<ActivityFigures>;
}

export function ActivityDetail({ view, figures }: DetailProps) {
  const [sharing, setSharing] = useState<CardId | null>(null);
  const f = figures.data;
  return (
    <>
      {view === 'history' ? (
        <History figures={figures} />
      ) : view === 'opened' ? (
        <Opened figures={figures} />
      ) : view === 'places' ? (
        <Places figures={figures} onShare={() => setSharing('publications')} />
      ) : view === 'languages' ? (
        <Languages figures={figures} onShare={() => setSharing('languages')} />
      ) : (
        <Fresh figures={figures} onShare={() => setSharing('fresh')} />
      )}
      {f && sharing && <ShareDialog figures={f} ids={[sharing]} onClose={() => setSharing(null)} />}
    </>
  );
}

const Body = ({ children }: { children: React.ReactNode }) => <div className="flex w-full max-w-[720px] flex-1 flex-col gap-3 px-4 md:px-5">{children}</div>;
const Waiting = ({ read }: { read: Read<unknown> }) => (read.error ? <Failed error={read.error} onRetry={() => void read.reload()} /> : <RowSkeleton count={5} />);

function History({ figures }: { figures: Read<ActivityFigures> }) {
  const { get, go } = useAddress();
  // Beside another pane the Activity page already says where this is kept.
  const alone = useLayout().panes === 1;
  // The publication page uses `country` too, so the filter is read only while no publication is open.
  const country = get('publication') || get('name') ? null : get('country');
  const own = useRead<ActivityFigures>(country ? `/api/activity/?country=${encodeURIComponent(country)}` : null, { live: true });
  const read = country ? own : figures;
  const rows = read.data?.publications ?? [];
  return (
    <>
      <PaneHeader
        title={t('publicationPage.history')}
        onBack={country ? () => go({ view: 'places', ...AT_PANE }) : undefined}
        end={
          rows.length > 0 && (
            <ShareButton onClick={() => void share(country ? `${t('publicationPage.history')}, ${countryLabel(country)}` : t('publicationPage.history'), rows.map((p) => `${p.name}: ${t('library.activity.visits', { count: p.visits })}`))} />
          )
        }
      />
      <Body>
        {!read.data ? (
          <Waiting read={read} />
        ) : !rows.length ? (
          <Empty
            scene="activity"
            title={t('library.visited.emptyTitle')}
            body={t('library.history.emptyBody')}
            action={
              <Button variant="outline" onClick={() => go({ page: 'guides', guide: 'library' }, { path: '/settings/' })}>
                {t('library.history.learn')}
              </Button>
            }
          />
        ) : (
          <>
            <div className="flex items-start gap-3 rounded-group border border-line bg-surface px-4 py-3.5">
              <Icon name="volunteer-activism" size={20} className="shrink-0 text-mark" />
              <div>
                <h3 className="text-body font-bold">{t('library.activity.supportTitle')}</h3>
                <p className="text-small text-ink-2">{t('library.activity.supportBody')}</p>
              </div>
            </div>
            {alone && <p className="text-small text-ink-2">{t('library.history.intro')}</p>}
            {country && (
              <p className="flex items-center gap-2 text-body font-semibold">
                <Flag alpha3={country} />
                {countryLabel(country)}
              </p>
            )}
            <div aria-hidden className={cn(COLUMNS, 'text-caption text-ink-3')}>
              <span>{t('library.history.colPublication')}</span>
              <span className="text-end">{t('library.history.colVisits')}</span>
              <span className="text-end">{t('library.history.colLastRead')}</span>
            </div>
            <div className={PLATE}>
              {rows.map((p) => (
                <button
                  key={`${p.name} ${p.country}`}
                  type="button"
                  aria-label={`${p.name}, ${t('library.history.colVisits')} ${p.visits}, ${t('library.history.colLastRead')} ${lastRead(p.daysAgo, p.lastAt)}`}
                  onClick={() => go({ publication: p.publisherId, name: p.publisherId ? null : p.name, country: p.publisherId ? null : p.country, pub: 'history', article: null, from: null })}
                  className={cn(ROW, COLUMNS)}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Flag alpha3={p.country} />
                    <span dir="auto" className="line-clamp-2 min-w-0 text-body font-semibold break-words">
                      {p.name}
                    </span>
                  </span>
                  <span className="text-end text-small tabular-nums">{number(p.visits)}</span>
                  <span className="truncate text-end text-small text-ink-2">{lastRead(p.daysAgo, p.lastAt)}</span>
                  <Icon name="chevron-right" size={18} className="text-ink-3 rtl:-scale-x-100" />
                </button>
              ))}
            </div>
            {alone && <p className="text-caption text-ink-3">{t('library.history.footnote')}</p>}
          </>
        )}
      </Body>
    </>
  );
}

function Places({ figures, onShare }: { figures: Read<ActivityFigures>; onShare(): void }) {
  const { go } = useAddress();
  const f = figures.data;
  const columns = 'grid grid-cols-[minmax(0,1fr)_6rem_4rem_1.125rem] items-center gap-2 px-3.5';
  return (
    <>
      <PaneHeader title={t('library.activity.countriesTitle')} end={!!f?.countries.length && <ShareButton onClick={onShare} />} />
      <Body>
        {!f ? (
          <Waiting read={figures} />
        ) : (
          !!f.countries.length && (
            <>
              <p className="text-small text-ink-2">
                {number(f.publications.length)} {t(f.publications.length === 1 ? 'library.stats.pubInCountries' : 'library.stats.pubsInCountries', { count: f.countries.length })}. {t('library.activity.countriesHint')}
              </p>
              <div aria-hidden className={cn(columns, 'text-caption text-ink-3')}>
                <span>{t('library.activity.colCountry')}</span>
                <span className="text-end">{t('library.stats.publications')}</span>
                <span className="text-end">{t('library.activity.colArticles')}</span>
              </div>
              <div className={PLATE}>
                {f.countries.map((c) => (
                  <button
                    key={c.alpha3}
                    type="button"
                    aria-label={`${countryLabel(c.alpha3)}, ${t('library.stats.publications')} ${c.publications}, ${t('library.activity.articles', { count: c.articles })}`}
                    onClick={() => go({ ...AT_PANE, view: 'history', country: c.alpha3 })}
                    className={cn(ROW, columns)}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Flag alpha3={c.alpha3} />
                      <span className="line-clamp-2 min-w-0 text-body font-semibold break-words">{countryLabel(c.alpha3)}</span>
                    </span>
                    <span className="text-end text-small tabular-nums">{number(c.publications)}</span>
                    <span className="text-end text-small text-ink-2 tabular-nums">{number(c.articles)}</span>
                    <Icon name="chevron-right" size={18} className="text-ink-3 rtl:-scale-x-100" />
                  </button>
                ))}
              </div>
            </>
          )
        )}
      </Body>
    </>
  );
}

function Languages({ figures, onShare }: { figures: Read<ActivityFigures>; onShare(): void }) {
  const { go } = useAddress();
  const rows = figures.data?.languages;
  return (
    <>
      <PaneHeader title={t('library.stats.languages')} end={!!rows?.length && <ShareButton onClick={onShare} />} />
      <Body>
        {!rows ? (
          <Waiting read={figures} />
        ) : (
          <>
            {!!rows.length && <p className="text-small text-ink-2">{t('library.activity.languagesIntro', { count: rows.length })}</p>}
            {rows.map((l, i) => (
              <button key={l.code} type="button" onClick={() => go({ ...AT_PANE, view: 'opened', lang: l.code })} className={TILE}>
                <span className="mb-2 flex flex-wrap items-baseline gap-x-3">
                  <span className="min-w-0 flex-1 text-body font-semibold">{languageName(l.code)}</span>
                  <span className="text-small text-ink-2">{t('library.activity.articles', { count: l.articles })}</span>
                  <span className="min-w-10 text-end text-small font-bold">{Math.round(l.share * 100)}%</span>
                </span>
                <Bar share={l.share} strong={i === 0} />
              </button>
            ))}
          </>
        )}
      </Body>
    </>
  );
}

const BANDS = ['hour', 'sixHours', 'day', 'threeDays', 'older'] as const;

function Fresh({ figures, onShare }: { figures: Read<ActivityFigures>; onShare(): void }) {
  const fresh = figures.data?.fresh;
  const alone = useLayout().panes === 1;
  return (
    <>
      <PaneHeader title={t('library.stats.fresh')} end={!!figures.data?.cards.includes('fresh') && <ShareButton onClick={onShare} />} />
      <Body>
        {!fresh ? (
          <Waiting read={figures} />
        ) : (
          <>
            <p className="text-small text-ink-2">{t('library.activity.freshIntro')}</p>
            {fresh.sampled > 0 && (
              <>
                {BANDS.map((band, i) => (
                  <div key={band} className="rounded-card border border-line bg-surface p-3.5">
                    <p className="mb-2 flex items-baseline gap-3 text-body">
                      <span className="flex-1 font-semibold">{t(`library.activity.band.${band}`)}</span>
                      <span className="font-bold tabular-nums">{number(fresh.bands[i] ?? 0)}</span>
                    </p>
                    <Bar share={(fresh.bands[i] ?? 0) / fresh.sampled} />
                  </div>
                ))}
                {(fresh.total > fresh.sampled || alone) && (
                  <p className="text-small text-ink-3">
                    {fresh.total > fresh.sampled ? t('library.activity.freshNote', { sampled: fresh.sampled, count: fresh.total, missing: fresh.total - fresh.sampled }) : t('library.activity.freshNoteAll')}
                  </p>
                )}
              </>
            )}
          </>
        )}
      </Body>
    </>
  );
}

/** shortcut: rows are drawn this many at a time; virtualise if a month of thousands ever drags. */
const STEP = 100;

function Opened({ figures }: { figures: Read<ActivityFigures> }) {
  const { get, go } = useAddress();
  const lang = get('lang');
  const [day, setDay] = useState<string | null>(null);
  const [drawn, setDrawn] = useState(STEP);
  const query = (parts: Record<string, string | null>) => {
    const q = new URLSearchParams(Object.entries(parts).filter((e): e is [string, string] => !!e[1])).toString();
    return `/api/activity/opened/${q ? `?${q}` : ''}`;
  };
  const all = useRead<Reads['/api/activity/opened/']>(query({ lang }), { live: true });
  const chosen = useRead<Reads['/api/activity/opened/']>(day ? query({ lang, day }) : null, { live: true });
  const read = day ? chosen : all;
  const visits = read.data?.visits;
  const every = all.data?.visits;
  // The calendar of one language counts only that language's rows.
  const days = (figures.data?.days ?? []).map((d) => (lang && every ? { ...d, count: every.filter((v) => localDay(v.at) === d.day).length } : d));
  const { lead, cells } = calendar(days);
  const headline = (a: Reads['/api/activity/opened/']['visits'][number]['article']) => a.title || a.titleEn || t('feed.newsCluster');
  const label = [t('library.activity.logTitle'), lang && languageName(lang), day && dayHeading(day)].filter(Boolean).join(', ');
  return (
    <>
      <PaneHeader
        title={t('library.activity.logTitle')}
        onBack={lang ? () => go({ view: 'languages', lang: null, ...AT_PANE }) : undefined}
        end={!!visits?.length && <ShareButton onClick={() => void share(label, visits.map((v) => `${headline(v.article)} (${v.article.publisher})`))} />}
      />
      <Body>
        {!every ? (
          <Waiting read={all} />
        ) : (
          <>
            {!!every.length && <p className="text-small text-ink-2">{t('library.activity.logIntro', { count: every.length })}</p>}
            {lang && <p className="text-body font-semibold">{languageName(lang)}</p>}
            {!!every.length && !!cells.length && (
              <div className="grid max-w-[360px] grid-cols-7 gap-1.5">
                {t('shareStats.card.rhythmWeekdays')
                  .split(',')
                  .map((d, i) => (
                    <span key={i} aria-hidden className="text-center text-caption text-ink-3">
                      {d.trim()}
                    </span>
                  ))}
                {Array.from({ length: lead }, (_, i) => (
                  <span key={`pad-${i}`} />
                ))}
                {cells.map((c) => (
                  <button
                    key={c.day}
                    type="button"
                    disabled={!c.count}
                    aria-pressed={day === c.day}
                    aria-label={`${midday(c.day).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}, ${t('library.activity.articles', { count: c.count })}`}
                    onClick={() => setDay(day === c.day ? null : c.day)}
                    className={cn('aspect-square cursor-pointer rounded-chip border-2 border-transparent text-small disabled:cursor-default disabled:text-ink-3', HEAT[c.level], c.level === 4 && 'text-white', c.level === 3 && 'dark:text-white', day === c.day && 'border-ink font-bold')}
                  >
                    {midday(c.day).getDate()}
                  </button>
                ))}
              </div>
            )}
            {day && (
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="flex-1 text-title">{dayHeading(day)}</h3>
                <Button variant="text" size="sm" onClick={() => setDay(null)}>
                  {t('library.activity.showAllDays')}
                </Button>
              </div>
            )}
            {!visits ? (
              <Waiting read={read} />
            ) : (
              <div className="[&>*+*]:border-t [&>*+*]:border-line">
                {visits.slice(0, drawn).map((v, i) => {
                  const on = localDay(v.at);
                  return (
                    <Fragment key={v.article.id}>
                      {/* A chosen day has its heading above. */}
                      {!day && (i === 0 || on !== localDay(visits[i - 1]!.at)) && <h3 className="pt-4 pb-1 text-small font-bold text-ink-2">{dayHeading(on)}</h3>}
                      <button type="button" aria-current={get('article') === v.article.id || undefined} onClick={() => go({ article: v.article.id, from: null, publication: null, name: null, country: null, pub: null })} className="block w-full cursor-pointer py-3 text-start hover:bg-raised">
                        <span className="flex items-center gap-1.5 text-caption text-ink-3">
                          <Flag alpha3={v.article.country} />
                          <span className="truncate">
                            {v.article.publisher} · {day ? time(date(v.at)) : `${dayMonth(date(v.at))}, ${time(date(v.at))}`}
                          </span>
                        </span>
                        <span dir="auto" className="mt-1 line-clamp-3 text-body font-semibold">
                          {headline(v.article)}
                        </span>
                      </button>
                    </Fragment>
                  );
                })}
              </div>
            )}
            {visits && visits.length > drawn && (
              <Button variant="outline" size="sm" className="self-center" onClick={() => setDrawn(drawn + STEP)}>
                {t('web.library.more')}
              </Button>
            )}
          </>
        )}
      </Body>
    </>
  );
}
