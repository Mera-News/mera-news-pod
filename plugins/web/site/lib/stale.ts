// An update can come while a tab is open, and the tab still runs the old site's code. So it loads itself
// again, at the first moment nothing the reader is doing would be lost with it.

/** A dialog that is open, and a step that keeps choices in the page only. */
const HOLDS = '[role="dialog"], [role="alertdialog"], [data-hold-reload]';
/** A change of these is saved at once, or is one click to make again. */
const NOT_TYPED = ['checkbox', 'radio', 'range', 'file'];

export function watchVersion(o: { page: Pick<Document, 'addEventListener' | 'removeEventListener' | 'querySelector'>; reload: () => void; saving: () => boolean }) {
  /** The version this tab's code is of: the first one it heard. So a page that was just loaded never loads again. */
  let mine: string | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  /** Only fields the reader typed in: one the page filled in itself loses nothing. */
  const typed = new Set<HTMLInputElement>();
  const onInput = (e: Event) => {
    const field = e.target as HTMLInputElement;
    if (!NOT_TYPED.includes(field.type)) typed.add(field);
  };
  o.page.addEventListener('input', onInput, true);
  const busy = () => o.saving() || !!o.page.querySelector(HOLDS) || [...typed].some((f) => f.isConnected && !!f.value.trim());
  const stop = () => {
    clearInterval(timer);
    timer = undefined;
  };
  const load = () => {
    if (busy()) return;
    stop();
    o.reload();
  };
  return {
    /** Every status that comes in: its version, null when this Mera News has none. */
    saw(version: string | null) {
      if (!version) return;
      mine ??= version;
      if (version === mine) return stop();
      if (timer !== undefined) return;
      timer = setInterval(load, 2000);
      load();
    },
    stop() {
      stop();
      o.page.removeEventListener('input', onInput, true);
    },
  };
}
