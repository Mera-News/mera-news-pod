'use client';

// The app's share preview: the pictures as they will be saved, dark or light, then Download.
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { PillSwitch } from '@/components/ui/pill-switch';
import { Sheet } from '@/components/ui/sheet';
import type { ActivityFigures } from '@/lib/api';
import { t } from '@/lib/i18n';
import { download, drawImages, type ShareTheme } from '@/lib/share-cards';
import type { CardId } from './logic';

/** Painted, not an `img`: the page's policy shows no picture from a `data:` address. */
function Picture({ src }: { src: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    const bytes = Uint8Array.from(atob(src.slice(src.indexOf(',') + 1)), (c) => c.charCodeAt(0));
    void createImageBitmap(new Blob([bytes], { type: 'image/png' })).then((picture) => {
      if (live) canvas.current?.getContext('2d')?.drawImage(picture, 0, 0);
    });
    return () => void (live = false);
  }, [src]);
  return <canvas ref={canvas} width={1080} height={1920} role="img" aria-label={t('library.stats.title')} className="mx-auto aspect-[9/16] max-h-[52dvh] w-auto max-w-full rounded-chip border border-line" />;
}

export function ShareDialog({ figures, ids, onClose }: { figures: ActivityFigures; ids: CardId[]; onClose(): void }) {
  const [theme, setTheme] = useState<ShareTheme>('dark');
  const [drawn, setDrawn] = useState<string[] | 'failed' | null>(null);
  const [at, setAt] = useState(0);
  const key = ids.join();
  // Drawn once per theme: a change event while this is open leaves the pictures as they are.
  useEffect(() => {
    try {
      setDrawn(drawImages(figures, ids, theme));
    } catch {
      setDrawn('failed');
    }
  }, [theme, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const images = Array.isArray(drawn) ? drawn : [];
  const shown = Math.min(at, images.length - 1);

  return (
    <Sheet
      open
      size="small"
      title={t('shareStats.preview.title')}
      onClose={onClose}
      footer={
        <>
          <PillSwitch
            label={t('display.appearanceTitle')}
            value={theme}
            options={[
              { value: 'dark', label: t('display.appearanceDark') },
              { value: 'light', label: t('display.appearanceLight') },
            ]}
            onChange={setTheme}
            className="me-auto"
          />
          <Button
            icon="file-download"
            disabled={!images.length}
            onClick={() => {
              images.forEach((href, i) => download(`mera-reading-stats-${i + 1}.png`, href));
              onClose();
            }}
          >
            {t('browser.ask.downloadButton')}
          </Button>
        </>
      }
    >
      {drawn === 'failed' && (
        <p role="alert" className="text-body text-negative">
          {t('shareStats.shareFailed')}
        </p>
      )}
      {images[shown] && <Picture src={images[shown]} />}
      {images.length > 1 && (
        <div className="mt-3 flex items-center justify-center gap-3">
          <IconButton icon="chevron-left" label={t('common.back')} disabled={shown === 0} onClick={() => setAt(shown - 1)} />
          <span className="text-small text-ink-2 tabular-nums">{t('shareStats.preview.position', { index: shown + 1, total: images.length })}</span>
          <IconButton icon="chevron-right" label={t('common.next')} disabled={shown === images.length - 1} onClick={() => setAt(shown + 1)} />
        </div>
      )}
    </Sheet>
  );
}
