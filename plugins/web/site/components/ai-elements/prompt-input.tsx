'use client';

// From Vercel AI Elements (prompt-input), as a light version. Kept: PromptInput (form), PromptInputTextarea (Enter sends, Shift+Enter
// is a new line), PromptInputFooter, PromptInputSubmit (send, stop while busy). Removed: attachments, speech, the command and
// dropdown tools, the `ai` types and nanoid, none of which a text-only chat to the pod uses.
import { Square, ArrowUp } from 'lucide-react';
import type { ComponentProps, FormEvent, KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export const PromptInput = ({ className, onSubmit, ...props }: Omit<ComponentProps<'form'>, 'onSubmit'> & { onSubmit: () => void }) => (
  <form
    className={cn('flex w-full flex-col gap-2 rounded-xl border bg-card p-2 focus-within:border-primary', className)}
    onSubmit={(e: FormEvent) => {
      e.preventDefault();
      onSubmit();
    }}
    {...props}
  />
);

export const PromptInputTextarea = ({ className, onKeyDown, ...props }: ComponentProps<'textarea'>) => (
  <textarea
    rows={1}
    className={cn('field-sizing-content max-h-40 min-h-10 w-full resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-muted-foreground max-md:text-[16px]', className)}
    onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => {
      onKeyDown?.(e);
      if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.defaultPrevented) return;
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    }}
    {...props}
  />
);

export const PromptInputFooter = ({ className, ...props }: ComponentProps<'div'>) => <div className={cn('flex items-center justify-between gap-2', className)} {...props} />;

/** Send, or Stop while a reply is being written. */
export const PromptInputSubmit = ({ busy, onStop, disabled, className, ...props }: ComponentProps<typeof Button> & { busy?: boolean; onStop?: () => void }) =>
  busy ? (
    <Button type="button" size="sm" aria-label="Stop" onClick={onStop} className={cn('size-8 p-0 max-md:size-11', className)} {...props}>
      <Square aria-hidden className="size-3.5 fill-current" />
    </Button>
  ) : (
    <Button type="submit" size="sm" aria-label="Send" disabled={disabled} className={cn('size-8 p-0 max-md:size-11', className)} {...props}>
      <ArrowUp aria-hidden />
    </Button>
  );
