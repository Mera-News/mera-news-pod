'use client';

// What's on this computer: the figures, one row per stored table, and a table's rows.
import { useState, type ReactNode } from 'react';
import { clock } from '@/components/news-server/screen-words';
import { Problem } from '@/components/settings/ai-form';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Row, RowGroup } from '@/components/ui/row-group';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useRead, type DataView, type Page, type StatusReply, type TableRow } from '@/lib/api';
import { day, number } from '@/lib/format';
import { t } from '@/lib/i18n';
import { toast } from '@/lib/toast';
import { tableName } from './logic';
import { Screen } from './parts';

const PAGE = 50;

const when = (iso: string | null) => (iso ? `${day(iso)}, ${clock(iso)}` : t('observability.never'));

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-group bg-surface p-3">
      <dt className="text-small text-ink-2">{label}</dt>
      <dd className="text-title tabular-nums">{value}</dd>
    </div>
  );
}

/** One page of rows; the last one asks for the next. */
function Rows({ table, after, last, onMore }: { table: string; after: string | null; last: boolean; onMore: (cursor: string) => void }) {
  const read = useRead<Page<TableRow>>(`/api/data/table/?key=${encodeURIComponent(table)}${after === null ? '' : `&after=${encodeURIComponent(after)}`}`);
  if (!read.data) {
    if (!read.error) return <RowSkeleton count={4} />;
    return (
      <div className="flex flex-col items-start gap-2">
        <Problem error={read.error} />
        <Button variant="outline" size="sm" onClick={() => void read.reload()}>
          {t('common.retry')}
        </Button>
      </div>
    );
  }
  const { items, cursor } = read.data;
  if (!items.length && after === null) return <p className="text-body text-ink-2">{t('tableDetail.tableEmpty')}</p>;
  return (
    <>
      {items.map((row, i) => (
        <dl key={String(row.id ?? i)} className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-group bg-surface p-3 text-small">
          {Object.entries(row).map(([column, value]) => (
            <div key={column} className="contents">
              <dt className="break-words text-ink-3">{column}</dt>
              <dd className="line-clamp-4 break-all">{String(value ?? '')}</dd>
            </div>
          ))}
        </dl>
      ))}
      {last && cursor && (
        <Button variant="outline" size="sm" className="self-center" onClick={() => onMore(cursor)}>
          {t('tableDetail.loadMore', { count: PAGE })}
        </Button>
      )}
    </>
  );
}

function Table({ table, total, onBack }: { table: string; total: number | undefined; onBack: () => void }) {
  const [pages, setPages] = useState<(string | null)[]>([null]);
  return (
    <Screen title={tableName(table)} onBack={onBack}>
      {total !== undefined && total > 0 && <p className="text-small text-ink-2 tabular-nums">{t('web.settings.tables.value', { name: t('observability.rowsStatus'), value: number(total) })}</p>}
      {pages.map((after, i) => (
        <Rows key={after ?? ''} table={table} after={after} last={i === pages.length - 1} onMore={(cursor) => setPages((p) => [...p, cursor])} />
      ))}
    </Screen>
  );
}

export function TablesScreen({ status, table, onTable }: { status: StatusReply | null; table: string | null; onTable: (table: string | null) => void }): ReactNode {
  const data = useRead<DataView>('/api/data/', { live: true });
  const rows = data.data?.rows ?? [];
  const count = (key: string) => rows.find((r) => r.key === key)?.count ?? 0;
  if (table) return <Table key={table} table={table} total={data.data ? count(table) : undefined} onBack={() => onTable(null)} />;

  const articles = count('article_suggestions');
  const relevant = Math.min(status?.counts.picks ?? 0, articles);
  const task = !status ? '' : t(`web.settings.tables.${status.readingNow ? 'running' : status.reading === 'on' ? 'idle' : 'pausedTask'}`);
  const figures: [string, string][] = [
    [t('observability.articles'), number(articles)],
    [t('observability.relevant'), articles ? `${number(relevant)} (${Math.round((relevant / articles) * 100)}%)` : number(0)],
    [t('observability.unscored'), number(status?.unscored ?? 0)],
    [t('observability.scheduler'), t('observability.running', { count: status?.readingNow ? 1 : 0 })],
  ];
  const copy = async () => {
    const text = [...figures, ...rows.map((r) => [tableName(r.key), number(r.count)])].map(([name, value]) => t('web.settings.tables.value', { name: name!, value: value! })).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast({ tone: 'success', title: t('web.settings.apps.copied') });
    } catch {
      // Copying can be blocked; the figures stay selectable.
    }
  };

  return (
    <Screen
      title={t('observability.title')}
      end={
        <>
          <IconButton icon="refresh" label={t('common.retry')} onClick={() => void data.reload()} />
          <IconButton icon="content-copy" label={t('web.settings.tables.copy')} disabled={!data.data} onClick={() => void copy()} />
        </>
      }
    >
      <p className="text-body font-semibold">{t('observability.noteTitle')}</p>
      {!data.data ? (
        data.error ? <Problem error={data.error} /> : <RowSkeleton count={8} />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-2">
            {figures.map(([label, value]) => (
              <Figure key={label} label={label} value={value} />
            ))}
          </dl>
          <RowGroup title={t('observability.dbTables')}>
            {rows.map((r) => (
              <Row key={r.key} title={tableName(r.key)} value={<span className="tabular-nums">{number(r.count)}</span>} onClick={() => onTable(r.key)} />
            ))}
          </RowGroup>
          {status && (
            <RowGroup title={t('observability.schedulerTasks')}>
              <Row title={t('web.settings.tables.readTask')} caption={`${t('observability.lastRun')} ${when(status.lastRunAt)}`} value={task} />
            </RowGroup>
          )}
        </>
      )}
    </Screen>
  );
}
