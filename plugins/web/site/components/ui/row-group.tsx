import Link from 'next/link';
import type { ReactNode } from 'react';
import { SwitchKnob } from '@/components/motion/controls';
import { cn } from '@/lib/utils';
import { ChipMenu, type ChipOption } from './chip-menu';
import { Icon, type IconName } from './icon';

export interface RowGroupProps {
  title?: string;
  children: ReactNode;
  className?: string;
}
export function RowGroup({ title, children, className }: RowGroupProps): ReactNode {
  return (
    <section className={className} aria-label={title}>
      {title && <h3 className="px-4 pb-2 text-small text-ink-3">{title}</h3>}
      <div className="rounded-group bg-surface p-1">{children}</div>
    </section>
  );
}

const ROW = 'flex min-h-12 w-full items-center gap-3 rounded-chip border border-transparent px-3 py-2 text-start';
const PRESSABLE = 'cursor-pointer hover:border-ink-3 hover:bg-raised active:opacity-85 disabled:cursor-default disabled:opacity-45 disabled:hover:border-transparent disabled:hover:bg-transparent';

/** Icon, words, and what stands at the end. The words wrap, and the end drops under them when little is left. */
function Line({ icon, title, caption, danger, children }: { icon?: IconName; title: string; caption?: ReactNode; danger?: boolean; children?: ReactNode }) {
  return (
    <>
      {icon && <Icon name={icon} size={20} className={cn('shrink-0', danger ? 'text-negative' : 'text-ink-2')} />}
      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-x-3 gap-y-1">
        <span className="min-w-[40%] flex-1">
          <span className={cn('block text-body', danger && 'text-negative')}>{title}</span>
          {caption && <span className="block text-small text-ink-2">{caption}</span>}
        </span>
        {children}
      </span>
    </>
  );
}

export interface RowProps {
  icon?: IconName;
  title: string;
  caption?: ReactNode;
  value?: ReactNode;
  href?: string;
  onClick?: () => void;
  current?: boolean;
  dot?: boolean;
  end?: ReactNode;
  danger?: boolean;
  /** False: the row's page stands beside it, so no arrow. */
  chevron?: boolean;
  className?: string;
}
export function Row({ icon, title, caption, value, href, onClick, current, dot, end, danger, chevron = true, className }: RowProps): ReactNode {
  const cls = cn(ROW, (href || onClick) && PRESSABLE, current && 'relative bg-raised', className);
  const inner = (
    <>
      {current && <span aria-hidden className="pointer-events-none absolute inset-y-2.5 start-0 w-0.5 bg-ink" />}
      <Line icon={icon} title={title} caption={caption} danger={danger}>
        {value !== undefined && <span className="text-body text-ink-2">{value}</span>}
        {end}
      </Line>
      {/* Amber: a row's dot says something needs the reader. */}
      {dot && <span aria-hidden className="size-2 shrink-0 rounded-full bg-warning" />}
      {chevron && (href || onClick) && !end && <Icon name="chevron-right" size={18} className="shrink-0 text-ink-3 rtl:-scale-x-100" />}
    </>
  );
  if (href)
    return (
      <Link href={href} onClick={onClick} aria-current={current || undefined} className={cls}>
        {inner}
      </Link>
    );
  if (onClick)
    return (
      <button type="button" onClick={onClick} aria-current={current || undefined} className={cls}>
        {inner}
      </button>
    );
  return <div className={cls}>{inner}</div>;
}

export interface SwitchRowProps {
  title: string;
  caption?: ReactNode;
  on: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  className?: string;
}
export function SwitchRow({ title, caption, on, onChange, disabled, className }: SwitchRowProps): ReactNode {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)} className={cn(ROW, PRESSABLE, className)}>
      <Line title={title} caption={caption}>
        <span aria-hidden className={cn('relative h-[28px] w-[46px] shrink-0 rounded-full', on ? 'bg-ink' : 'bg-line')}>
          <SwitchKnob on={on} />
        </span>
      </Line>
    </button>
  );
}

export interface MenuRowProps<T extends string> {
  icon?: IconName;
  title: string;
  caption?: ReactNode;
  value: T;
  options: ChipOption<T>[];
  onChange: (value: T) => void;
  className?: string;
}
export function MenuRow<T extends string>({ icon, title, caption, value, options, onChange, className }: MenuRowProps<T>): ReactNode {
  return <Row icon={icon} title={title} caption={caption} className={className} end={<ChipMenu label={title} value={value} options={options} onChange={onChange} />} />;
}
