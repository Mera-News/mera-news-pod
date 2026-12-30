'use client';

import { StateGlyph, type StateGlyphKind } from '@/components/glyphs/state-glyph';
import { StageCard } from '@/components/motion/stage-card';
import type { Progress } from '@/lib/api';
import { useNow } from '@/lib/format';
import { t } from '@/lib/i18n';

const GLYPHS: Record<Progress['stage'], StateGlyphKind> = { fetching: 'tray', downloading: 'tray', grouping: 'list', analysing: 'sheet', summarising: 'pen', preparing: 'list' };

export const stageGlyph = (p: Progress) => GLYPHS[p.stage];
export const stageName = (p: Progress) => t(`feed.processing.stageLabels.${p.stage}`);

/** What Mera is doing now; `null` is the still wait for the first stories. */
export function ProcessingCard({ progress }: { progress: Progress | null }) {
  // The two headlines of a stage take turns.
  const turn = Math.floor(useNow(6000) / 6000) % 2;
  if (!progress)
    return (
      <div role="status" className="mx-auto grid w-full max-w-60 justify-items-center gap-3 py-8 text-center">
        <StateGlyph kind="tray" size={56} className="text-ink-2" />
        <b className="text-title">{t('feed.findingStories')}</b>
        <span className="text-small text-ink-2">{t('feed.findingStoriesBody')}</span>
      </div>
    );
  const { stage, index, done, total } = progress;
  const counts = { done, total };
  const line =
    stage === 'analysing'
      ? total > 0
        ? t('feed.processing.readingProgress', counts)
        : ''
      : stage === 'summarising'
        ? t('feed.processing.writingReasons')
        : t(`feed.processing.stages.${stage}.headlines.${turn}`);
  const detail = !total
    ? ''
    : stage === 'summarising'
      ? t('feed.analysingProgress', counts)
      : stage === 'grouping'
        ? t('feed.processing.chunks.ready', { ready: done, total })
        : stage === 'downloading'
          ? t('feed.processing.downloadProgress', counts)
          : '';
  return (
    // A fixed height, so the list under it does not move from one stage to the next.
    <div className="flex h-60 flex-col items-center justify-center gap-3">
      <p className="sr-only">{t('feed.processing.stageA11y', { index: index + 1, total: 6, name: stageName(progress) })}</p>
      <StageCard glyph={GLYPHS[stage]} title={stageName(progress)} line={line} done={index + (total ? done / total : 0)} of={6} />
      <p className="min-h-5 text-small text-ink-3 tabular-nums">{detail}</p>
    </div>
  );
}
