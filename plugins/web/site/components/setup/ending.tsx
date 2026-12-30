'use client';

// Setup's last page: the logo comes together, five things to try, Start reading. The things only name what the
// app does, so none is a button. A dialog, so nothing under it can be reached.
import { Dialog } from '@base-ui/react/dialog';
import { useEffect, useState, type ReactNode } from 'react';
import { SetupDone, SetupRay } from '@/components/motion/setup';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import type { ApiError } from '@/lib/api';
import { t } from '@/lib/i18n';
import { ENDING } from '@/lib/setup-lines';

/** After the logo is together. */
const RAY_AFTER_MS = 2200;

export function SetupEnding({ onStart, busy, error }: { onStart: () => void; busy: boolean; error: ApiError | null }): ReactNode {
  const [ray, setRay] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setRay(true), RAY_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  const title = t('onboarding.v2.ending.title');
  return (
    <Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Popup data-overlay aria-label={title} className="fixed inset-0 z-50 flex overflow-y-auto bg-base text-ink outline-none">
          <div className="m-auto flex w-full max-w-[480px] flex-col items-center gap-8 px-5 py-8 text-center">
            <SetupDone title={title} />
            <p className="text-[1.0625rem] leading-6 font-semibold">{t('onboarding.v2.ending.tryOnce')}</p>
            <ul className="flex w-full flex-wrap justify-center gap-y-6">
              {ENDING.map(([icon, key]) => (
                <li key={key} className="flex w-1/3 flex-col items-center gap-2 px-1">
                  <Icon name={icon} size={24} />
                  <span className="text-small font-semibold break-words">{t(key)}</span>
                </li>
              ))}
            </ul>
            {error && (
              <p role="alert" className="text-body text-negative">
                {error.message} {error.next}
              </p>
            )}
            <SetupRay on={ray} className="w-full">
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
