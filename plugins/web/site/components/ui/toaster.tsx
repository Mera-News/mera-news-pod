'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { ToastBadge, ToastMotion } from '@/components/motion/toast';
import { t } from '@/lib/i18n';
import { dropToast, toast, useToast, type ToastItem } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { Button } from './button';

function Card({ item }: { item: ToastItem }) {
  const [undo, setUndo] = useState<'offered' | 'working' | 'undone'>('offered');
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const held = hover || focus || undo === 'working';
  const close = () => {
    if (undo !== 'undone') item.onGone?.();
    dropToast(item.id);
  };
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(close, undo === 'undone' ? 1400 : item.undo ? 6000 : 4000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the card is keyed by its toast
  }, [held, undo]);
  const run = async () => {
    setUndo('working');
    try {
      await item.undo!();
      setUndo('undone');
    } catch (e) {
      dropToast(item.id);
      toast({ tone: 'error', title: e instanceof Error ? e.message : t('common.tryAgain') });
    }
  };
  return (
    <ToastMotion className="pointer-events-auto w-full">
      <div
        role={item.tone === 'error' ? 'alert' : undefined}
        onPointerEnter={() => setHover(true)}
        onPointerLeave={() => setHover(false)}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        className="flex w-full flex-wrap items-center gap-3 rounded-group border border-line bg-surface p-3 shadow-[0_14px_34px_rgb(0_0_0/0.5)] in-data-[theme=light]:shadow-[0_14px_34px_rgb(0_0_0/0.16)]"
      >
        <ToastBadge tone={undo === 'undone' ? 'success' : (item.tone ?? 'neutral')} />
        <div className="min-w-[40%] flex-1">
          <div className="line-clamp-2 text-body font-semibold">{undo === 'undone' ? t('feedbackTree.undoneTitle') : item.title}</div>
          {undo !== 'undone' && item.body && <div className="line-clamp-3 text-small text-ink-2">{item.body}</div>}
        </div>
        {undo !== 'undone' && (item.undo || item.action) && (
          <div className={cn('flex gap-2', item.body && 'w-full justify-end')}>
            {item.action && (
              <Button
                size="sm"
                variant={item.body ? 'main' : 'text'}
                onClick={() => {
                  item.action!.run();
                  close();
                }}
              >
                {item.action.label}
              </Button>
            )}
            {item.undo && (
              <Button size="sm" variant={item.body ? 'outline' : 'text'} busy={undo === 'working'} onClick={() => void run()}>
                {t('articleMenu.undo')}
              </Button>
            )}
          </div>
        )}
      </div>
    </ToastMotion>
  );
}

/** Top centre of the page area, one at a time. */
export function Toaster(): ReactNode {
  const item = useToast();
  return (
    // Always in the tree, so a screen reader hears what arrives in it.
    <div role="status" className="pointer-events-none absolute inset-x-4 top-[68px] z-60 mx-auto max-w-[440px]">
      {item && <Card key={item.id} item={item} />}
    </div>
  );
}
