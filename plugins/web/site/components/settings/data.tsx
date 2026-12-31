'use client';

// Your data: what is on this computer, taking it with you, and the app's three clears.
import { useState, type ReactNode } from 'react';
import { size } from '@/components/news-server/screen-words';
import { Problem } from '@/components/settings/ai-form';
import { useOwnSources } from '@/components/source-progress';
import { confirm } from '@/components/ui/confirm';
import { Icon } from '@/components/ui/icon';
import { Row, RowGroup, SwitchRow } from '@/components/ui/row-group';
import { RowSkeleton } from '@/components/ui/skeleton';
import { aiLine } from '@/lib/ai-words';
import { useRead, useWrite, type DataView, type ExportFile, type StatusReply } from '@/lib/api';
import { t } from '@/lib/i18n';
import { toast } from '@/lib/toast';
import { Screen, store, useAct, useStored } from './parts';

/** The fact page reads this: '1' stops its question before a topic is deleted. */
const SKIP_CONFIRM = 'fact_topic_delete_skip_confirm';

type What = 'profile' | 'history' | 'feed';
const CLEARS: { what: What; icon: string; title: string; hint: string; body: string; done: [string, string] }[] = [
  { what: 'profile', icon: 'person-outline', title: 'manageData.clearProfileTitle', hint: 'manageData.clearProfileHint', body: 'web.settings.data.profileBody', done: ['manageData.deletedTitle', 'manageData.deletedDescription'] },
  { what: 'feed', icon: 'delete-outline', title: 'manageData.clearFeedCacheTitle', hint: 'manageData.clearFeedCacheHint', body: 'manageData.clearFeedCacheBody', done: ['manageData.feedCacheClearedTitle', 'manageData.feedCacheClearedBody'] },
  { what: 'history', icon: 'history', title: 'manageData.clearHistoryTitle', hint: 'manageData.clearHistoryHint', body: 'web.settings.data.historyBody', done: ['manageData.deletedTitle', 'manageData.deletedDescription'] },
];

function download(file: ExportFile) {
  const url = URL.createObjectURL(new Blob([file.text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function DataScreen({ status, onTables }: { status: StatusReply | null; onTables: () => void }): ReactNode {
  const data = useRead<DataView>('/api/data/');
  const write = useWrite();
  const exporting = useAct();
  const own = useOwnSources();
  const [clearing, setClearing] = useState<What | null>(null);
  const ask = useStored(SKIP_CONFIRM) !== '1';
  const d = data.data;
  const mera = status?.dataServer.host === 'api.mera.news';
  const ai = status?.ai;

  const exportHistory = () => {
    // The pod keeps a visit for 30 days: none kept, nothing to export.
    if (d?.rows.find((r) => r.key === 'publication_visits')?.count === 0) {
      return toast({ tone: 'info', title: t('manageData.exportHistoryEmptyTitle'), body: t('manageData.exportHistoryEmptyDescription') });
    }
    void exporting.run(async () => download(await write<ExportFile>('/api/data/export/', { windowNote: t('manageData.exportHistoryWindowNote', { count: 30 }) })));
  };
  const clear = async (c: (typeof CLEARS)[number]) => {
    if (clearing) return;
    const yes = await confirm({ title: t(c.title), body: t(c.body), confirm: t('common.delete'), danger: true });
    if (!yes) return;
    setClearing(c.what);
    try {
      await write('/api/data/clear/', { what: c.what });
      toast({ tone: 'success', title: t(c.done[0]), body: t(c.done[1]) });
      await data.reload();
    } catch {
      toast({ tone: 'error', title: t('manageData.errorTitle'), body: t('manageData.errorDescription') });
    } finally {
      setClearing(null);
    }
  };

  return (
    <Screen title={t('you.settings.yourData')}>
      {d ? (
        <section className="flex flex-col gap-2 rounded-group bg-surface p-4">
          <h3 className="text-body font-semibold">{t('manageData.meterTitle')}</h3>
          <p className="text-small text-ink-2">{d.freeBytes === null ? t('manageData.meterUsedOnly', { used: size(d.bytes) }) : t('manageData.meterLine', { used: size(d.bytes), free: size(d.freeBytes) })}</p>
          {d.freeBytes !== null && (
            <div aria-hidden className="h-2 rounded-full bg-line">
              <div className="h-full min-w-1 rounded-full bg-ink-2" style={{ width: `${(d.bytes / (d.bytes + d.freeBytes || 1)) * 100}%` }} />
            </div>
          )}
          <p className="flex flex-wrap justify-between gap-x-3 text-body">
            <span>{t('web.settings.data.database')}</span>
            <span className="text-ink-2 tabular-nums">{size(d.bytes)}</span>
          </p>
        </section>
      ) : data.error ? (
        <Problem error={data.error} />
      ) : (
        <RowSkeleton count={2} />
      )}

      <details className="group rounded-group bg-surface p-1">
        <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-chip px-3 text-body hover:bg-raised">
          {t('manageData.keeps.title')}
          <Icon name="expand-more" className="shrink-0 text-ink-3 group-open:rotate-180" />
        </summary>
        <div className="flex flex-col gap-2 px-3 pb-3 text-small">
          <p>{t('web.settings.data.keepsHere')}</p>
          {mera && <p>{t('manageData.keeps.topics')}</p>}
          {ai && <p>{aiLine(ai, own)}</p>}
          <a href="https://mera.news/privacy" target="_blank" rel="noopener noreferrer" className="self-start font-semibold underline underline-offset-2">
            {t('manageData.keeps.privacyLink')}
          </a>
        </div>
      </details>

      <RowGroup title={t('manageData.lookAndTake')}>
        <Row icon="storage" title={t('observability.title')} caption={t('manageData.onPhoneHint')} onClick={onTables} />
        <Row icon="ios-share" title={t('manageData.exportHistoryTitle')} caption={t('manageData.exportHint')} onClick={exportHistory} />
      </RowGroup>
      <Problem error={exporting.error} />

      <RowGroup title={t('manageData.deleteGroup')}>
        {CLEARS.map((c) => (
          <Row key={c.what} icon={c.icon} title={t(c.title)} caption={t(c.hint)} value={clearing === c.what ? t('web.settings.data.busy') : undefined} onClick={() => void clear(c)} />
        ))}
        <SwitchRow title={t('manageData.askBeforeTopicDelete')} caption={t('manageData.askBeforeTopicDeleteHint')} on={ask} onChange={(on) => store(SKIP_CONFIRM, on ? null : '1')} />
      </RowGroup>
    </Screen>
  );
}
