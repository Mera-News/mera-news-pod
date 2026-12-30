'use client';

import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import { HexRing } from '@/components/motion/hex-ring';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Icon, type IconName } from './icon';

const filled = 'bg-ink text-on-accent hover:opacity-92';
const quiet = 'text-ink-2 hover:bg-surface hover:text-ink';

const buttonVariants = cva(
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full text-center text-body font-semibold select-none active:opacity-85 disabled:cursor-default disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        main: filled,
        default: filled,
        outline: 'border border-line text-ink hover:border-ink-3',
        text: quiet,
        ghost: quiet,
        danger: 'border border-line text-negative hover:border-ink-3',
      },
      size: {
        md: 'min-h-12 px-5 py-2 max-md:min-h-13',
        default: 'min-h-12 px-5 py-2 max-md:min-h-13',
        sm: 'min-h-9 px-3.5 py-1.5',
      },
    },
    defaultVariants: { variant: 'main', size: 'md' },
  },
);

export type ButtonProps = ButtonPrimitive.Props & VariantProps<typeof buttonVariants> & { icon?: IconName; /** At work: takes no click. */ busy?: boolean };

function Button({ className, variant, size, icon, busy, disabled, children, ...props }: ButtonProps) {
  return (
    <ButtonPrimitive data-slot="button" className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || busy} aria-busy={busy || undefined} {...props}>
      {busy ? <HexRing size={16} label={t('common.loading')} /> : icon && <Icon name={icon} size={18} />}
      {children}
    </ButtonPrimitive>
  );
}

export { Button, buttonVariants };
