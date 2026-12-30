'use client';

import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import { Icon, type IconName } from './icon';

const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-medium transition-colors outline-none select-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/85',
        main: 'bg-primary text-primary-foreground hover:bg-primary/85',
        outline: 'border bg-transparent text-foreground hover:bg-muted',
        ghost: 'text-muted-foreground hover:bg-muted hover:text-foreground',
        text: 'text-muted-foreground hover:bg-muted hover:text-foreground',
        danger: 'border bg-transparent text-primary hover:bg-muted',
      },
      size: {
        default: 'h-9 px-4 text-sm max-md:h-11 max-md:px-5 max-md:text-[15px]',
        md: 'h-9 px-4 text-sm max-md:h-11 max-md:px-5 max-md:text-[15px]',
        sm: 'h-8 px-3 text-[13px] max-md:h-11 max-md:px-4 max-md:text-[15px]',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export type ButtonProps = ButtonPrimitive.Props & VariantProps<typeof buttonVariants> & { icon?: IconName; /** At work: takes no click. */ busy?: boolean };

function Button({ className, variant, size, icon, busy, disabled, children, ...props }: ButtonProps) {
  return (
    <ButtonPrimitive data-slot="button" className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || busy} aria-busy={busy || undefined} {...props}>
      {icon && <Icon name={icon} size={18} />}
      {children}
    </ButtonPrimitive>
  );
}

export { Button, buttonVariants };
