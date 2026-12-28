import type { LocalFeed } from '@/components/source-progress';
import { age } from '@/lib/news';

/** 'Read 5 minutes ago', 'New' or 'Failing: <reason>'. */
export function feedState(f: LocalFeed, now = Date.now()): string {
  if (f.status === 'failed' || f.status === 'refused') return `Failing: ${f.reason ?? 'no reason given'}`;
  if (f.status === 'not_fetched' || !f.lastSuccessAt) return 'New';
  const minutes = Math.max(1, Math.round((now - Date.parse(f.lastSuccessAt)) / 60_000));
  if (Number.isNaN(minutes)) return age(f.lastSuccessAt) || 'New';
  if (minutes < 60) return `Read ${minutes === 1 ? '1 minute' : `${minutes} minutes`} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `Read ${hours === 1 ? '1 hour' : `${hours} hours`} ago`;
  return `Read ${Math.round(hours / 24)} days ago`;
}
