'use client';

// The app's three-step export, for Saved, Archive and a followed story; the file is downloaded.
import { useState } from 'react';
import { filterTimeline, NO_PICK } from '@/components/stories/logic';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useRead, useWrite, type ExportFile, type ExportRequest, type Reads, type StoryFilter, type StoryPage } from '@/lib/api';
import { t } from '@/lib/i18n';
import { download } from '@/lib/share-cards';
import { toast } from '@/lib/toast';
import { exportIds } from './logic';
import { Failed } from './parts';

export interface ExportSheetProps {
  what: 'saved' | 'archive' | 'story';
  storyId?: string;
  filter?: StoryFilter;
  onClose: () => void;
}

const CHECK = 'flex min-h-11 cursor-pointer items-center gap-3 border-b border-line py-2.5 text-body';
const BOX = 'size-5 shrink-0 accent-ink';

export function ExportSheet({ what, storyId, filter, onClose }: ExportSheetProps) {
  const post = useWrite();
  const story = what === 'story';
  const saved = useRead<Reads['/api/library/']>(story ? null : `/api/library/?list=${what === 'archive' ? 'archive' : 'later'}`);
  const timeline = useRead<StoryPage>(story ? `/api/followed/story/?id=${encodeURIComponent(storyId ?? '')}` : null);
  const read = story ? timeline : saved;
  const pick = filter ? { country: filter.countries[0] ?? null, language: filter.languages[0] ?? null, publication: filter.publications[0] ?? null } : NO_PICK;
  const articles = story
    ? timeline.data && filterTimeline(timeline.data.entries, pick).entries.map((e) => e.article)
    : saved.data && saved.data.groups.flatMap((g) => g.articles);
  // The same article can stand under two facts: it is one row here.
  const rows = articles ? [...new Map(articles.map((a) => [a.id, a.titleEn || a.title || t('feed.newsCluster')])).entries()] : null;

  const [step, setStep] = useState(1);
  // Untouched: a story starts all ticked, Saved none.
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [reasons, setReasons] = useState(true);
  const [images, setImages] = useState(false);
  const [busy, setBusy] = useState(false);
  const ticked = picked ?? new Set(story ? rows?.map(([id]) => id) : []);
  const count = rows?.filter(([id]) => ticked.has(id)).length ?? 0;

  const run = async (format: ExportRequest['format']) => {
    setBusy(true);
    try {
      const file = await post<ExportFile>('/api/library/export/', {
        what,
        ...(story && { storyId }),
        ids: exportIds((rows ?? []).map(([id]) => id), ticked, !!filter),
        reasons,
        images,
        format,
        labels: {
          docTitle: t('savedExport.docTitle'),
          docExported: t('savedExport.docExported', { date: '{{date}}' }),
          reasonLabel: t('savedExport.docReasonLabel'),
          aiLabel: t('aiDisclosure.short'),
        },
      });
      const url = URL.createObjectURL(new Blob([file.text], { type: format === 'json' ? 'application/json' : 'text/markdown' }));
      download(file.name, url);
      // Freed once the browser has started the download.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      toast({ tone: 'error', title: t('savedExport.failedTitle'), body: t('savedExport.failedMessage') });
    }
    onClose();
  };

  const toggle = (id: string) => {
    const next = new Set(ticked);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={t(story ? 'storyExport.shareDialogTitle' : 'savedExport.title')}
      footer={
        <>
          <Button variant="text" className="me-auto" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          {step > 1 && (
            <Button variant="outline" onClick={() => setStep(step - 1)}>
              {t('common.back')}
            </Button>
          )}
          {step < 3 && (
            <Button disabled={!count} onClick={() => setStep(step + 1)}>
              {t('common.next')}
            </Button>
          )}
        </>
      }
    >
      <p className="text-small text-ink-3">{t('onboarding.stepOf', { current: step, total: 3 })}</p>
      <h3 className="pb-2 text-title">{t(`savedExport.step${step}Heading`)}</h3>
      {step === 1 &&
        (!rows ? (
          read.error ? (
            <Failed error={read.error} onRetry={() => void read.reload()} />
          ) : (
            <RowSkeleton count={4} />
          )
        ) : (
          <>
            <label className={CHECK}>
              <input type="checkbox" className={BOX} checked={!!rows.length && count === rows.length} onChange={() => setPicked(new Set(count === rows.length ? [] : rows.map(([id]) => id)))} />
              <span className="flex-1 font-semibold">{t('savedExport.selectAll')}</span>
              <span className="text-small text-ink-2">{t('savedExport.selectedCount', { count })}</span>
            </label>
            {rows.map(([id, title]) => (
              <label key={id} className={CHECK}>
                <input type="checkbox" className={BOX} checked={ticked.has(id)} onChange={() => toggle(id)} />
                <span dir="auto" className="min-w-0 flex-1 break-words">
                  {title}
                </span>
              </label>
            ))}
          </>
        ))}
      {step === 2 && (
        <>
          <label className={CHECK}>
            <input type="checkbox" className={BOX} checked={reasons} onChange={(e) => setReasons(e.target.checked)} />
            <span className="flex-1">
              {t('savedExport.includeReason')}
              <span className="block text-small text-ink-2">{t(story ? 'storyExport.includeReasonHint' : 'savedExport.includeReasonHint')}</span>
            </span>
          </label>
          <label className={CHECK}>
            <input type="checkbox" className={BOX} checked={images} onChange={(e) => setImages(e.target.checked)} />
            <span className="flex-1">
              {t('savedExport.includeImage')}
              <span className="block text-small text-ink-2">{t('savedExport.includeImageHint')}</span>
            </span>
          </label>
        </>
      )}
      {step === 3 && (
        <div className="flex flex-col gap-2">
          {(
            [
              ['markdown', 'savedExport.formatMarkdown', 'savedExport.formatMarkdownHint'],
              ['json', 'savedExport.formatJson', 'savedExport.formatJsonHint'],
            ] as const
          ).map(([format, name, hint]) => (
            <button key={format} type="button" disabled={busy} onClick={() => void run(format)} className="cursor-pointer rounded-group border border-line bg-surface px-4 py-3 text-start hover:border-ink-3 disabled:opacity-45">
              <span className="block text-body font-semibold">{t(name)}</span>
              <span className="block text-small text-ink-2">{t(hint)}</span>
            </button>
          ))}
        </div>
      )}
    </Sheet>
  );
}
