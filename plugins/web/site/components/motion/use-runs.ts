'use client';

import { useEffect, useSyncExternalStore, type RefObject } from 'react';

let observer: IntersectionObserver | undefined;

/** One observer and one `visibilitychange` listener for the site. */
function watcher() {
  if (observer) return observer;
  observer = new IntersectionObserver((entries) => entries.forEach((e) => e.target.setAttribute('data-run', e.isIntersecting ? 'on' : 'off')));
  const tab = () => {
    if (document.hidden) document.documentElement.dataset.run = 'off';
    else delete document.documentElement.dataset.run;
  };
  document.addEventListener('visibilitychange', tab);
  tab();
  return observer;
}

/** Stops a piece's loops while it is off screen or the tab is hidden. */
export function useRuns(ref: RefObject<Element | null>): void {
  // After every render: a piece may have swapped the element under the ref.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = watcher();
    w.observe(el);
    return () => w.unobserve(el);
  });
}

const calm = () => document.documentElement.dataset.motion === 'off';
function subscribe(changed: () => void) {
  const seen = new MutationObserver(changed);
  seen.observe(document.documentElement, { attributeFilter: ['data-motion'] });
  return () => seen.disconnect();
}

/** True under reduced motion or Lite mode. */
export function useCalm(): boolean {
  return useSyncExternalStore(subscribe, calm, () => false);
}

/** Settings > Display > "Lite mode". */
export function setLite(on: boolean): void {
  try {
    if (on) localStorage.setItem('mera-lite', '1');
    else localStorage.removeItem('mera-lite');
  } catch {
    // Storage can be blocked; the choice holds for this page.
  }
  const page = document.documentElement;
  if (on || matchMedia('(prefers-reduced-motion: reduce)').matches) page.dataset.motion = 'off';
  else delete page.dataset.motion;
}
