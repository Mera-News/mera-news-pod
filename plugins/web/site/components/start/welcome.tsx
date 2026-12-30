'use client';

// Meet Mera News and agree: the welcome film's last frame, still, the title, the Mera Protocol in one line and the terms.
import { useMemo, useState } from 'react';
import { MeraMark } from '@/components/glyphs/mera-mark';
import { useOwnSources } from '@/components/source-progress';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { t } from '@/lib/i18n';
import { ICON_TRANSFORM, shapePath, stillField, tilePath, VIEW_BOX } from './still';
import { Title } from './title';

const LINKS = [
  ['auth.firstLaunch.privacy', 'https://mera.news/privacy'],
  ['auth.firstLaunch.terms', 'https://mera.news/terms'],
  ['auth.firstLaunch.faq', 'https://mera.news/faq'],
] as const;
const RULES_PAGE = 'https://mera.news/en/docs/mera-protocol';

/** Decoration only, so no screen reader reads it. The tile stays dark in the light theme too. */
function FilmStill() {
  const [field, tile] = useMemo(() => [stillField().map((s) => ({ d: shapePath(s), alpha: s.alpha.toFixed(2) })), tilePath()], []);
  return (
    <svg viewBox={VIEW_BOX} className="max-h-[42dvh] min-h-[180px] w-full shrink text-ink dark:text-white" aria-hidden focusable="false">
      <path d={tile} fill="#333333" />
      {field.map((s) => (
        <path key={s.d} d={s.d} fill="currentColor" fillOpacity={s.alpha} fillRule="evenodd" />
      ))}
      <g transform={ICON_TRANSFORM} fill="none" stroke="#ffffff">
        <g clipPath="url(#mm-in)" style={{ color: '#999999' }}>
          <use href="#mm-cards" />
        </g>
        <use href="#mm-cone" fill="#ffffff" fillOpacity="0.3" stroke="none" />
        <rect x="490" y="465" width="150" height="110" rx="14" strokeWidth="16" />
        <use href="#mm-hex" strokeWidth="24" strokeLinejoin="round" />
        <circle cx="512" cy="748" r="16" fill="#ffffff" stroke="none" />
      </g>
    </svg>
  );
}

/** The Mera mark with a small lock on its corner. */
function ProtocolMark({ size }: { size: number }) {
  return (
    <span aria-hidden className="relative inline-flex shrink-0">
      <MeraMark size={size} />
      <span className="absolute -end-0.5 -bottom-0.5 flex size-[18px] items-center justify-center rounded-full bg-base">
        <Icon name="lock" size={16} />
      </span>
    </span>
  );
}

/** The Mera Protocol in one screen: the one rule, what stays on this computer and what leaves it. */
function Rules({ open, onClose }: { open: boolean; onClose: () => void }) {
  // With the reader's own news server, topics go to it and the publications are asked from here.
  const own = useOwnSources();
  const parts = ['stays', 'leaves', 'ai'] as const;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('meraProtocol.title')}
      size="small"
      footer={
        <>
          <a href={RULES_PAGE} target="_blank" rel="noopener noreferrer" className="me-auto inline-flex min-h-11 items-center gap-1 text-body text-info hover:underline">
            {t('auth.firstLaunch.rules.readFull')}
            <Icon name="open-in-new" size={16} />
          </a>
          <Button onClick={onClose}>{t('common.done')}</Button>
        </>
      }
    >
      <p className="text-headline">{t('web.start.rules.rule')}</p>
      {parts.map((part) => (
        <div key={part} className="mt-4">
          <h3 className="text-body font-semibold">{t(`web.start.rules.${part}Title`)}</h3>
          <p className="text-body text-ink-2">{t(`web.start.rules.${part === 'leaves' && own ? 'leavesOwn' : part}`)}</p>
        </div>
      ))}
    </Sheet>
  );
}

export function Welcome({ busy, onAgree }: { busy: boolean; onAgree: () => void }) {
  const [rules, setRules] = useState(false);
  return (
    <div className="mx-auto flex w-full max-w-[480px] flex-1 flex-col items-center gap-4 px-5 pt-2 pb-6 text-center">
      <FilmStill />
      <Title className="text-[2.0625rem] leading-[1.45] font-bold">{t('auth.firstLaunch.welcome')}</Title>
      <button type="button" onClick={() => setRules(true)} className="flex min-h-[72px] cursor-pointer items-center gap-3 rounded-group px-4 text-start hover:bg-surface">
        <ProtocolMark size={34} />
        <span>
          <span className="block text-[1.0625rem] leading-6 font-semibold">{t('auth.firstLaunch.protected', { protocol: t('meraProtocol.title') })}</span>
          <span className="block text-small text-ink-2">{t('auth.firstLaunch.protectedLine')}</span>
        </span>
      </button>
      <div className="mt-auto flex flex-col items-center text-small text-ink-3">
        <p className="text-balance">{t('web.start.welcome.terms')}</p>
        <p className="flex flex-wrap justify-center">
          {LINKS.map(([key, href]) => (
            <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center px-2 hover:text-ink hover:underline">
              {t(key)}
            </a>
          ))}
        </p>
      </div>
      <Button className="w-full" busy={busy} onClick={onAgree}>
        {t('auth.firstLaunch.agree')}
      </Button>
      <Rules open={rules} onClose={() => setRules(false)} />
    </div>
  );
}
