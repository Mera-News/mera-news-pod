// The first read of the person's own sources: every list is empty until something has been fetched,
// so it is asked for again until the read is over.

/** The part of `/api/sources/` this reads. */
export interface ReadState {
  feeds: { status: string }[];
  status: { lastIngestAt: string | null; model: { state: string } };
}

/** True while some source has not been fetched or no fetch has finished, and the reading model can still load. */
export const firstReadPending = ({ feeds, status }: ReadState) =>
  status.model.state !== 'failed' && feeds.length > 0 && (!status.lastIngestAt || feeds.some((f) => f.status === 'not_fetched'));

const EVERY_MS = 3000;

/**
 * Asks for an empty list every few seconds until it has stories, and for any list once more when the
 * read is over, for the sources that came in later. A hidden page asks nothing. Returns the function that stops it.
 */
export function awaitFirstStories<S extends ReadState>(o: {
  sources: () => Promise<S>;
  /** Asks for the list again: the function that shows it, or null while it is still empty. */
  list: () => Promise<(() => void) | null>;
  /** `reading` while the read goes on; false, with the list still empty, once it is over. */
  onState: (reading: boolean, sources: S | null) => void;
  /** The list already has stories. */
  shown?: boolean;
  page: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;
  every?: number;
}): () => void {
  let live = true;
  let busy = false;
  let shown = !!o.shown;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    live = false;
    clearTimeout(timer);
    o.page.removeEventListener('visibilitychange', tick);
  };
  async function tick() {
    clearTimeout(timer);
    if (!live || busy || o.page.hidden) return;
    busy = true;
    try {
      // The sources first: a read that ends between the two calls is then still caught by the list.
      const sources = await o.sources();
      const reading = firstReadPending(sources);
      if (!live) return;
      if (reading) o.onState(true, sources);
      const show = shown && reading ? null : await o.list();
      if (!live) return;
      show?.();
      shown ||= !!show;
      if (!reading) {
        stop();
        return o.onState(false, sources);
      }
      failures = 0;
    } catch {
      // The store may be restarting: ask again. A server that never answers still gets the plain empty text.
      if (live && ++failures === 3) o.onState(false, null);
    }
    busy = false;
    if (live) timer = setTimeout(tick, o.every ?? EVERY_MS);
  }
  o.page.addEventListener('visibilitychange', tick);
  void tick();
  return stop;
}
