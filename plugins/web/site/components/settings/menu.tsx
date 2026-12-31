'use client';

// The groups of Settings: the app's rows, with the pod's own in place of the account's.
import type { ReactNode } from 'react';
import { useNewsServer } from '@/components/news-server/screen-data';
import { useNewsSign } from '@/components/news-server/sign';
import { usePost } from '@/components/session';
import { confirm } from '@/components/ui/confirm';
import { PaneHeader } from '@/components/shell/panes';
import { Row, RowGroup } from '@/components/ui/row-group';
import { useRead, type Read, type Reads, type StatusReply } from '@/lib/api';
import { currentTextSize, type TextSize } from '@/lib/appearance';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';
import { newsState } from '@/lib/news-state';
import { toast } from '@/lib/toast';
import { reportUrl, type SettingsPage } from './logic';
import { ExternalRow, useStored } from './parts';
import { StatusCard } from './status-card';

export const SIZE_KEYS: Record<TextSize, string> = {
  compact: 'display.textSizeStepCompact',
  default: 'display.textSizeStepDefault',
  large: 'display.textSizeStepLarge',
  larger: 'display.textSizeStepLarger',
};

const SITE = 'https://mera.news';
const SOURCE = 'https://github.com/Mera-News/mera-news-pod';

type Open = (page: SettingsPage) => void;

function NewsRow({ current, open }: { current: boolean; open: Open }) {
  const { health, server, sources, loading } = useNewsServer();
  const alert = useNewsSign()?.alert;
  const state = health && !loading ? newsState(health, server, sources) : 'checking';
  // Only its own screen asks a server elsewhere, so before that there is nothing to say here.
  const value = state === 'checking' ? undefined : t(`web.newsServer.screen.state.${state}`);
  return <Row icon="dns" title={t('web.settings.news')} value={value} dot={alert} current={current} chevron={useLayout().panes === 1} onClick={() => open('server')} />;
}

async function share() {
  try {
    if (navigator.share) return await navigator.share({ url: SITE });
    await navigator.clipboard.writeText(SITE);
    toast({ tone: 'success', title: t('web.settings.help.copied') });
  } catch {
    // A sheet that was closed is nothing to report.
  }
}

export function SettingsMenu({ status, current, open }: { status: Read<StatusReply>; current: SettingsPage | null; open: Open }): ReactNode {
  const post = usePost();
  const update = useRead<Reads['/api/update/']>('/api/update/').data;
  const running = useRead<Reads['/api/keep-running/']>('/api/keep-running/').data;
  // Beside the list its page is in sight, so a row has no arrow.
  const alone = useLayout().panes === 1;
  useStored('mera-text-size');
  const version = status.data?.version ?? update?.version ?? null;
  const row = (id: SettingsPage, icon: string, title: string, more?: { value?: string; dot?: boolean }) => (
    <Row icon={icon} title={title} current={current === id} chevron={alone} onClick={() => open(id)} {...more} />
  );
  const signOut = async () => {
    const yes = await confirm({
      title: t('web.settings.signOut.ask'),
      body: t(running?.app ? 'web.settings.signOut.icon' : 'web.settings.signOut.assistant'),
      confirm: t('web.settings.signOut.confirm'),
    });
    if (!yes) return;
    try {
      await post('/api/sign-out/', {});
      // The pod no longer knows this tab: reloading shows the page that asks for a new link.
      location.reload();
    } catch (e) {
      toast({ tone: 'error', title: e instanceof Error ? e.message : t('common.tryAgain') });
    }
  };
  return (
    <>
      <PaneHeader title={t('tabs.settings')} />
      <div className="flex w-full max-w-[680px] flex-col gap-5 px-3">
        <StatusCard read={status} onOpen={(p) => open(p as SettingsPage)} />
        <RowGroup title={t('you.settings.groupGeneral')}>
          {row('display', 'text-fields', t('display.screenTitle'), { value: t(SIZE_KEYS[currentTextSize()]) })}
          {row('notifications', 'notifications-none', t('preferences.notifications'))}
        </RowGroup>
        <RowGroup title={t('web.settings.groups.newsAi')}>
          <NewsRow current={current === 'server'} open={open} />
          {row('ai', 'verified-user', t('web.settings.ai.title'))}
          {row('apps', 'cable', t('web.settings.apps.title'))}
          {row('reading', 'schedule', t('web.settings.reading.title'))}
        </RowGroup>
        <RowGroup title={t('web.settings.groups.privacy')}>{row('data', 'folder-open', t('you.settings.yourData'))}</RowGroup>
        <RowGroup>{row('startup', 'computer', t('web.settings.groups.computer'), { dot: !!(update?.supervised && update.latest) })}</RowGroup>
        <RowGroup title={t('settings.groupHelp')}>
          <ExternalRow icon="help-outline" title={t('preferences.faq')} href={`${SITE}/faq`} />
          <ExternalRow icon="forum" title={t('support.askReddit')} href="https://www.reddit.com/r/meranews/" />
          <ExternalRow icon="bug-report" title={t('preferences.reportBug')} href={reportUrl(version, status.data?.problems ?? [])} />
          <Row icon="ios-share" title={t('settings.shareApp')} onClick={() => void share()} />
          {row('guides', 'school', t('tutorials.entryRow'))}
        </RowGroup>
        <div className="rounded-group bg-surface p-1">
          <Row title={t('web.settings.signOut.row')} onClick={() => void signOut()} />
        </div>
        <footer className="flex flex-col items-center gap-2 py-3 text-center">
          <ul className="flex flex-wrap justify-center gap-x-3 text-small text-ink-2">
            {[
              [t('preferences.privacyPolicy'), `${SITE}/privacy`],
              [t('preferences.termsOfService'), `${SITE}/terms`],
              [t('preferences.contentPolicy'), `${SITE}/content-policy`],
              [t('web.settings.footer.source'), SOURCE],
            ].map(([label, href]) => (
              <li key={href}>
                <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center hover:underline">
                  {label}
                </a>
              </li>
            ))}
          </ul>
          <p className="text-caption text-ink-3">{version ? t('you.settings.version', { version }) : t('web.settings.footer.legal')}</p>
        </footer>
      </div>
    </>
  );
}
