import Link from 'next/link';
import { cn } from '@/lib/utils';

/** A publisher's name that opens the publication page; plain text when the name is empty. */
export function PublisherLink({ name, className }: { name: string; className?: string }) {
  if (!name) return <span className={className}>Unknown publisher</span>;
  return (
    <Link href={`/publication/?name=${encodeURIComponent(name)}`} className={cn('underline-offset-[3px] hover:underline', className)}>
      {name}
    </Link>
  );
}
