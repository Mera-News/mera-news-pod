'use client';

// The top card, where the app has its plan card: how the reading is, and what needs the reader.
import type { ReactNode } from 'react';
import { Problem } from '@/components/settings/ai-form';
import { Button } from '@/components/ui/button';
import { LineSkeleton } from '@/components/ui/skeleton';
import { useAddress } from '@/lib/address';
import { useWrite, type Read, type StatusReply } from '@/lib/api';
import { t } from '@/lib/i18n';
import { statusCard, type CardAction } from './logic';
import { useAct } from './parts';

const LABEL: Record<CardAction, string> = { pause: 'pause', resume: 'resume', read: 'read', addAi: 'addAi', retry: 'retry' };

export function StatusCard({ read, onOpen }: { read: Read<StatusReply>; onOpen: (page: string) => void }): ReactNode {
  const write = useWrite();
  const act = useAct();
  const { go } = useAddress();
  const card = statusCard(read.data, !!read.error);
  if (!card) return <LineSkeleton className="mx-4" />;
  const after = async (route: string, body: object) => {
    await write(route, body);
    await read.reload();
  };
  const press: Record<CardAction, () => void> = {
    pause: () => void act.run(() => after('/api/reading/', { paused: true })),
    resume: () => void act.run(() => after('/api/reading/', { paused: false })),
    read: () => void act.run(() => after('/api/reading/now/', {})),
    addAi: () => go({ page: 'ai' }),
    retry: () => void act.run(read.reload),
  };
  return (
    <section aria-label={t('web.settings.status.title')} className="flex flex-col gap-3 rounded-group bg-surface p-4">
      <p role="status" className="text-body font-semibold">
        {card.page ? (
          <button type="button" className="cursor-pointer text-start underline-offset-2 hover:underline" onClick={() => onOpen(card.page!)}>
            {card.line}
          </button>
        ) : (
          card.line
        )}
      </p>
      {card.problems.map((p) => (
        <div key={p.code} className="flex flex-col items-start gap-2 border-s-2 border-warning ps-3">
          <p className="text-small break-words text-ink-2">{p.text}</p>
          {p.page && (
            <Button variant="outline" size="sm" onClick={() => onOpen(p.page!)}>
              {t('web.settings.status.fix')}
            </Button>
          )}
        </div>
      ))}
      {card.actions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {card.actions.map((a, i) => (
            <Button key={a} variant={i === 0 && (a === 'addAi' || a === 'retry') ? 'main' : 'outline'} size="sm" disabled={act.busy} onClick={press[a]}>
              {t(a === 'retry' ? 'common.retry' : `web.settings.status.${LABEL[a]}`)}
            </Button>
          ))}
        </div>
      )}
      {!read.error && <Problem error={act.error} />}
    </section>
  );
}
