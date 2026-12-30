import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Icon, type IconName } from './icon';
import { Menu, MenuItem } from './menu';

export interface ChipOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  icon?: IconName;
  danger?: boolean;
}
export interface ChipMenuProps<T extends string> {
  label: string;
  value: T;
  options: ChipOption<T>[];
  onChange: (value: T) => void;
  icon?: IconName;
  className?: string;
}
/** A pill that shows the choice and opens the others. */
export function ChipMenu<T extends string>({ label, value, options, onChange, icon, className }: ChipMenuProps<T>): ReactNode {
  const chosen = options.find((o) => o.value === value)?.label ?? '';
  return (
    <Menu
      label={label}
      trigger={
        <button type="button" aria-label={`${label}: ${chosen}`} className={cn('inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-line px-3.5 text-body font-semibold hover:border-ink-3 active:opacity-85', className)}>
          {icon && <Icon name={icon} size={18} />}
          {chosen}
          <Icon name="expand-more" size={16} />
        </button>
      }
    >
      {options.map((o) => (
        <MenuItem key={o.value} label={o.label} hint={o.hint} icon={o.icon} danger={o.danger} checked={o.value === value} onClick={() => onChange(o.value)} />
      ))}
    </Menu>
  );
}
