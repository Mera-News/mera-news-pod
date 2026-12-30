'use client';

import { cn } from '@/lib/utils';

/** The first-run bar: the mark, the name, and which step this is. */
export function StartTopBar({ page, of }: { page: number; of: number }) {
  return (
    <div className="flex min-h-12 items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element -- a static export has no image server */}
      <img src="/mark.png" alt="" width={28} height={28} className="size-7 rounded-[8px]" />
      <span className="font-semibold">Mera News</span>
      <div className="flex-1" />
      <span className="text-[13px] text-muted-foreground">{page} of {of}</span>
      <div aria-hidden className="flex items-center gap-1.5">
        {Array.from({ length: of }, (_, i) => i + 1).map((i) => (
          <span key={i} className={cn('h-1.5 rounded-full', i === page ? 'w-[18px] bg-foreground' : i < page ? 'w-1.5 bg-muted-foreground/60' : 'w-1.5 bg-border')} />
        ))}
      </div>
    </div>
  );
}
