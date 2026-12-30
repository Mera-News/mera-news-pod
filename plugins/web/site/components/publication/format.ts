// A publication's letter tile, host and score colour, as the app's publication page draws them.
// No logo or favicon is ever asked for: that would tell a third party what the reader reads.

export const monogramOf = (name: string) => Array.from(name.trim())[0]?.toLocaleUpperCase() ?? '?';

/** FNV-1a over the name, so a publication keeps one colour everywhere. */
export function monogramHueOf(name: string): number {
  let hash = 0x811c9dc5;
  for (const c of Array.from(name.trim().toLowerCase())) hash = Math.imul(hash ^ c.codePointAt(0)!, 0x01000193);
  return (hash >>> 0) % 360;
}

export function hostOf(url: string | null): string | null {
  const host = url ? /^(?:[a-z][a-z0-9+.-]*:)?\/\/([^/?#:]+)/i.exec(url.trim())?.[1] : undefined;
  return host?.toLowerCase().replace(/^www\./, '') ?? null;
}

/** Never red, never the crimson mark. */
export const scoreInk = (score: number) => `var(--${score >= 90 ? 'positive' : score >= 75 ? 'ink-2' : score >= 50 ? 'warning' : 'ink-3'})`;
