'use client';

// Explore: the tabs, the open tab's headlines and the open article or publication, side by side when there
// is room. On one pane it is the app's own screen: row, chips, headlines.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AddField, type Added } from '@/components/explore/add-field';
import { HeadlineList, useHeadlines, type Sort } from '@/components/explore/headlines';
import { moved, positionAfter, tabAt } from '@/components/explore/logic';
import { TabList, tabMark } from '@/components/explore/tab-list';
import { EmptyScene } from '@/components/glyphs/empty-scene';
import { ReaderPane } from '@/components/reader/pane';
import { useApi } from '@/components/session';
import { SetupArea } from '@/components/setup/area';
import { PaneHeader, Panes, type Level } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { ChipRow } from '@/components/ui/chip-row';
import { Empty } from '@/components/ui/empty';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { Menu, MenuItem } from '@/components/ui/menu';
import { PillSwitch } from '@/components/ui/pill-switch';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useAddress } from '@/lib/address';
import { useWrite, type ExploreTab, type ExploreTabs, type Side, type Writes } from '@/lib/api';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';
import { useSetup } from '@/lib/setup';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

/** Nothing open in the last pane. */
const CLOSED = { article: null, from: null, publication: null, name: null, country: null, pub: null };

// Where each side was left, and the one order for every page: for the visit only.
const openOn: Partial<Record<Side, string>> = {};
let keptSort: Sort = 'headlines';

const couldNotSave = () => toast({ tone: 'error', title: t('you.sources.saveError') });
/** A write or an Undo can answer after the reader has left: the address is then another page's. */
const here = () => location.pathname.startsWith('/explore');

function useTabs() {
  const get = useApi();
  const [tabs, setTabs] = useState<ExploreTabs | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      const next = await get<ExploreTabs>('/api/explore/');
      setTabs(next);
      return next;
    } catch {
      setFailed(true);
      return null;
    }
  }, [get]);
  useEffect(() => void load(), [load]);
  return { tabs, setTabs, failed, load };
}

