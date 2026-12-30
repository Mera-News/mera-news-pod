'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ChipMenu } from '@/components/ui/chip-menu';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { useRead, useWrite, type Reads, type StoryKeepFor } from '@/lib/api';
import { t } from '@/lib/i18n';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { isShorter } from './logic';

const WORDS: Record<StoryKeepFor, string> = { '2d': 'twoDays', '1w': 'oneWeek', '1m': 'oneMonth', always: 'always' };

export interface KeepChoiceProps {
  storyId: string;
  /** The stored setting, when the caller has it; read from the story otherwise. */
  value?: StoryKeepFor;
  /** After the write landed. */
  onChanged?: (keepFor: StoryKeepFor) => void;
  className?: string;
}
/** "Keep articles on this computer for": the same or longer is written at once, shorter asks first. */
export function KeepChoice({ storyId, value, onChanged, className }: KeepChoiceProps) {
  const post = useWrite();
  const list = useRead<Reads['/api/followed/']>(value === undefined ? '/api/followed/' : null, { live: true });
  const [written, setWritten] = useState<StoryKeepFor | null>(null);
  const [asking, setAsking] = useState<StoryKeepFor | null>(null);
  const [busy, setBusy] = useState(false);
  // The caller's value wins once it has caught up.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setWritten(null);
  }
  const stored = written ?? value ?? list.data?.stories.find((s) => s.id === storyId)?.keepFor;
  // Nothing until the setting is known: a guessed value would flash.
  if (!stored) return null;

  const write = (keepFor: StoryKeepFor) => {
    setAsking(null);
    setBusy(true);
    post('/api/followed/keep/', { id: storyId, keepFor })
      .then(
        () => {
          setWritten(keepFor);
          onChanged?.(keepFor);
        },
        () => toast({ tone: 'error', title: t('errors.somethingWentWrong') }),
      )
      .finally(() => setBusy(false));
  };
  const label = t('trackedStories.keepFor.label');
  return (
    <div className={cn('flex flex-wrap items-center gap-x-2 gap-y-1', className)} aria-busy={busy || undefined}>
      <Icon name="computer" size={18} className="shrink-0 text-ink-2" />
      <span className="text-body font-semibold text-ink-2">{label}</span>
      <ChipMenu<StoryKeepFor>
        label={label}
        value={asking ?? stored}
        options={(Object.keys(WORDS) as StoryKeepFor[]).map((v) => ({ value: v, label: t(`trackedStories.keepFor.${WORDS[v]}`) }))}
        onChange={(next) => {
          if (busy || next === stored) return;
          if (isShorter(next, stored)) setAsking(next);
          else write(next);
        }}
      />
      {/* Inside this tree, so over another dialog it is a nested one and does not close it. */}
      {asking && (
        <Sheet
          open
          size="small"
          title={t('trackedStories.keepFor.confirm.title')}
          onClose={() => setAsking(null)}
          footer={
            <>
              <Button variant="outline" autoFocus onClick={() => setAsking(null)}>
                {t('common.cancel')}
              </Button>
              <Button variant="danger" onClick={() => write(asking)}>
                {t('common.delete')}
              </Button>
            </>
          }
        >
          <p className="text-body text-ink-2">{t(`trackedStories.keepFor.confirm.${WORDS[asking]}`)}</p>
        </Sheet>
      )}
    </div>
  );
}
