'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { LightSwitch, MeraMark } from '@/components/glyphs/mera-mark';
import { HexRing } from '@/components/motion/hex-ring';
import { useConnection } from '@/components/session';
import { Button } from '@/components/ui/button';
import { t, tx } from '@/lib/i18n';

/** What stands in the whole window while there is no page to show. */
function Screen({ mark, title, children }: { mark?: ReactNode; title?: string; children?: ReactNode }) {
  return (
    <div role="status" className="flex flex-1 flex-col items-center justify-center gap-4 overflow-y-auto px-6 py-16 text-center">
      {mark}
      {title && <h1 className="max-w-[40ch] text-page text-balance">{title}</h1>}
      {children && <div className="flex max-w-[56ch] flex-col items-center gap-3 text-body text-pretty text-ink-2">{children}</div>}
    </div>
  );
}

const again = () => (
  <Button variant="outline" onClick={() => location.reload()}>
    {t('common.retry')}
  </Button>
);

/** Shows the page once the pod has let this tab in, and says what to do until then. */
export function Gate({ children }: { children: ReactNode }) {
  const c = useConnection();
  const router = useRouter();
  const path = usePathname();
  const step = c.kind === 'ready' ? c.status.firstRun?.step : undefined;
  // Setup's questions stand over the real pages; every step before it is a screen of /start/.
  const toStart = !!step && step !== 'done' && step !== 'setup' && !path.startsWith('/start/');
  useEffect(() => {
    if (toStart) router.replace('/start/');
  }, [toStart, router]);
  const ask = t('web.shell.gate.open');
  switch (c.kind) {
    case 'ready':
      return toStart ? null : children;
    case 'connecting':
      return (
        <Screen mark={<HexRing size={40} label={t('web.shell.gate.connecting')} />}>
          <p>{t('web.shell.gate.connecting')}</p>
        </Screen>
      );
    case 'restarting':
      return <Screen mark={<HexRing size={40} label={t('web.shell.gate.restarting')} />} title={t('web.shell.gate.restarting')} />;
    case 'restart-failed':
      return (
        <Screen mark={<LightSwitch on={false} />} title={t('web.shell.gate.restartFailed')}>
          {again()}
        </Screen>
      );
    case 'no-link':
      return (
        <Screen mark={<MeraMark size={96} state="here" />} title={t('web.shell.gate.noLink')}>
          <p>{ask}</p>
          <p>{tx('web.shell.gate.ownPod', {}, { code: (text) => <code>{text}</code> })}</p>
        </Screen>
      );
    case 'link-refused':
      return (
        <Screen mark={<MeraMark size={96} state="here" />} title={t('web.shell.gate.expired')}>
          <p>
            {t('web.shell.gate.once')} {ask}
          </p>
        </Screen>
      );
    case 'ended':
      return (
        <Screen mark={<MeraMark size={96} state="here" />} title={t('web.shell.gate.ended')}>
          <p>
            {t('web.shell.gate.signedOut')} {ask}
          </p>
        </Screen>
      );
    case 'offline':
      return (
        <Screen mark={<LightSwitch on={false} />} title={t('web.shell.gate.offline')}>
          <p>{t('web.shell.gate.startIt')}</p>
          {again()}
        </Screen>
      );
    case 'unavailable':
      return (
        <Screen mark={<LightSwitch on={false} />} title={t('web.shell.gate.unavailable')}>
          <p>{t('web.shell.gate.seeLog')}</p>
        </Screen>
      );
  }
}
