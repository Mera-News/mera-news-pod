// From Vercel AI Elements (message). Kept: Message and MessageContent. Removed: MessageResponse (the streamdown markdown renderer),
// actions, branches and attachments, which need the `ai` runtime, streamdown and tooltip packages this site does not ship.
import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

export type MessageProps = HTMLAttributes<HTMLDivElement> & { from: 'user' | 'assistant' };

export const Message = ({ className, from, ...props }: MessageProps) => (
  <div className={cn('group flex w-full max-w-[95%] flex-col gap-2', from === 'user' ? 'is-user ml-auto justify-end' : 'is-assistant', className)} {...props} />
);

export const MessageContent = ({ children, className, ...props }: HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      'flex w-fit max-w-full min-w-0 flex-col gap-2 overflow-hidden text-sm',
      'group-[.is-user]:ml-auto group-[.is-user]:rounded-lg group-[.is-user]:bg-muted group-[.is-user]:px-4 group-[.is-user]:py-3',
      'group-[.is-assistant]:text-foreground',
      className,
    )}
    {...props}
  >
    {children}
  </div>
);
