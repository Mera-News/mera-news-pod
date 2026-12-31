'use client';

// "Who should fetch your news?", and coming back to a server that is already on this computer.
import { useState, type ReactNode } from 'react';
import { SourcePicture } from '@/components/motion/source-picture';
import { Command } from '@/components/settings/ai-form';
import { Button } from '@/components/ui/button';
import { confirm } from '@/components/ui/confirm';
import { Icon } from '@/components/ui/icon';
import type { Reads } from '@/lib/api';
import { number } from '@/lib/format';
import { t } from '@/lib/i18n';
import { aboutMegabytes } from '@/lib/news-cost';
import { cn } from '@/lib/utils';
import { Back, Footer, Problem, Screen } from './setup-parts';
import type { ApiError } from '@/components/session';

const k = 'web.newsServer.choice';
export type Kind = 'mera' | 'own';
/** The model on disk and the news of a first fetch, beside the program. */
const BESIDE_PROGRAM = 162_000_000;

export interface ChoiceProps {
  source: Reads['/api/news-source/'];
  server: Reads['/api/news-server/'] | null;
  settings: boolean;
  error: ApiError | null;
  onContinue: (kind: Kind) => void;
  onCancel: () => void;
  onConnect: () => void;
  onForget: (which: 'mera' | 'other') => void;
}

