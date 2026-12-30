'use client';

import { Input as InputPrimitive } from '@base-ui/react/input';
import { cn } from '@/lib/utils';

function Input({ className, ...props }: InputPrimitive.Props) {
  return (
    <InputPrimitive
      data-slot="input"
      className={cn(
        // 16 px on a phone, or Safari zooms the page when the field takes the focus.
        'h-11 w-full min-w-0 rounded-full border border-line bg-surface px-4 text-body text-ink outline-none placeholder:text-ink-3 focus-visible:border-ink-3 disabled:cursor-default disabled:opacity-45 max-md:text-[16px]',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
