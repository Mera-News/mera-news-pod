import { sessionToken } from '@/components/session';
import { readNdjson } from './ndjson';

// One change stream for the whole tab, open only while something listens and the tab is visible.
const listeners = new Set<() => void>();
let stream: AbortController | null = null;
/** No line, not even a heartbeat (every 15 s), for this long: the stream is dead. */
const SILENT_MS = 40_000;

const fire = () => [...listeners].forEach((l) => l());

const awayListeners = new Set<(away: boolean) => void>();
const sayAway = (away: boolean) => [...awayListeners].forEach((l) => l(away));
/** Told true once the pod stayed away for three tries in a row, false when it answers. Returns the function that stops it. */
export function onAway(fn: (away: boolean) => void): () => void {
  awayListeners.add(fn);
  return () => void awayListeners.delete(fn);
}

async function follow(mine: AbortController) {
  for (let failures = 0; !mine.signal.aborted; ) {
    const one = new AbortController();
    const end = () => one.abort();
    mine.signal.addEventListener('abort', end);
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(end, SILENT_MS);
    };
    try {
      arm();
      const res = await fetch('/api/events/', { headers: { authorization: `Bearer ${sessionToken() ?? ''}` }, signal: one.signal });
      if (res.status === 401) {
        // Signed out: the listeners' own reads get the same answer, and the session helper shows it.
        fire();
        return;
      }
      if (!res.ok || !res.body) throw new Error(String(res.status));
      // The pod sends a line at once, so every connection starts with one change: nothing is missed between two.
      for await (const _ of readNdjson(res.body, arm)) {
        failures = 0;
        sayAway(false);
        if (!mine.signal.aborted) fire();
      }
    } catch {
      // Dropped, refused or silent: try again below.
    } finally {
      clearTimeout(watchdog);
      mine.signal.removeEventListener('abort', end);
    }
    if (mine.signal.aborted) return;
    if (failures === 2) sayAway(true);
    await new Promise((r) => setTimeout(r, Math.min(1000 * 2 ** failures++, 15_000)));
  }
}

function sync() {
  const wanted = listeners.size > 0 && document.visibilityState === 'visible';
  if (wanted && !stream) void follow((stream = new AbortController()));
  else if (!wanted && stream) {
    stream.abort();
    stream = null;
  }
}

/** Calls `fn` after every change in the pod, and once after each reconnect. Returns the function that stops it. */
export function onChange(fn: () => void): () => void {
  // Its own function each time, so one callback given twice is two listeners.
  const listener = () => fn();
  if (!listeners.size) document.addEventListener('visibilitychange', sync);
  listeners.add(listener);
  sync();
  return () => {
    if (!listeners.delete(listener)) return;
    if (!listeners.size) {
      document.removeEventListener('visibilitychange', sync);
      // Nobody asks any more, so what was last seen says nothing.
      sayAway(false);
    }
    sync();
  };
}

/**
 * Runs `run` every `ms` while the tab is seen, and once when it is seen again. A turn that comes before
 * the last run ended is skipped, so a slow answer never has questions piling up behind it. Returns the
 * function that stops it.
 */
export function everyVisible(ms: number, run: () => unknown): () => void {
  let busy = false;
  const done = () => void (busy = false);
  const tick = () => {
    if (document.hidden || busy) return;
    busy = true;
    void Promise.resolve(run()).then(done, done);
  };
  const timer = setInterval(tick, ms);
  document.addEventListener('visibilitychange', tick);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', tick);
  };
}