function Card({ kind, chosen, disabled, moving, onPick, onHover, inUse, lines, note, children }: {
  kind: Kind;
  chosen: boolean;
  disabled?: boolean;
  moving: boolean;
  onPick: () => void;
  onHover: (kind: Kind | null) => void;
  inUse: boolean;
  lines: [string, string][] | null;
  note?: string;
  children?: ReactNode;
}) {
  return (
    <label
      onPointerEnter={() => onHover(kind)}
      onPointerLeave={() => onHover(null)}
      onFocus={() => onHover(kind)}
      onBlur={() => onHover(null)}
      // From 768 the two cards share their rows, so each line stands beside the other's.
      className={cn('flex flex-col gap-3 rounded-group border-2 bg-surface p-4 md:row-span-full md:grid md:grid-rows-subgrid', chosen ? 'border-ink' : 'border-line', !disabled && 'cursor-pointer')}
    >
      <span className={cn('flex items-start gap-3', disabled && 'opacity-45')}>
        <input type="radio" name="news-server-kind" value={kind} checked={chosen} disabled={disabled} onChange={onPick} className="mt-1 size-5 shrink-0 accent-ink" />
        <span className="min-w-0 flex-1">
          <span className="block text-title">{t(`${k}.${kind}Name`)}</span>
          <span className="block text-small text-ink-2">{t(`${k}.${kind}By`)}</span>
        </span>
        {(inUse || kind === 'mera') && <span className="text-caption text-ink-2">{t(inUse ? `${k}.inUse` : `${k}.recommended`)}</span>}
      </span>
      <span className={cn('flex justify-center max-md:hidden', disabled && 'opacity-45')}>
        <SourcePicture kind={kind} moving={moving && !disabled} />
      </span>
      {lines && (
        <dl className="flex flex-col gap-2 text-body md:row-span-6 md:grid md:grid-rows-subgrid">
          {lines.map(([label, value]) => (
            <div key={label} className="grid grid-cols-[96px_1fr] gap-x-3">
              <dt className="text-ink-2">{t(`${k}.${label}`)}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <span className={cn('flex flex-col gap-3 empty:hidden', !lines && 'md:row-span-7')}>
        {note && <span className="text-small text-ink-2">{note}</span>}
        {children}
      </span>
    </label>
  );
}

export function ChoiceScreen({ source, server, settings, error, onContinue, onCancel, onConnect, onForget }: ChoiceProps): ReactNode {
  const view = server?.supervised ? server : null;
  const unsupported = view?.state === 'unsupported';
  const manual = server?.supervised === false;
  const cannot = unsupported || manual;
  const used = settings ? source.kind : null;
  const [picked, setPicked] = useState<Kind | null>(used === 'other' ? null : (used ?? (source.kind === 'own' ? 'own' : 'mera')));
  const [hover, setHover] = useState<Kind | null>(null);
  const chosen = picked === 'own' && cannot ? null : picked;

  const here = view?.state === 'downloaded';
  const before = view && !view.inUse && view.dataBytes > 0 ? aboutMegabytes(view.dataBytes) : null;
  const size = view && view.bytes !== null && view.modelBytes !== null && view.diskBytes !== null ? { get: aboutMegabytes(view.bytes + view.modelBytes), disk: aboutMegabytes(view.diskBytes + BESIDE_PROGRAM) } : null;
  const first = before !== null ? t(`${k}.ownFirstBefore`, { mb: number(before) }) : here ? t(`${k}.ownFirstHere`) : size ? t(`${k}.ownFirst`, { mb: number(size.get) }) : t(`${k}.ownFirstUnknown`);
  const lines = (kind: Kind): [string, string][] => [
    ['fetches', t(`${k}.${kind}Fetches`)],
    ['firstNews', kind === 'mera' ? t(`${k}.meraFirst`) : first],
    ['youNeed', kind === 'mera' ? t(`${k}.meraNeed`) : size ? t(`${k}.ownNeed`, { mb: number(size.disk) }) : t(`${k}.ownNeedUnknown`)],
    ['internet', t(`${k}.${kind}Internet`)],
    ['same', t(`${k}.${kind}Same`)],
    ['topics', t(`${k}.${kind}Topics`)],
  ];
  const windows = typeof navigator !== 'undefined' && navigator.userAgent.includes('Windows');
  const link = 'inline-flex min-h-11 cursor-pointer items-center gap-1 self-start text-start text-info hover:underline';

  return (
    <Screen title={t(`${k}.title`)} width="max-w-[960px]">
      <p className="text-body text-ink-2">{t(`${k}.idea`)}</p>
      <div role="radiogroup" aria-label={t(`${k}.title`)} className="grid gap-3 md:grid-cols-2 md:grid-rows-[auto_auto_repeat(6,auto)_auto]">
        <Card kind="mera" chosen={chosen === 'mera'} moving={hover === 'mera' || chosen === 'mera'} onPick={() => setPicked('mera')} onHover={setHover} inUse={used === 'mera'} lines={lines('mera')}>
          {source.keySaved && source.kind !== 'mera' && (
            <button type="button" className={link} onClick={() => onForget('mera')}>
              {t(`${k}.forgetMera`)}
            </button>
          )}
        </Card>
        <Card
          kind="own"
          chosen={chosen === 'own'}
          disabled={cannot}
          moving={hover === 'own' || chosen === 'own'}
          onPick={() => setPicked('own')}
          onHover={setHover}
          inUse={used === 'own'}
          lines={cannot ? null : lines('own')}
          note={cannot ? undefined : t(`${k}.ownFoot`)}
        >
          {cannot && <span className="text-body text-ink">{t(unsupported ? `${k}.intel` : `${k}.manual`)}</span>}
          {manual && <Command text={windows ? 'irm https://mera.news/install.ps1 | iex' : 'curl -fsSL https://mera.news/install.sh | sh'} />}
        </Card>
      </div>
      <div className="flex flex-wrap items-center gap-x-6">
        <button type="button" className={link} onClick={onConnect}>
          {t(`${k}.connect`)}
          <Icon name="chevron-right" size={18} className="rtl:-scale-x-100" />
        </button>
        {used === 'other' && <span className="text-caption text-ink-2">{t(`${k}.inUse`)}</span>}
        {source.other && source.kind !== 'other' && (
          <button type="button" className={link} onClick={() => onForget('other')}>
            {t(`${k}.forgetHost`, { host: source.other.host })}
          </button>
        )}
      </div>
      <Problem error={error} />
      <Footer
        start={
          settings && (
            // Under 768 the header's arrow does the same, and the row is for Continue.
            <Button variant="text" className="max-md:hidden" onClick={onCancel}>
              {t('common.cancel')}
            </Button>
          )
        }
      >
        <Button disabled={!chosen} className="max-md:w-full" onClick={() => chosen && onContinue(chosen)}>
          {t('web.newsServer.continue')}
        </Button>
      </Footer>
    </Screen>
  );
}

/** A source the AI app set while installing Mera News. */
export function SetScreen({ onContinue, onChange }: { onContinue: () => void; onChange: () => void }): ReactNode {
  return (
    <Screen title={t(`${k}.setTitle`)} width="max-w-[480px]">
      <Footer
        start={
          <Button variant="text" onClick={onChange}>
            {t(`${k}.change`)}
          </Button>
        }
      >
        <Button onClick={onContinue}>{t('web.newsServer.continue')}</Button>
      </Footer>
    </Screen>
  );
}

export function BeforeScreen({ dataBytes, download, error, busy, onUse, onOver, onBack }: { dataBytes: number; download: number; error: ApiError | null; busy: boolean; onUse: () => void; onOver: () => void; onBack: () => void }): ReactNode {
  const again = 'web.newsServer.again';
  const over = async () => {
    const yes = await confirm({ title: t(`${again}.confirmTitle`), body: t(`${again}.confirmBody`, { mb: number(aboutMegabytes(download)) }), confirm: t(`${again}.confirm`), danger: true });
    if (yes) onOver();
  };
  return (
    <Screen title={t(`${again}.title`)} width="max-w-[480px]">
      <p className="text-body">{t(`${again}.left`, { mb: number(aboutMegabytes(dataBytes)) })}</p>
      <div className="flex flex-wrap gap-2">
        <Button busy={busy} onClick={onUse}>
          {t(`${again}.use`)}
        </Button>
        <Button variant="text" disabled={busy} onClick={() => void over()}>
          {t(`${again}.over`)}
        </Button>
      </div>
      <Problem error={error} />
      <Footer start={<Back onClick={onBack} />} />
    </Screen>
  );
}
