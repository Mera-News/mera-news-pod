'use client';

import { Menu as Base } from '@base-ui/react/menu';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Icon, type IconName } from './icon';

export interface MenuProps {
  label: string;
  /** Its own button. Without one the menu is open while `at` is set. */
  trigger?: ReactElement;
  /** An element to open beside, or a point (a context click). */
  at?: HTMLElement | { x: number; y: number } | null;
  /** Closed by a choice, Escape or a click outside. */
  onClose?: () => void;
  children: ReactNode;
  className?: string;
}
export function Menu({ label, trigger, at, onClose, children, className }: MenuProps): ReactNode {
  const [shown, setShown] = useState(false);
  const anchor = useMemo(() => {
    if (!at || 'getBoundingClientRect' in at) return at ?? undefined;
    return { getBoundingClientRect: () => new DOMRect(at.x, at.y, 0, 0) };
  }, [at]);
  return (
    <Base.Root
      open={trigger ? shown : !!at}
      onOpenChange={(open) => {
        setShown(open);
        if (!open) onClose?.();
      }}
    >
      {trigger && <Base.Trigger render={trigger} />}
      <Base.Portal>
        {/* Under 768 px it is a bottom sheet: the positioner's own placement is set aside. */}
        <Base.Positioner anchor={anchor} sideOffset={4} align="end" collisionPadding={8} className="z-50 max-md:fixed! max-md:inset-x-0! max-md:top-auto! max-md:bottom-0! max-md:transform-none!">
          <Base.Popup
            data-overlay
            aria-label={label}
            className={cn(
              'max-h-[min(70dvh,var(--available-height))] w-[280px] overflow-y-auto rounded-group border border-line bg-base p-1 shadow-[0_8px_16px_rgb(0_0_0/0.35)] outline-none transition-opacity duration-120 data-ending-style:opacity-0 data-ending-style:duration-90 data-starting-style:opacity-0 max-md:max-h-[70dvh] max-md:w-full max-md:rounded-b-none max-md:pb-[max(0.5rem,env(safe-area-inset-bottom))]',
              className,
            )}
          >
            {children}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}

export interface MenuItemProps {
  icon?: IconName;
  label: string;
  hint?: string;
  danger?: boolean;
  checked?: boolean;
  /** Opens another level: a chevron, and the menu stays open. */
  opens?: boolean;
  onClick: () => void;
  className?: string;
}
const ITEM = 'flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-chip px-3 py-1.5 text-start text-body outline-none data-highlighted:bg-surface';
export function MenuItem({ icon, label, hint, danger, checked, opens, onClick, className }: MenuItemProps): ReactNode {
  return (
    <Base.Item
      closeOnClick={!opens}
      onClick={onClick}
      {...(checked !== undefined && { role: 'menuitemradio', 'aria-checked': checked })}
      className={cn(ITEM, danger ? 'text-negative' : 'text-ink', className)}
    >
      {icon && <Icon name={icon} size={20} className="shrink-0" />}
      <span className="min-w-0 flex-1">
        {label}
        {hint && <span className="block text-small text-ink-2">{hint}</span>}
      </span>
      {checked && <Icon name="check" size={18} className="shrink-0" />}
      {opens && <Icon name="chevron-right" size={18} className="shrink-0 rtl:-scale-x-100" />}
    </Base.Item>
  );
}

export interface MenuLevelProps {
  title?: string;
  note?: string;
  onBack: () => void;
  children: ReactNode;
  className?: string;
}
export function MenuLevel({ title, note, onBack, children, className }: MenuLevelProps): ReactNode {
  return (
    <div className={className}>
      <Base.Item closeOnClick={false} onClick={onBack} className={cn(ITEM, 'text-ink-2')}>
        <Icon name="arrow-back" size={20} className="rtl:-scale-x-100" />
        {t('common.back')}
      </Base.Item>
      {title && <div className="px-3 pt-2 text-body font-semibold">{title}</div>}
      {note && <div className="px-3 pb-1 text-small text-ink-2">{note}</div>}
      {children}
    </div>
  );
}
