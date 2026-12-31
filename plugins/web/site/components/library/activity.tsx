'use client';

// The Activity cards: one per figure with data, each opening its page in the pane beside. Share picks
// cards in place, then previews them as pictures.
import { useEffect, useState, type ReactNode } from 'react';
import { PaneHeader } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { CardSkeleton } from '@/components/ui/skeleton';
import { useAddress } from '@/lib/address';
import type { ActivityFigures, Read } from '@/lib/api';
import { languageName, number } from '@/lib/format';
import { t } from '@/lib/i18n';
import { cardLabel, freshAge, publicationsLine } from '@/lib/share-cards';
import { cn } from '@/lib/utils';
import { activityPage, calendar, CARD_VIEW, type CardId, type Detail } from './logic';
import { Bar, Failed, Flag, TILE } from './parts';
import { ShareDialog } from './share-dialog';

export const HEAT = ['bg-line', 'bg-mark/30', 'bg-mark/50', 'bg-mark/75', 'bg-mark'];

const Figure = ({ value, words }: { value: string; words: string }) => (
  <span className="flex flex-wrap items-baseline gap-x-2">
    <span className="min-w-0 text-figure break-words text-ink">{value}</span>
    <span className="text-small text-ink-2">{words}</span>
  </span>
);

function Body({ id, f }: { id: CardId; f: ActivityFigures }): ReactNode {
  switch (id) {
    case 'publications': {
      const shown = f.countries.length > 24 ? f.countries.slice(0, 23) : f.countries;
      return (
        <>
          <Figure value={number(f.publications.length)} words={publicationsLine(f)} />
          <span className="mt-2 flex flex-wrap gap-1.5 text-headline">
            {shown.map((c) => (
              <Flag key={c.alpha3} alpha3={c.alpha3} />
            ))}
            {f.countries.length > shown.length && <span className="text-caption text-ink-3">{t('shareStats.card.flagsMore', { n: f.countries.length - shown.length })}</span>}
          </span>
        </>
      );
    }
    case 'languages': {
      const lead = f.languages.slice(0, 4);
      const rest = 1 - lead.reduce((sum, l) => sum + l.share, 0);
      const parts = [...lead.map((l) => ({ id: l.code, share: l.share, label: `${languageName(l.code)} ${Math.round(l.share * 100)}%` })), ...(f.languages.length > 4 ? [{ id: 'rest', share: rest, label: t('shareStats.card.countriesRest') }] : [])];
      const tones = ['bg-mark', 'bg-ink/55', 'bg-ink/35', 'bg-ink/20'];
      return (
        <>
          <Figure value={number(f.languages.length)} words={t('library.stats.languagesLine', { count: f.languages.length })} />
          <span aria-hidden className="mt-2 flex h-2 overflow-hidden rounded-full">
            {parts.map((p, i) => (
              <span key={p.id} className={tones[Math.min(i, 3)]} style={{ flex: p.share }} />
            ))}
          </span>
          <span className="mt-1.5 flex flex-wrap gap-x-3 text-caption text-ink-2">
            {parts.map((p, i) => (
              <span key={p.id} className="flex items-center gap-1">
                <span aria-hidden className={cn('size-1.5 rounded-full', tones[Math.min(i, 3)])} />
                {p.label}
              </span>
            ))}
          </span>
        </>
      );
    }
    case 'days': {
      const { lead, cells } = calendar(f.days);
      return (
        <>
          <Figure value={number(f.daysRead)} words={t('library.stats.daysLine', { days: 30 })} />
          <span aria-hidden className="mt-2 grid w-fit grid-cols-7 gap-[3px]">
            {t('shareStats.card.rhythmWeekdays')
              .split(',')
              .map((d, i) => (
                <span key={i} className="text-center text-caption text-ink-3">
                  {d.trim()}
                </span>
              ))}
            {Array.from({ length: lead }, (_, i) => (
              <span key={`pad-${i}`} />
            ))}
            {cells.map((c) => (
              <span key={c.day} className={cn('size-4 rounded-sm', HEAT[c.level])} />
            ))}
          </span>
          <span aria-hidden className="mt-2 flex items-center gap-1 text-caption text-ink-3">
            {t('shareStats.card.heatLegendLess')}
            {HEAT.map((tone) => (
              <span key={tone} className={cn('size-2.5 rounded-sm', tone)} />
            ))}
            {t('shareStats.card.heatLegendMore')}
          </span>
        </>
      );
    }
    case 'opened':
      return <Figure value={number(f.opened)} words={t('library.stats.openedLine', { count: f.opened })} />;
    case 'fresh': {
      const age = freshAge(f.fresh.medianHours);
      return <Figure value={age.figure} words={age.line} />;
    }
    case 'now':
      return (
        <span className="flex flex-col @min-[480px]:flex-row @min-[480px]:gap-6">
          {f.now.saved > 0 && <Figure value={number(f.now.saved)} words={t('library.stats.savedLine', { count: f.now.saved })} />}
          {f.now.following > 0 && <Figure value={number(f.now.following)} words={t('library.stats.followedLine', { count: f.now.following })} />}
        </span>
      );
    case 'top': {
      const rows = f.publications.slice(0, 3);
      return (
        <span className="flex flex-col gap-3">
          {rows.map((p, i) => (
            <span key={`${p.name} ${p.country}`} className="flex flex-col gap-1.5">
              <span className="flex items-baseline gap-2">
                <Flag alpha3={p.country} />
                <span dir="auto" className={cn('min-w-0 flex-1 text-ink', i === 0 ? 'line-clamp-2 text-article' : 'truncate text-body font-semibold')}>
                  {p.name}
                </span>
                <span className={cn('shrink-0 text-small', i === 0 ? 'font-bold text-ink' : 'text-ink-2')}>{i === 0 ? t('library.activity.visits', { count: p.visits }) : number(p.visits)}</span>
              </span>
              <Bar share={p.visits / rows[0]!.visits} strong={i === 0} />
            </span>
          ))}
          <span className="flex items-center gap-2 border-t border-line pt-3 text-body text-ink-2">
            <span className="flex-1">{t('library.activity.allPublications', { count: f.publications.length })}</span>
            <Icon name="chevron-right" size={20} className="rtl:-scale-x-100" />
          </span>
        </span>
      );
    }
  }
}

