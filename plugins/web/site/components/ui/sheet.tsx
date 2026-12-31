'use client';

import { Dialog } from '@base-ui/react/dialog';
import type { ComponentProps, ReactNode } from 'react';
import { t } from '@/lib/i18n';
import { useSetup } from '@/lib/setup';
import { cn } from '@/lib/utils';
import { IconButton } from './icon-button';

/** The frame's page area: in setup a dialog lies over it only, so the card stays free. */
export const PAGE_AREA = 'page-area';

/** `initialFocus` for a dialog whose one job is a field: the field, not the close button. A finger gets no keyboard unasked. */
export const theField = (by: string) => (by !== 'touch' && document.querySelector<HTMLElement>('[data-overlay] textarea')) || true;

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  size?: 'normal' | 'small';
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}
/** A dialog, or under 768 px a bottom sheet. Without `title`, put a `Dialog.Title` inside for its name. */
export function Sheet({ open, onClose, title, size = 'normal', footer, children, className, initialFocus }: SheetProps & { initialFocus?: ComponentProps<typeof Dialog.Popup>['initialFocus'] }): ReactNode {
  const setup = useSetup().on;
  const inArea = setup ? (globalThis.document?.getElementById(PAGE_AREA) ?? undefined) : undefined;
  const place = inArea ? 'absolute' : 'fixed';
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()} modal={!inArea} disablePointerDismissal={!!inArea}>
      <Dialog.Portal container={inArea}>
        <Dialog.Backdrop className={cn(place, 'inset-0 z-40 bg-dim transition-opacity duration-120 data-ending-style:opacity-0 data-ending-style:duration-90 data-starting-style:opacity-0')} />
        <Dialog.Popup
          data-overlay
          initialFocus={initialFocus}
          className={cn(
            place,
            'top-1/2 left-1/2 z-40 flex max-h-[80%] w-[560px] max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-dialog border border-line bg-base text-ink outline-none',
            'transition-[opacity,translate] duration-120 data-ending-style:opacity-0 data-ending-style:duration-90 data-starting-style:opacity-0',
            'max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:w-full max-md:max-w-full max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-b-none max-md:pb-[env(safe-area-inset-bottom)] max-md:data-starting-style:translate-y-4',
            size === 'small' && 'w-[420px]',
            className,
          )}
        >
          <div aria-hidden className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-line md:hidden" />
          <div className="flex shrink-0 items-start gap-3 px-5 pt-3">
            {title && <Dialog.Title className="min-w-0 flex-1 pt-1.5 text-title">{title}</Dialog.Title>}
            <IconButton icon="close" label={t('floatingChat.close')} onClick={onClose} className="ms-auto" />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-2 pb-5">{children}</div>
          {footer && <div className="flex shrink-0 flex-wrap justify-end gap-2 px-5 pb-5">{footer}</div>}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
