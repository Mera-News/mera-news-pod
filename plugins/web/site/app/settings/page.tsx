'use client';

// Settings: the groups, the picked screen, and the third level where a screen has one.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { GuidesMenu } from '@/components/guides/menu';
import { GuidePlayer } from '@/components/guides/player';
import { NewsServerPublications } from '@/components/news-server/publications';
import { useVisibleEvery } from '@/components/news-server/screen-data';
import { NewsServerScreen } from '@/components/news-server/server-screen';
import { NewsSourceScreen } from '@/components/news-server/source-screen';
import { AiScreen } from '@/components/settings/ai';
import { AppsScreen } from '@/components/settings/apps';
import { ComputerScreen } from '@/components/settings/computer';
import { DataScreen } from '@/components/settings/data';
import { DisplayScreen } from '@/components/settings/display';
import { placeOf, type SettingsPage } from '@/components/settings/logic';
import { SettingsMenu } from '@/components/settings/menu';
import { NotificationsScreen } from '@/components/settings/notifications';
import { Stopped } from '@/components/settings/parts';
import { ReadingScreen } from '@/components/settings/reading';
import { TablesScreen } from '@/components/settings/tables';
import { Panes } from '@/components/shell/panes';
import { Empty } from '@/components/ui/empty';
import { useOwnSources } from '@/components/source-progress';
import { useAddress } from '@/lib/address';
import { useRead, type StatusReply } from '@/lib/api';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';

/** Every key a screen or its third level keeps. */
const CLOSED = { view: null, table: null, guide: null, show: null, add: null };

export default function SettingsRoute() {
  const { get, go } = useAddress();
  const { panes } = useLayout();
  const own = useOwnSources();
  const status = useRead<StatusReply>('/api/status/', { live: true });
  const reload = status.reload;
  const [removed, setRemoved] = useState(false);
  // The news server has nothing to list, so its screen stands alone unless the address asks for the list.
  const [bare, setBare] = useState(false);
  // The last and next read times move on, and a pod that stopped is noticed.
  useVisibleEvery(removed ? null : status.data?.readingNow ? 3000 : 30_000, reload);
  useEffect(() => {
    const refresh = (e: Event) => {
      if ((e as CustomEvent).detail === 'you') void reload();
    };
    window.addEventListener('mera:refresh', refresh);
    return () => window.removeEventListener('mera:refresh', refresh);
  }, [reload]);

  const place = placeOf(get, panes, own);
  const open = useCallback((page: string) => go({ page, ...CLOSED }), [go]);
  const table = get('table');
  const guide = get('guide');

  const screens: Record<SettingsPage, () => ReactNode> = {
    display: () => <DisplayScreen />,
    notifications: () => <NotificationsScreen />,
    source: () => <NewsSourceScreen />,
    server: () => <NewsServerScreen onBare={setBare} />,
    ai: () => <AiScreen status={status} />,
    apps: () => <AppsScreen connected={!!status.data?.agent} onConnected={() => void reload()} />,
    reading: () => <ReadingScreen status={status} onOpen={open} />,
    data: () => <DataScreen status={status.data} onTables={() => go({ view: 'tables', table: null })} />,
    // Three addresses, one screen.
    startup: () => <ComputerScreen onDone={() => setRemoved(true)} />,
    update: () => <ComputerScreen onDone={() => setRemoved(true)} />,
    remove: () => <ComputerScreen onDone={() => setRemoved(true)} />,
    guides: () => <GuidesMenu onOpen={(id) => go({ guide: id })} />,
  };

  const detail =
    place.detail === 'publications' && !(bare && get('view') !== 'publications') ? (
      <NewsServerPublications />
    ) : place.detail === 'tables' ? (
      <Stopped value={!!status.error}>
        <TablesScreen status={status.data} table={table} onTable={(next) => go({ table: next })} />
      </Stopped>
    ) : place.detail === 'guide' ? (
      <GuidePlayer key={guide} id={guide!} />
    ) : null;
  const detailBack = () => go(place.detail === 'publications' ? { view: null, show: null, add: null } : place.detail === 'tables' ? (table ? { table: null } : { view: null }) : { guide: null });

  // The pod is gone with it: nothing on this page can answer any more.
  if (removed) return <Empty icon="check-circle" title={t('web.settings.remove.done')} className="h-full" />;
  return (
    <Panes
      template="settings"
      depth={place.depth}
      levels={[
        { id: 'groups', label: t('tabs.settings'), node: <SettingsMenu status={status} current={panes > 1 ? place.row : null} open={open} /> },
        {
          id: 'screen',
          label: t('web.settings.screen'),
          node: place.screen && (
            <Stopped key={place.screen} value={!!status.error}>
              {screens[place.screen]()}
            </Stopped>
          ),
          empty: !place.screen,
          parent: () => go({ page: null, ...CLOSED }),
        },
        { id: 'detail', label: t('web.settings.detail'), node: detail, empty: !detail, parent: detailBack },
      ]}
    />
  );
}