export default function ExplorePage() {
  const { get, go } = useAddress();
  const { panes } = useLayout();
  const setup = useSetup();
  const post = useWrite();
  const { tabs, setTabs, failed, load } = useTabs();
  const side: Side = get('side') === 'publications' || (!get('side') && setup.step === 'trust') ? 'publications' : 'places';
  const own = tabs?.[side] ?? [];
  const at = tabAt(get('tab'), own.length);
  const tab = own[at] ?? null;
  if (tab) openOn[side] = tab.id;

  const [sort, setSort] = useState<Sort>(keptSort);
  const sorts = tab?.kind === 'country' || tab?.kind === 'publication';
  const list = useHeadlines(tab?.id ?? null, sorts ? sort : 'headlines');
  // Kept while a new order loads, so the button does not blink.
  const sortable = useRef<Record<string, boolean>>({});
  if (tab && list.page) sortable.current[tab.id] = list.page.sortable;

  const article = get('article');
  const reading = !!(article || get('publication') || get('name'));
  // The first story stands in the third pane until one is picked, and stays while it is listed.
  const first = useRef<string | null>(null);
  if (!first.current || !list.items.some((a) => a.id === first.current)) first.current = list.items[0]?.id ?? null;
  const shows = panes === 3 && !setup.on;
  const preview = shows ? first.current : null;

  // Setup asks for a place, then a publication, with the field open until something is in.
  const asking = setup.step === 'live' && side === 'places' ? 'live' : setup.step === 'trust' && side === 'publications' ? 'trust' : null;
  const [field, setField] = useState<{ side: Side; open: boolean } | null>(null);
  const adding = field?.side === side ? field.open : !!asking && !setup.state?.added[asking];

  const { refresh } = list;
  useEffect(() => {
    const again = (e: Event) => (e as CustomEvent).detail === 'world' && refresh();
    window.addEventListener('mera:refresh', again);
    return () => window.removeEventListener('mera:refresh', again);
  });

  const now = useRef({ tabs, side, at });
  now.current = { tabs, side, at };
  /** Takes a new set of tabs; the open one stays open wherever it went. */
  const apply = (next: ExploreTabs) => {
    const was = now.current;
    setTabs(next);
    if (!was.tabs) return;
    const to = positionAfter(was.tabs[was.side].map((x) => x.id), next[was.side].map((x) => x.id), was.at);
    if (to !== was.at && here()) go({ tab: String(to) }, { replace: true });
  };

  const pick = (i: number) => {
    if (i !== at) return go({ tab: String(i), ...CLOSED });
    refresh();
    go({ tab: String(i), ...CLOSED }, { replace: true });
  };
  const turn = (next: Side) => {
    const to = tabs?.[next].findIndex((x) => x.id === openOn[next]) ?? -1;
    go({ side: next, tab: to > 0 ? String(to) : null, ...CLOSED }, { replace: true });
  };
  const remove = async (gone: ExploreTab) => {
    try {
      const { undo, ...next } = await post<Writes['/api/explore/remove/'][1]>('/api/explore/remove/', { side, id: gone.id });
      apply(next);
      const undos = [undo];
      // In setup a pick added a tab and a star, so its x takes both back, and Undo puts both back.
      if (setup.step === 'trust' && gone.publisherId) {
        try {
          undos.push((await post<Writes['/api/publications/set/'][1]>('/api/publications/set/', { publisherId: gone.publisherId, name: gone.label, country: null, choice: 'none' })).undo);
        } catch {
          // The tab is gone and only the star stayed.
          couldNotSave();
        }
      }
      toast({
        tone: 'success',
        title: t('explore.pageRemoved', { name: gone.label }),
        undo: async () => {
          for (const each of undos) await post('/api/undo/', { undo: each });
          const back = await load();
          if (back) apply(back);
        },
      });
    } catch {
      couldNotSave();
    }
  };
  const move = (id: string, to: number) => {
    if (!tabs) return;
    const ids = moved(tabs[side].map((x) => x.id), id, to);
    apply({ ...tabs, [side]: ids.map((i) => tabs[side].find((x) => x.id === i)!) });
    post<ExploreTabs>('/api/explore/order/', { side, ids }).then(apply, () => {
      couldNotSave();
      void load().then((back) => back && apply(back));
    });
  };
  const added = ({ side: to, open, tabs: next }: Added) => {
    if (next) setTabs(next);
    if (here()) go({ side: to, tab: String(open), ...CLOSED });
  };
  const close = () => setField({ side, open: false });

  const addField = (props: { inline?: boolean; panelClassName?: string }) => (
    <AddField side={side} open onClose={close} onAdded={added} autoFocus={field?.open === true || !asking} className="w-full" {...props} />
  );
  const addButton = (
    <SetupArea name="explore.add" light={!adding}>
      <IconButton
        icon={side === 'places' ? 'add-place' : 'add-publication'}
        label={t(side === 'places' ? 'explore.addPlace' : 'explore.addPublication')}
        onClick={() => setField({ side, open: true })}
        className="border border-line"
      />
    </SetupArea>
  );
  const sides = (
    <SetupArea name="other" className="min-w-0 flex-1">
      <PillSwitch<Side>
        label={t('tabs.exploreTitle')}
        value={side}
        onChange={turn}
        fill
        options={[
          { value: 'places', label: t('explore.sides.places') },
          { value: 'publications', label: t('explore.sides.publications') },
        ]}
        // A large text size must not cut a side's name on a narrow window.
        className="min-w-0 flex-1 max-md:[&_[role=tab]]:text-[length:min(0.9375rem,16px)]"
      />
    </SetupArea>
  );
  const search = () => go({}, { path: '/search/' });
  const failedTabs = (
    <Empty
      scene="failed"
      title={t('explore.serverUnavailable')}
      action={
        <Button variant="outline" size="sm" onClick={() => void load()}>
          {t('common.retry')}
        </Button>
      }
    />
  );

  const sortMenu = sorts && tab && sortable.current[tab.id] && (
    <SortMenu
      value={sort}
      onChange={(next) => {
        keptSort = next;
        setSort(next);
      }}
    />
  );
  const reload = <IconButton icon="refresh" label={t('floatingChat.requestUnblock.refreshButton')} onClick={refresh} disabled={!tab || list.busy} />;

  const about = !!tab?.publisherId && get('publication') === tab.publisherId;
  const headlines = (
    <>
      {tab?.kind === 'publication' && tab.publisherId && (
        <div className="shrink-0 px-1 md:px-2">
          <button
            type="button"
            onClick={() => {
              if (!setup.blocked('publication')) go({ ...CLOSED, publication: tab.publisherId! });
            }}
            aria-current={about || undefined}
            className={cn('relative flex min-h-12 w-full cursor-pointer items-center gap-3 border-b border-line px-3 text-start text-body hover:bg-raised', about && 'bg-raised')}
          >
            {about && <span aria-hidden className="pointer-events-none absolute inset-y-3 start-0 w-0.5 bg-ink" />}
            <Icon name="info-outline" size={20} className="shrink-0 text-ink-2" />
            <span className="min-w-0 flex-1">{t('publicationPage.aboutSourceA11y', { source: tab.label })}</span>
            <Icon name="chevron-right" size={18} className="shrink-0 rtl:-scale-x-100" />
          </button>
        </div>
      )}
      <SetupArea name="explore.list">
        {tab ? (
          <HeadlineList key={tab.id} tab={tab} sort={sorts ? sort : 'headlines'} list={list} selected={article} preview={reading ? null : preview} onOpen={(a) => go({ ...CLOSED, article: a.id })} />
        ) : !tabs ? (
          failed ? null : <RowSkeleton count={5} />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-12 text-center">
            <EmptyScene kind="publication" />
            <p className="text-title">{t('explore.noPublications')}</p>
            {!adding && (
              <Button variant="outline" onClick={() => setField({ side, open: true })}>
                {t('explore.addPublication')}
              </Button>
            )}
          </div>
        )}
      </SetupArea>
    </>
  );

  const reader: Level = {
    id: 'reader',
    label: t('web.article.pane'),
    node: <ReaderPane preview={preview ? { id: preview } : null} />,
    // The third pane keeps its place while the tabs and the first list load.
    empty: !reading && !preview && !(shows && ((!tabs && !failed) || (!!tab && !list.page && !list.error))),
    parent: () => go(CLOSED),
  };

  if (panes === 1) {
    const main = (
      <>
        <PaneHeader
          start={
            <div className="flex w-full min-w-0 flex-col gap-2">
              <div className="flex min-h-11 items-center gap-2">
                {adding ? (
                  // The matches lie under the chips, when there are any.
                  <SetupArea name="explore.add" className="w-full" light={false}>
                    {addField({ panelClassName: own.length ? 'mt-14' : undefined })}
                  </SetupArea>
                ) : (
                  <>
                    <SetupArea name="other">
                      <IconButton icon="search" label={t('world.search.placeholder')} onClick={search} />
                    </SetupArea>
                    {sides}
                    {addButton}
                  </>
                )}
              </div>
              {own.length > 0 && (
                <div className="flex items-center gap-1">
                  <div className="min-w-0 flex-1">
                    <SetupArea name="explore.tabs">
                      <ChipRow
                        label={t(`explore.sides.${side}`)}
                        value={tab?.id ?? null}
                        chips={own.map((x) => ({ id: x.id, label: x.label, removable: x.removable, ...tabMark(x) }))}
                        onPick={(id) => pick(own.findIndex((x) => x.id === id))}
                        onRemove={(id) => void remove(own.find((x) => x.id === id)!)}
                        onMove={move}
                      />
                    </SetupArea>
                  </div>
                  {sortMenu}
                  {reload}
                </div>
              )}
            </div>
          }
        />
        {failed && !tabs ? failedTabs : headlines}
      </>
    );
    return <Panes depth={reading ? 1 : 0} levels={[{ id: 'explore', label: t('tabs.exploreTitle'), node: main }, reader]} />;
  }

  // In setup the field and its matches are the second pane.
  const asked = setup.on && adding;
  // One field at a time: search is away while something is being added.
  const menu = (
    <>
      <PaneHeader start={<div className="flex w-full min-w-0">{sides}</div>} />
      {!asked && (
        <div className="flex shrink-0 items-center justify-end gap-2 px-5 pb-2">
          {adding ? (
            addField({})
          ) : (
            <>
              <div className="min-w-0 flex-1">
                <SetupArea name="other">
                  <button type="button" onClick={search} className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-full border border-line px-3.5 text-start text-body text-ink-3 hover:border-ink-3">
                    <Icon name="search" size={18} />
                    <span className="min-w-0 truncate">{t('world.search.placeholder')}</span>
                  </button>
                </SetupArea>
              </div>
              {addButton}
            </>
          )}
        </div>
      )}
      {tabs ? (
        <SetupArea name="explore.tabs">
          <TabList label={t(`explore.sides.${side}`)} tabs={own} open={at} onPick={pick} onRemove={(x) => void remove(x)} onMove={move} />
        </SetupArea>
      ) : (
        !failed && <RowSkeleton count={4} />
      )}
    </>
  );
  const second = asked ? (
    <>
      <SetupArea name="explore.add" light={false}>
        <div className="p-4">{addField({ inline: side !== 'places' })}</div>
      </SetupArea>
      {/* World's news stands under the first question, as on the phone. */}
      {side === 'places' && headlines}
    </>
  ) : failed && !tabs ? (
    failedTabs
  ) : (
    <>
      <PaneHeader
        title={tab?.label}
        end={
          tab && (
            <>
              {sortMenu}
              {reload}
            </>
          )
        }
      />
      {headlines}
    </>
  );
  return (
    <Panes
      template="explore"
      depth={reading ? 2 : get('tab') !== null || asked ? 1 : 0}
      levels={[
        { id: 'tabs', label: t(`explore.sides.${side}`), node: menu },
        { id: 'headlines', label: tab?.label ?? t('tabs.exploreTitle'), node: second, parent: () => go(CLOSED) },
        reader,
      ]}
    />
  );
}

/** One button; the two orders are only in the open menu. */
function SortMenu({ value, onChange }: { value: Sort; onChange(next: Sort): void }) {
  return (
    <Menu
      label={t('web.explore.sort')}
      trigger={
        <button type="button" aria-label={t('web.explore.sort')} title={t('web.explore.sort')} className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-surface">
          <Icon name="sort" size={20} />
        </button>
      }
    >
      <MenuItem label={t('sources.topHeadlines')} checked={value === 'headlines'} onClick={() => onChange('headlines')} />
      <MenuItem label={t('publicationPage.latest')} checked={value === 'latest'} onClick={() => onChange('latest')} />
    </Menu>
  );
}