const Head = ({ label, end }: { label: string; end?: ReactNode }) => (
  <span className="mb-1.5 flex items-center gap-2 text-small text-ink-2">
    <span className="min-w-0 flex-1">{label}</span>
    {end}
  </span>
);

/** The card whose page is open beside: the rule of an open row, on the raised ground. */
const SHOWN = 'relative border-ink bg-raised';
const ShownRule = () => <span aria-hidden className="pointer-events-none absolute inset-y-3 start-0 w-0.5 bg-ink" />;

export function ActivityCards({ read, shown, back }: { read: Read<ActivityFigures>; shown: Detail | null; back?: () => void }) {
  const { go } = useAddress();
  const [picked, setPicked] = useState<CardId[] | null>(null);
  const [preview, setPreview] = useState<CardId[] | null>(null);
  const figures = read.data;
  const { cards, empty, historyRow } = activityPage(figures ?? { cards: [] });
  const stop = () => {
    setPicked(null);
    setPreview(null);
  };
  // Escape leaves the picking before it closes anything behind it.
  const picking = picked !== null && !preview;
  useEffect(() => {
    if (!picking) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      stop();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [picking]);

  const toCards = { view: null, country: null, lang: null, article: null, from: null, publication: null, name: null, pub: null };
  const open = (view: Detail) => go({ ...toCards, view });

  const tile = (id: CardId) => {
    const view = CARD_VIEW[id];
    const wide = (id === 'top' || id === 'now') && '@min-[480px]:col-span-2';
    // Two short cards stand beside the calendar.
    const tall = id === 'days' && '@min-[480px]:row-span-2';
    if (picked) {
      const on = picked.includes(id);
      return (
        <button key={id} type="button" role="checkbox" aria-checked={on} aria-label={cardLabel(id)} onClick={() => setPicked(on ? picked.filter((p) => p !== id) : [...picked, id])} className={cn(TILE, wide, tall, on && 'border-mark')}>
          <Head label={cardLabel(id)} end={<span className={cn('grid size-5 place-items-center rounded-sm border', on ? 'border-mark bg-mark text-white' : 'border-ink-3')}>{on && <Icon name="check" size={16} />}</span>} />
          <Body id={id} f={figures!} />
        </button>
      );
    }
    if (id === 'now' || !view)
      return (
        <section key={id} aria-label={cardLabel(id)} className={cn('rounded-card border border-line bg-surface p-3.5', wide)}>
          <Head label={cardLabel(id)} />
          <div className="@min-[480px]:flex @min-[480px]:gap-3">
            {figures!.now.saved > 0 && (
              <button type="button" onClick={() => go({ page: null, ...toCards })} className="flex min-h-14 w-full cursor-pointer items-center gap-2 rounded-chip text-start hover:bg-raised">
                <span className="min-w-0 flex-1">
                  <Figure value={number(figures!.now.saved)} words={t('library.stats.savedLine', { count: figures!.now.saved })} />
                </span>
                <Icon name="chevron-right" size={20} className="shrink-0 text-ink-3 rtl:-scale-x-100" />
              </button>
            )}
            {figures!.now.following > 0 && (
              <button type="button" onClick={() => go({}, { path: '/stories/' })} className="flex min-h-14 w-full cursor-pointer items-center gap-2 rounded-chip text-start hover:bg-raised">
                <span className="min-w-0 flex-1">
                  <Figure value={number(figures!.now.following)} words={t('library.stats.followedLine', { count: figures!.now.following })} />
                </span>
                <Icon name="chevron-right" size={20} className="shrink-0 text-ink-3 rtl:-scale-x-100" />
              </button>
            )}
          </div>
        </section>
      );
    return (
      <button key={id} type="button" onClick={() => open(view)} aria-current={shown === view || undefined} className={cn(TILE, wide, tall, shown === view && SHOWN)}>
        {shown === view && <ShownRule />}
        <Head label={cardLabel(id)} end={<Icon name="chevron-right" size={18} className="shrink-0 text-ink-3 rtl:-scale-x-100" />} />
        <Body id={id} f={figures!} />
      </button>
    );
  };

  return (
    <>
      <PaneHeader
        onBack={back}
        title={t('library.stats.title')}
        end={
          !empty &&
          (picked ? (
            <>
              <IconButton icon="close" label={t('common.cancel')} onClick={stop} />
              <Button size="sm" icon="visibility" disabled={!picked.length} onClick={() => setPreview(cards.filter((id) => picked.includes(id)))}>
                {t('shareStats.preview.title')}
              </Button>
            </>
          ) : (
            <Button variant="outline" size="sm" icon="ios-share" onClick={() => setPicked(cards)}>
              {t('library.stats.share')}
            </Button>
          ))
        }
      />
      <div className={cn('@container flex w-full max-w-[720px] flex-1 flex-col gap-3 px-4 md:px-5', empty && 'mx-auto')}>
        {!figures ? (
          read.error ? (
            <Failed error={read.error} onRetry={() => void read.reload()} />
          ) : (
            <CardSkeleton />
          )
        ) : empty ? (
          <Empty
            scene="activity"
            title={t('library.stats.emptyTitle')}
            body={t('library.stats.emptyBody')}
            action={
              <Button variant="outline" onClick={() => go({ page: 'guides', guide: 'library' }, { path: '/settings/' })}>
                {t('web.library.learnActivity')}
              </Button>
            }
          />
        ) : (
          <>
            <p className="text-small text-ink-3">{t('library.stats.counted')}</p>
            {historyRow && !picked && (
              <button type="button" onClick={() => open('history')} aria-current={shown === 'history' || undefined} className={cn(TILE, 'flex-row items-center gap-3', shown === 'history' && SHOWN)}>
                {shown === 'history' && <ShownRule />}
                <Icon name="history" size={20} className="shrink-0 text-ink-2" />
                <span className="flex-1 text-body font-semibold">{t('publicationPage.history')}</span>
                <Icon name="chevron-right" size={18} className="shrink-0 text-ink-3 rtl:-scale-x-100" />
              </button>
            )}
            <div className="grid grid-cols-1 gap-3 @min-[480px]:grid-cols-2">{cards.map(tile)}</div>
          </>
        )}
      </div>
      {figures && preview && <ShareDialog figures={figures} ids={preview} onClose={stop} />}
    </>
  );
}
