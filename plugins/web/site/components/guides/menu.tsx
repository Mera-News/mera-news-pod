'use client';

import type { ReactNode } from 'react';
import { PaneHeader } from '@/components/shell/panes';
import { Icon } from '@/components/ui/icon';
import { Row, RowGroup } from '@/components/ui/row-group';
import { useAddress } from '@/lib/address';
import { getGuide } from '@/lib/guides/chapters';
import { menuModel, useCompleted } from '@/lib/guides/menu';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export interface GuidesMenuProps {
  onOpen: (id: string) => void;
}

export function GuidesMenu({ onOpen }: GuidesMenuProps): ReactNode {
  const completed = useCompleted();
  const current = getGuide(useAddress().get('guide'))?.id;
  const model = menuModel(completed);
  return (
    <>
      <PaneHeader title={t('tutorials.entryRow')} />
      <div className="@container flex w-full max-w-[680px] flex-col gap-5 px-4 md:px-5">
        <div role="progressbar" aria-label={t('tutorials.progress', { done: model.done, total: model.total })} aria-valuemin={0} aria-valuemax={model.total} aria-valuenow={model.done} className="flex gap-1 px-4">
          {Array.from({ length: model.total }, (_, i) => (
            <span key={i} className={cn('h-[3px] flex-1 rounded-full', i < model.done ? 'bg-ink' : 'bg-line')} />
          ))}
        </div>
        {model.sections.map(({ level, guides }) => (
          <RowGroup key={level} title={t(level === 'basic' ? 'tutorials.sectionBasic' : 'tutorials.sectionAdvanced')}>
            {guides.map((g) => (
              <Row
                key={g.id}
                icon={g.icon}
                title={t(`tutorials.chapters.${g.id}.title`)}
                // Beside an open guide a narrow list keeps the titles only.
                caption={<span className={cn('block', current && '@max-[360px]:hidden')}>{t(`tutorials.chapters.${g.id}.subtitle`)}</span>}
                current={g.id === current}
                onClick={() => onOpen(g.id)}
                value={completed.has(g.id) ? undefined : <span className="text-small">{t('tutorials.slideCount', { count: g.slides.length })}</span>}
                end={
                  completed.has(g.id) ? (
                    <span className="flex items-center gap-2">
                      <Icon name="check-circle" size={18} className="text-positive" />
                      <span className="sr-only">{t('tutorials.completedBadge')}</span>
                      <Icon name="chevron-right" size={18} className="text-ink-3 rtl:-scale-x-100" />
                    </span>
                  ) : undefined
                }
              />
            ))}
          </RowGroup>
        ))}
        {model.remaining > 0 && (
          <div className="flex gap-3 rounded-group border border-line p-4">
            <Icon name="lock-outline" size={16} className="mt-0.5 shrink-0 text-ink-2" />
            <div>
              <p className="text-body font-semibold">{t('tutorials.advancedLockedTitle')}</p>
              <p className="text-small text-ink-2">{t('tutorials.advancedLockedBody', { count: model.remaining })}</p>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
