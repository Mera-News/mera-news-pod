'use client';

// Reading: how often Mera News reads, the pause, and a read now.
import { useState, type ReactNode } from 'react';
import { Problem } from '@/components/settings/ai-form';
import { Button } from '@/components/ui/button';
import { RowGroup, SwitchRow } from '@/components/ui/row-group';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useWrite, type Read, type StatusReply } from '@/lib/api';
import { t } from '@/lib/i18n';
import { intervalChoices } from './logic';
import { Radios, Screen, useAct } from './parts';

export function ReadingScreen({ status, onOpen }: { status: Read<StatusReply>; onOpen: (page: string) => void }): ReactNode {
  const write = useWrite();
  const act = useAct();
  const [picked, setPicked] = useState<{ everyMinutes?: number; paused?: boolean }>({});
  const s = status.data;
  const title = t('web.settings.reading.title');
  if (!s) return <Screen title={title}>{status.error ? <Problem error={status.error} /> : <RowSkeleton count={4} />}</Screen>;
  // Without an AI service nothing is read by itself.
  const off = !s.ai;
  const send = async (route: string, body: object) => {
    await act.run(async () => {
      await write(route, body);
      await status.reload();
    });
    setPicked({});
  };
  const set = (change: { everyMinutes?: number; paused?: boolean }) => {
    setPicked(change);
    void send('/api/reading/', change);
  };
  const paused = picked.paused ?? s.reading !== 'on';
  const every = picked.everyMinutes ?? s.everyMinutes;

  return (
    <Screen title={title}>
      {off && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-body">{t(s.agent ? 'web.settings.status.agent' : 'web.settings.status.noAi')}</p>
          {!s.agent && (
            <Button size="sm" onClick={() => onOpen('ai')}>
              {t('web.settings.status.addAi')}
            </Button>
          )}
        </div>
      )}
      <RowGroup title={t('web.settings.reading.every')}>
        <Radios list disabled={off} label={t('web.settings.reading.every')} value={every} options={intervalChoices(s.everyMinutes)} onChange={(everyMinutes: number) => set({ everyMinutes })} />
      </RowGroup>
      <RowGroup>
        <SwitchRow title={t('web.settings.reading.pause')} on={!off && paused} disabled={off} onChange={(on) => set({ paused: on })} />
      </RowGroup>
      <Button variant="outline" size="sm" className="self-start" disabled={off || paused || s.readingNow || act.busy} onClick={() => void send('/api/reading/now/', {})}>
        {t(s.readingNow ? 'web.settings.status.reading' : 'web.settings.status.read')}
      </Button>
      <Problem error={act.error} />
    </Screen>
  );
}
