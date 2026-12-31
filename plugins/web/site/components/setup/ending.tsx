'use client';

// Setup's last page: the logo comes together, five things to try, Start reading. The things only name what the
// app does, so they are read, not pressed. A dialog, so nothing under it can be reached.
import { Dialog } from '@base-ui/react/dialog';
import { useEffect, useState, type ReactNode } from 'react';
import { SetupDone, SetupRay } from '@/components/motion/setup';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import type { ApiError } from '@/lib/api';
import { t } from '@/lib/i18n';
import { ENDING } from '@/lib/setup-lines';
import { cn } from '@/lib/utils';

/** After the logo is together. */
const RAY_AFTER_MS = 2200;
/** The five come in one after another, once the logo is mostly drawn. */
const FIVE_AFTER_MS = 1200;

export function SetupEnding({ onStart, busy, error }: { onStart: () => void; busy: boolean; error: ApiError | null }): ReactNode {
  const [ray, setRay] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setRay(true), RAY_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  const [five, setFive] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setFive(true), FIVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  const title = t('onboarding.v2.ending.title');
  return (
    <Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Popup data-overlay aria-label={title} className="fixed inset-0 z-50 flex overflow-y-auto bg-base text-ink outline-none">
          <div className="m-auto flex w-full max-w-[640px] flex-col items-center gap-8 px-5 py-8 text-center">
            <SetupDone title={title} />
            {/* Plain information: nothing here can be pressed, so nothing is drawn as a tile. */}
            <div className="flex flex-col items-center gap-3">
              <p className="text-[1.0625rem] leading-6 font-semibold">{t('web.setup.tryOnce')}</p>
              <ul className="flex flex-col items-start gap-1.5 text-start">
                {ENDING.map(([icon, key], i) => (
                  <li
                    key={key}
                    style={{ transitionDelay: `${i * 80}ms` }}
                    className={cn('flex items-center gap-3 text-body text-ink-2 transition-opacity duration-300 motion-reduce:opacity-100 motion-reduce:transition-none [[data-motion=off]_&]:opacity-100 [[data-motion=off]_&]:transition-none', !five && 'opacity-0')}
                  >
                    <Icon name={icon} size={16} className="shrink-0 text-ink-3" />
                    <span className="min-w-0 break-words">{t(key)}</span>
                  </li>
                ))}
              </ul>
            </div>
            {error && (
              <p role="alert" className="text-body text-negative">
                {error.message} {error.next}
              </p>
            )}
            <SetupRay on={ray} className="w-full max-w-[440px]">
              <Button className="w-full" busy={busy} onClick={onStart}>
                {t('onboarding.v2.ending.start')}
              </Button>
            </SetupRay>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
