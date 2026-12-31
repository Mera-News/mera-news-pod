'use client';

// What the publication is to the person: one dropdown, the support box and the two questions they raise.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePost } from '@/components/session';
import { Button, buttonVariants } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Menu, MenuItem } from '@/components/ui/menu';
import { Sheet } from '@/components/ui/sheet';
import type { PublicationChoice, PublicationPage, Writes } from '@/lib/api';
import { inSentence } from '@/lib/format';
import { t } from '@/lib/i18n';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

const CHOICES: Record<PublicationChoice, { label: string; icon: string; ink: string; hint?: string }> = {
  none: { label: 'publicationPage.noPreference', icon: 'remove', ink: '' },
  hidden: { label: 'publicationPage.notPreferred', icon: 'do-not-disturb-on', ink: 'text-negative', hint: 'publicationPage.notPreferHint' },
  preferred: { label: 'publicationPage.preferred', icon: 'star', ink: 'text-positive' },
  subscribed: { label: 'publicationPage.subscribed', icon: 'card-membership', ink: 'text-gold' },
};

const couldNotSave = () => toast({ tone: 'error', title: t('you.sources.saveError') });

export function Preference({ page, reload, children }: { page: PublicationPage; reload(): Promise<void>; children?: ReactNode }) {
  const post = usePost();
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);
  const [ask, setAsk] = useState(false);
  const publisher = page.shownName;
  const ref = { publisherId: page.publisherId, name: page.name, country: page.country };

  const choose = async (next: PublicationChoice) => {
    if (next === page.choice) return;
    // A star from a preferred country is not this page's to clear.
    if (next === 'none' && page.fromCountry) return setHelp(true);
    setBusy(true);
    try {
      const { undo } = await post<Writes['/api/publications/set/'][1]>('/api/publications/set/', { ...ref, choice: next });
      if (next === 'hidden')
        toast({
          tone: 'success',
          title: t('articleMenu.notPreferredDone', { publisher }),
          undo: async () => {
            await post('/api/undo/', { undo });
            await reload();
          },
          // Its stories leave only once the hide can no longer be taken back.
          onGone: () => void post('/api/publications/keep/', { undo }).catch(() => {}),
        });
      else if (next === 'subscribed') toast({ tone: 'success', title: t('subscriptions.added', { publisher }) });
      else if (page.choice === 'subscribed') toast({ tone: 'success', title: t('subscriptions.removed', { publisher }) });
      await reload();
    } catch {
      couldNotSave();
    } finally {
      setBusy(false);
    }
  };

  // Back from the publisher's own subscribe page: asked once, and never again after "Not yet".
  const left = useRef(false);
  useEffect(() => {
    if (!page.askSubscribed) return;
    const back = () => {
      if (!left.current || document.visibilityState !== 'visible') return;
      left.current = false;
      setAsk(true);
    };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [page.askSubscribed]);

  const chosen = CHOICES[page.choice];
  const ink = page.fromCountry ? 'text-ink-3' : chosen.ink;
  const options = (Object.keys(CHOICES) as PublicationChoice[]).filter((c) => c !== 'subscribed' || page.canSubscribe || page.choice === 'subscribed');
  const label = t('publicationPage.prefA11y', { publisher, choice: t(chosen.label) });

  return (
    <>
      <div className="flex flex-col items-start gap-2">
        <Menu
          label={label}
          trigger={
            <button type="button" aria-label={label} disabled={busy} className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-line px-3.5 text-body font-semibold hover:border-ink-3 disabled:opacity-45">
              {page.choice === 'none' ? <span aria-hidden className="size-3.5 rounded-full border-[1.5px] border-dashed border-ink-2" /> : <Icon name={chosen.icon} size={16} className={ink} />}
              <span className={ink}>{t(chosen.label)}</span>
              <Icon name="expand-more" size={16} />
            </button>
          }
        >
          {options.map((c) => (
            <MenuItem key={c} icon={CHOICES[c].icon} label={t(CHOICES[c].label)} hint={CHOICES[c].hint && t(CHOICES[c].hint!)} checked={c === page.choice} onClick={() => void choose(c)} className={CHOICES[c].ink} />
          ))}
        </Menu>
        {page.fromCountry && <p className="text-caption text-ink-3">{t('publicationPage.includedWith', { country: inSentence(page.fromCountry) })}</p>}
      </div>
      {children}
      {page.subscribeUrl && page.choice !== 'subscribed' && (
        <div className="flex flex-col gap-3 rounded-group border border-line bg-surface p-4">
          <p className="text-body text-ink-2">
            {page.opened30 > 0 && `${t('publicationPage.openedCount', { count: page.opened30, publisher })} `}
            {t('publicationPage.supportLine')}
          </p>
          <a href={page.subscribeUrl} target="_blank" rel="noopener noreferrer" onClick={() => (left.current = true)} className={cn(buttonVariants({ variant: 'main' }), 'w-full')}>
            {t('subscriptions.subscribeAt', { publisher })}
          </a>
        </div>
      )}
      <Sheet open={help} onClose={() => setHelp(false)} size="small" title={t('publicationPage.preferred')}>
        <p className="text-body text-ink-2">{t('publicationPage.includedWithHelp', { country: inSentence(page.fromCountry ?? '') })}</p>
      </Sheet>
      {/* Closing it saves nothing. */}
      <Sheet
        open={ask}
        onClose={() => setAsk(false)}
        size="small"
        title={t('subscriptions.confirmTitle', { publisher })}
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setAsk(false);
                void post('/api/publications/not-yet/', ref).then(reload, couldNotSave);
              }}
            >
              {t('subscriptions.confirmNo')}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setAsk(false);
                void choose('subscribed');
              }}
            >
              {t('subscriptions.confirmYes')}
            </Button>
          </>
        }
      >
        <p className="text-body text-ink-2">{t('subscriptions.confirmBody', { publisher })}</p>
      </Sheet>
    </>
  );
}
