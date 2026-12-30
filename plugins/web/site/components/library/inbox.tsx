'use client';

// The Inbox: the changes Mera offers to the profile, then the notes, then the way to their settings.
import { useState } from 'react';
import { PaneHeader } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { confirm } from '@/components/ui/confirm';
import { Empty } from '@/components/ui/empty';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { Row, RowGroup } from '@/components/ui/row-group';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useAddress } from '@/lib/address';
import { ApiError, useWrite, type Offer, type Read, type Reads, type Writes } from '@/lib/api';
import { shortAge, useNow } from '@/lib/format';
import { say, t } from '@/lib/i18n';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { noteIcon, offerCopy } from './logic';
import { Failed } from './parts';

export const failedToast = (e: unknown) => toast({ tone: 'error', title: e instanceof ApiError ? e.message : t('articleMenu.actionFailed'), body: e instanceof ApiError ? e.next : undefined });

function OfferCard({ offer, onAnswered }: { offer: Offer; onAnswered(): Promise<void> }) {
  const post = useWrite();
  const { go } = useAddress();
  const [busy, setBusy] = useState(false);
  const copy = offerCopy(offer);

  const answer = async (yes: boolean) => {
    if (yes && copy.confirm && !(await confirm(copy.confirm))) return;
    setBusy(true);
    try {
      const r = await post<Writes['/api/inbox/answer/'][1]>('/api/inbox/answer/', { id: offer.id, yes });
      if (yes) {
        if (r.needsAi) toast({ tone: 'warning', title: t('web.library.needsAi'), action: { label: t('web.library.addAi'), run: () => go({ page: 'ai' }, { path: '/settings/' }) } });
        else if (r.followed !== null) toast({ tone: 'success', title: t('hygiene.followInsteadDoneTitle', { topic: r.followed }), body: t('hygiene.followInsteadDoneBody') });
        else if (r.held) {
          // Nothing was changed and nothing failed: settled quietly, as in the app.
        } else if (r.done) toast({ tone: 'success', title: t('hygiene.appliedTitle'), body: t('hygiene.appliedBody') });
        else toast({ tone: 'error', title: t('hygiene.applyFailedTitle'), body: t('hygiene.applyFailedBody') });
      }
      await onAnswered();
    } catch (e) {
      failedToast(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="flex flex-col gap-2 rounded-card border border-line px-4 py-3.5">
      <h3 className="text-title">{copy.title}</h3>
      <p className="line-clamp-4 text-body break-words whitespace-pre-line text-ink-2">{say(offer.summary)}</p>
      <p className="text-body text-ink-3">{copy.effect}</p>
      <div className="mt-1 flex flex-wrap justify-end gap-2">
        <Button size="sm" busy={busy} onClick={() => void answer(true)}>
          {copy.yes}
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void answer(false)}>
          {copy.no}
        </Button>
      </div>
    </article>
  );
}

export interface InboxProps {
  read: Read<Reads['/api/inbox/']>;
  /** Unread when the page first drew them. */
  unread: string[];
  open: string | null;
  preview: string | null;
  onOpen(id: string): void;
  onRemove(id: string): void;
}

export function Inbox({ read, unread, open, preview, onOpen, onRemove }: InboxProps) {
  const now = useNow();
  const { data } = read;
  return (
    <>
      <PaneHeader title={t('nav.page.inbox')} />
      <div className={cn('flex w-full max-w-[720px] flex-1 flex-col gap-3 px-4', data && !data.offers.length && !data.notes.length && 'mx-auto')} data-now={now}>
        {!data ? (
          read.error ? (
            <Failed error={read.error} onRetry={() => void read.reload()} />
          ) : (
            <RowSkeleton count={4} />
          )
        ) : (
          <>
            {data.offers.map((o) => (
              <OfferCard key={o.id} offer={o} onAnswered={read.reload} />
            ))}
            {!data.offers.length && !data.notes.length && <Empty scene="inbox" title={t('notificationCenter.empty')} body={t('notificationCenter.emptyBody')} className="flex-none" />}
            {data.notes.length > 0 && (
              <ul className="[&>li+li]:border-t [&>li+li]:border-line">
                {data.notes.map((n) => {
                  const fresh = unread.includes(n.id);
                  const title = say(n.title);
                  const body = say(n.body);
                  const age = shortAge(n.at);
                  return (
                    <li key={n.id} className={cn('relative flex items-start gap-1 hover:bg-raised', n.id === open && 'bg-raised')}>
                      {(n.id === open || n.id === preview) && <span aria-hidden className={cn('absolute inset-y-3 start-0 w-0.5', n.id === open ? 'bg-ink' : 'bg-ink-3')} />}
                      <button
                        type="button"
                        aria-current={n.id === open || undefined}
                        aria-label={`${fresh ? t('notificationCenter.rowUnreadA11y', { title, age }) : `${title}, ${age}`}. ${body}`}
                        onClick={() => onOpen(n.id)}
                        className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 py-3.5 ps-3 text-start"
                      >
                        <span className="relative grid size-8 shrink-0 place-items-center rounded-full bg-surface">
                          <Icon name={noteIcon(n.type)} size={18} />
                          {fresh && <span aria-hidden className="absolute -end-0.5 -top-0.5 size-[11px] rounded-full border-2 border-base bg-mark" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline gap-2">
                            <span className={cn('min-w-0 flex-1 truncate text-body', fresh && 'font-semibold')}>{title}</span>
                            <span className="shrink-0 text-small text-ink-3 tabular-nums">{age}</span>
                          </span>
                          <span className={cn('block text-small break-words text-ink-2', n.type !== 'fact_removed' && 'line-clamp-2')}>{body}</span>
                        </span>
                      </button>
                      <IconButton icon="delete-outline" label={`${t('common.delete')}: ${title}`} onClick={() => onRemove(n.id)} className="mt-2 text-ink-3" />
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
        <RowGroup>
          <Row icon="notifications-none" title={t('notificationCenter.settingsLink')} href="/settings/?page=notifications" />
        </RowGroup>
      </div>
    </>
  );
}
