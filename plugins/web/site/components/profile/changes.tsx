'use client';

import { useState, type ReactNode } from 'react';
import { PaneHeader } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { confirm } from '@/components/ui/confirm';
import { Empty } from '@/components/ui/empty';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useRead, useWrite, type ProfileChange } from '@/lib/api';
import { age } from '@/lib/format';
import { say, t } from '@/lib/i18n';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

/** A change's own words; an undone one holds the sentence it took back. */
function summary(c: ProfileChange): string {
  const { vars } = c.text;
  if (!vars?.changeKey) return say(c.text);
  return say({ ...c.text, vars: { ...vars, change: say({ key: String(vars.changeKey), vars, text: String(vars.change ?? '') }) } });
}

function dayOf(iso: string): string {
  const d = new Date(iso);
  if (d.toDateString() === new Date().toDateString()) return t('common.today');
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
}

/** Changes to your profile, newest first, by day, each with its Undo. */
export function ChangesView(): ReactNode {
  const read = useRead<{ changes: ProfileChange[] }>('/api/changes/', { live: true });
  const post = useWrite();
  const [busy, setBusy] = useState<string | null>(null);

  const undo = async (c: ProfileChange) => {
    const ok = await confirm({
      title: t('personaAudit.revertConfirmTitle'),
      body: (
        <>
          <p>{t('personaAudit.revertConfirmBody')}</p>
          <p className="mt-2 text-ink">{summary(c)}</p>
        </>
      ),
      confirm: t('personaAudit.revertConfirmCta'),
    });
    if (!ok) return;
    setBusy(c.id);
    try {
      await post('/api/changes/undo/', { id: c.id });
      await read.reload();
      toast({ tone: 'success', title: t('personaAudit.revertSuccessTitle'), body: t('personaAudit.revertSuccessBody') });
    } catch {
      toast({ tone: 'error', title: t('personaAudit.revertFailedTitle'), body: t('personaAudit.revertFailedBody') });
    } finally {
      setBusy(null);
    }
  };

  const changes = read.data?.changes ?? [];
  // They arrive newest first, so a day's rows are next to each other.
  const days = new Map<string, ProfileChange[]>();
  for (const c of changes) days.set(dayOf(c.at), [...(days.get(dayOf(c.at)) ?? []), c]);

  return (
    <>
      <PaneHeader title={t('personaAudit.title')} />
      <div className={cn('w-full max-w-180 px-4 md:px-5', read.data && !changes.length && 'mx-auto')}>
        {read.loading ? (
          <RowSkeleton count={5} />
        ) : read.error && !read.data ? (
          <Empty
            icon="error-outline"
            title={t('errors.failedToLoad')}
            body={read.error.message}
            action={
              <Button variant="outline" onClick={() => void read.reload()}>
                {t('common.retry')}
              </Button>
            }
          />
        ) : !changes.length ? (
          <Empty icon="history" title={t('personaAudit.empty')} />
        ) : (
          [...days].map(([day, rows]) => (
            <section key={day} aria-label={day}>
              <h3 className="pt-4 pb-1 text-small font-bold text-ink-2">{day}</h3>
              <ul>
                {rows.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 border-b border-line py-3">
                    <div className="min-w-0 flex-1">
                      <p dir="auto" className={cn('line-clamp-3 text-body', c.undone && 'text-ink-3 line-through')}>
                        {summary(c)}
                      </p>
                      <p className="text-small text-ink-3">
                        {[say({ key: `personaAudit.sources.${c.source}`, text: t('personaAudit.sources.unknown') }), c.undone && t('personaAudit.revertedBadge'), age(c.at)].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    {c.canUndo && (
                      <Button variant="outline" size="sm" busy={busy === c.id} disabled={!!busy} onClick={() => void undo(c)}>
                        {t('articleMenu.undo')}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </>
  );
}
