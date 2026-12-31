'use client';

// AI service: what is set, the form, and the reasons switch. The app's Mera Protocol row.
import { useState, type ReactNode } from 'react';
import { AiTeach } from '@/components/ai-teach';
import { AiForm, Problem } from '@/components/settings/ai-form';
import { useOwnSources } from '@/components/source-progress';
import { Button } from '@/components/ui/button';
import { confirm } from '@/components/ui/confirm';
import { Row, RowGroup, SwitchRow } from '@/components/ui/row-group';
import { RowSkeleton } from '@/components/ui/skeleton';
import { aiLine } from '@/lib/ai-words';
import { useWrite, type Read, type StatusReply } from '@/lib/api';
import { t } from '@/lib/i18n';
import { Screen, useAct } from './parts';

export function AiScreen({ status }: { status: Read<StatusReply> }): ReactNode {
  const write = useWrite();
  const act = useAct();
  const own = useOwnSources();
  const [mode, setMode] = useState<'view' | 'edit'>('view');
  const [said, setSaid] = useState<string | null>(null);
  const [skipping, setSkipping] = useState<boolean | null>(null);
  const title = t('web.settings.ai.title');
  if (!status.data) {
    return (
      <Screen title={title}>
        {status.error ? <Problem error={status.error} /> : <RowSkeleton count={3} />}
      </Screen>
    );
  }
  const ai = status.data.ai;
  const done = (line: string) => {
    setMode('view');
    setSaid(line);
    void status.reload();
  };
  const skip = async (on: boolean) => {
    setSkipping(on);
    await act.run(async () => {
      await write('/api/ai/reasons/', { on: !on });
      await status.reload();
    });
    setSkipping(null);
  };
  const remove = async () => {
    const yes = await confirm({ title: t('web.settings.ai.removeAsk'), body: t('web.settings.ai.removeBody'), confirm: t('web.settings.ai.removeConfirm'), danger: true });
    if (!yes) return;
    setSaid(null);
    await act.run(async () => {
      await write('/api/ai/remove/', {});
      await status.reload();
    });
  };

  return (
    <Screen title={title}>
      {said && (
        <p role="status" className="text-body font-semibold">
          {said}
        </p>
      )}
      {status.data.agent && (
        <RowGroup>
          <Row icon="check-circle" title={t('web.settings.status.agent')} />
        </RowGroup>
      )}
      {!ai ? (
        // With no service, what is on this computer comes first; "Use another AI" leads to the form.
        <AiTeach onDone={() => done(t('web.settings.ai.saved'))} onConnected={() => done(t('web.settings.ai.connected'))} />
      ) : mode === 'edit' ? (
        <AiForm ai={ai} onDone={() => done(t('web.settings.ai.saved'))} onCancel={() => setMode('view')} />
      ) : (
        <>
          <RowGroup>
            <Row title={t('web.settings.ai.chatModel')} value={<span className="break-all">{ai.model}</span>} />
            <Row title={t('web.settings.ai.relevanceModel')} value={<span className="break-all">{ai.relevanceModel}</span>} />
            <Row title={t('web.settings.ai.address')} value={<span className="break-all">{ai.host}</span>} />
          </RowGroup>
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => {
              setMode('edit');
              setSaid(null);
            }}
          >
            {t('web.settings.ai.change')}
          </Button>
          <RowGroup>
            <SwitchRow title={t('meraProtocol.skipNotesTitle')} caption={t('meraProtocol.skipNotesLine')} on={skipping ?? !ai.reasons} disabled={act.busy} onChange={(on) => void skip(on)} />
          </RowGroup>
          <Button variant="danger" size="sm" className="self-start" disabled={act.busy} onClick={() => void remove()}>
            {t('web.settings.ai.remove')}
          </Button>
          <p className="text-small text-ink-2">{aiLine(ai, own)}</p>
        </>
      )}
      <Problem error={act.error} />
    </Screen>
  );
}
