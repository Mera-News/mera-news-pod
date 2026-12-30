// Saved articles, Activity, the Inbox and the dots on the tabs.
import type { PodServices } from 'mera-news-pod/plugin-api';

export function createLibrary(_services: PodServices) {
  const reads: Record<string, (q: URLSearchParams) => Promise<unknown>> = {};
  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {};
  return { reads, writes };
}
