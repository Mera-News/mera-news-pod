'use client';

import { Dialog } from '@base-ui/react/dialog';
import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { ChatPanel } from '@/components/chat/panel';
import { MeraButton } from '@/components/chat/button';
import { AddFactStep } from '@/components/facts/add-step';
import { FollowStep } from '@/components/follow/step';
import { ExportSheet } from '@/components/library/export-sheet';
import { useApi, useConnection } from '@/components/session';
import { SetupArea } from '@/components/setup/area';
import { SetupHost } from '@/components/setup/host';
import { ConfirmHost } from '@/components/ui/confirm';
import { PAGE_AREA, Sheet, theField } from '@/components/ui/sheet';
import { Toaster } from '@/components/ui/toaster';
import { remember, TAB_PATHS, useAddress } from '@/lib/address';
import type { Prefs } from '@/lib/api';
import { closeChat, useChatRequest } from '@/lib/chat';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';
import { closeSheet, useSheet } from '@/lib/sheets';
import { useSetup } from '@/lib/setup';
import { cn } from '@/lib/utils';
import { Rail } from './rail';
import { TabBar } from './tab-bar';

/** The dialogs any page may ask for. */
function Sheets() {
  const sheet = useSheet();
  const { path, go } = useAddress();
  // Leaving the page takes its dialog with it.
  useEffect(() => closeSheet, [path]);
  if (!sheet) return null;
  if (sheet.kind === 'export') return <ExportSheet what={sheet.what} storyId={sheet.storyId} filter={sheet.filter} onClose={closeSheet} />;
  // On its own tab, what was just made opens in its place.
  const made = (tab: string, patch: Record<string, string | null>) => {
    closeSheet();
    if (path === tab) go({ ...patch, add: null });
  };
  return (
    <Sheet open onClose={closeSheet} initialFocus={theField}>
      <SetupArea name="dialog">
        <Dialog.Title className="sr-only">{t(sheet.kind === 'follow' ? 'meraHints.stories.follow' : 'facts.addFact')}</Dialog.Title>
        {sheet.kind === 'follow' ? (
          <FollowStep host="dialog" article={sheet.article} onClose={closeSheet} onFollowed={(id) => made('/stories/', { story: id })} />
        ) : (
          <AddFactStep host="dialog" onClose={closeSheet} onSaved={(id) => made('/', { fact: id })} />
        )}
      </SetupArea>
    </Sheet>
  );
}

let opened = false;
/** Once a visit, a bare address opens the tab chosen in Settings > Display > "Open on". */
function useOpeningTab(path: string) {
  const get = useApi();
  const router = useRouter();
  const connection = useConnection();
  const done = connection.kind === 'ready' && connection.status.firstRun?.step === 'done';
  useEffect(() => {
    const bare = () => location.pathname === '/' && !location.search;
    // The first run's screens are no visit yet: a tab left open through an update comes in over /start/.
    if (opened || path === '/start/') return;
    opened = true;
    if (!done || !bare()) return;
    void get<Prefs>('/api/prefs/').then(
      ({ startupTab }) => {
        if (startupTab !== 'feed' && bare()) router.replace(TAB_PATHS[startupTab === 'explore' ? 'world' : startupTab]);
      },
      // No answer: the Feed it is.
      () => undefined,
    );
  }, [path, done, get, router]);
}

/** Rail, page, docked chat, the Mera button, sheets and toasts. */
export interface FrameProps {
  children: ReactNode;
}
export function Frame({ children }: FrameProps): ReactNode {
  const address = useAddress();
  const layout = useLayout();
  const setup = useSetup().on;
  const chat = useChatRequest();
  // The chat takes the whole window there: nothing under it may be reached.
  const covered = !!chat && layout.phone;
  // Back then closes the chat and leaves the page as it was.
  // shortcut: after the close button one Back does nothing; take the entry out there when readers notice.
  useEffect(() => {
    if (!covered) return;
    history.pushState(null, '', location.href);
    window.addEventListener('popstate', closeChat);
    return () => window.removeEventListener('popstate', closeChat);
  }, [covered]);
  useOpeningTab(address.path);
  // Where each tab was left, so the rail can take the reader back there.
  useEffect(() => remember(location.pathname + location.search));
  // The first run's screens have no rail.
  if (address.path === '/start/')
    return (
      <>
        <main id={PAGE_AREA} className="relative min-h-0 flex-1 overflow-y-auto">
          {children}
          <Toaster />
        </main>
        <ConfirmHost />
      </>
    );
  return (
    <>
      <div className="relative flex min-h-0 w-full flex-1">
        {layout.rail !== 'none' && <Rail />}
        {/* Setup's card: a column before the page from 1024, else under it. */}
        <div inert={covered} className="flex min-w-0 flex-1 flex-col min-[1024px]:flex-row">
          {/* Clipped sideways: the Mera button stands half off the edge on a phone's Settings pages. */}
          <main id={PAGE_AREA} className="relative min-h-0 min-w-0 flex-1 overflow-x-clip">
            {children}
            {!setup && !chat && <MeraButton />}
            <Toaster />
          </main>
          <div className="shrink-0 overflow-y-auto empty:hidden max-md:mb-[calc(3.5rem+env(safe-area-inset-bottom))] min-[1024px]:order-first min-[1024px]:w-[360px]">
            <SetupHost />
          </div>
        </div>
        {chat && (
          <div
            className={cn(
              'bg-base',
              layout.docked === 'chat'
                ? 'min-h-0 w-[400px] shrink-0 border-s border-line'
                : layout.phone
                  ? 'fixed inset-0 z-30'
                  : 'absolute inset-y-0 end-0 z-30 w-[400px] border-s border-line shadow-[0_8px_16px_rgb(0_0_0/0.35)]',
            )}
          >
            <ChatPanel />
          </div>
        )}
      </div>
      {layout.phone && <TabBar inert={covered} />}
      <Sheets />
      <ConfirmHost />
    </>
  );
}
