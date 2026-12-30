import type { MouseEvent, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Icon, type IconName } from './icon';

export interface IconButtonProps {
  icon: IconName;
  /** Also its tooltip. */
  label: string;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
  filled?: boolean;
  size?: 16 | 20 | 24;
  pressed?: boolean;
  disabled?: boolean;
  className?: string;
}
/** 36 px to the eye, 44 to the finger. */
export function IconButton({ icon, label, onClick, filled, size = 20, pressed, disabled, className }: IconButtonProps): ReactNode {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'relative inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full before:absolute before:-inset-1 active:opacity-85 disabled:cursor-default disabled:opacity-45',
        filled || pressed ? 'bg-ink text-on-accent hover:opacity-92' : 'text-ink hover:bg-surface in-[.bg-surface]:hover:bg-raised',
        className,
      )}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}
