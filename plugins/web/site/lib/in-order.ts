/**
 * Which answer may be shown. An older answer never replaces a newer one, a slow one still shows while
 * newer ones are on their way, and a question about what the page no longer shows is not asked: a write
 * that ends after the page moved on calls the reload it started with.
 */
export function inOrder() {
  let key: string | null = null;
  let asked = 0;
  let shown = 0;
  return {
    /** The page shows this now; what is still on its way belongs to the old one. */
    open(next: string) {
      key = next;
      shown = asked;
    },
    ask: (of: string): number | null => (of === key ? ++asked : null),
    take(n: number): boolean {
      if (n <= shown) return false;
      shown = n;
      return true;
    },
  };
}
