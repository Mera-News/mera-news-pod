'use client';

import { confirm } from '@/components/ui/confirm';
import { ApiError, useWrite } from '@/lib/api';
import { t } from '@/lib/i18n';
import { toast } from '@/lib/toast';

/** A write the pod refused, in its own words. */
export function failed(e: unknown, title?: string) {
  const words = e instanceof ApiError ? e.message : t('you.sources.saveError');
  toast({ tone: 'error', title: title ?? words, ...(title !== undefined && { body: words }) });
}

/** Removing a fact and asking again for its topics, the same from its card and its own pane. */
export function useFactActions() {
  const write = useWrite();
  return {
    /** Asks first, unless the press said it already. True once the fact is gone. */
    async remove(id: string, statement: string, ask = true): Promise<boolean> {
      const yes = !ask || await confirm({
        title: t('configPanel.deleteFactTitle'),
        body: (
          <>
            <p>{t('configPanel.deleteFactConfirm')}</p>
            <p className="my-3 font-semibold text-ink">{statement}</p>
            <p>{t('configPanel.deleteFactWarning')}</p>
          </>
        ),
        confirm: t('configPanel.yesDelete'),
        danger: true,
      });
      if (!yes) return false;
      try {
        await write('/api/facts/remove/', { id });
      } catch {
        toast({ tone: 'error', title: t('configPanel.deleteFailedTitle'), body: t('configPanel.deleteFailedDescription') });
        return false;
      }
      toast({ tone: 'success', title: t('configPanel.factDeletedTitle'), body: t('configPanel.factDeletedDescription') });
      return true;
    },
    async retry(factId: string): Promise<void> {
      try {
        await write('/api/onboarding/topics/retry/', { factId });
      } catch (e) {
        failed(e);
      }
    },
  };
}
