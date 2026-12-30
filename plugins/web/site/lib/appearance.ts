export type Appearance = 'system' | 'light' | 'dark';
export type TextSize = 'compact' | 'default' | 'large' | 'larger';

const THEME = 'mera-news-appearance';
const SIZE = 'mera-text-size';
/** The app's own steps, as a share of the root size. */
const PERCENT: Record<TextSize, number> = { compact: 90, default: 100, large: 115, larger: 130 };

/**
 * Runs in the page head before first paint, so a chosen theme never flashes; the page's CSP allows it by hash.
 * Sets data-theme (dark unless chosen), data-motion="off" for reduced motion or Lite mode, data-blur, and the text size,
 * and follows the computer and other tabs live.
 */
export const APPEARANCE_SCRIPT = `try{(function(){var d=document.documentElement,g=function(k){try{return localStorage.getItem(k)}catch(e){return null}},c=matchMedia('(prefers-color-scheme: light)'),r=matchMedia('(prefers-reduced-motion: reduce)'),f=function(){var a=g('${THEME}');d.dataset.theme=a==='light'||(a==='system'&&c.matches)?'light':'dark';var l=g('mera-lite');if(r.matches||l==='1'||l==='true')d.dataset.motion='off';else delete d.dataset.motion;if(g('mera-blur')==='1')d.dataset.blur='on';else delete d.dataset.blur;var s={compact:${PERCENT.compact},large:${PERCENT.large},larger:${PERCENT.larger}}[g('${SIZE}')];d.style.fontSize=s?s+'%':''};f();c.addEventListener('change',f);r.addEventListener('change',f);addEventListener('storage',f)})()}catch(e){}`;

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage can be blocked; the choice holds for this page.
  }
};

export function currentAppearance(): Appearance {
  const a = read(THEME);
  return a === 'light' || a === 'system' ? a : 'dark';
}

/** Applies a choice and saves it in this browser. */
export function setAppearance(a: Appearance) {
  write(THEME, a);
  document.documentElement.dataset.theme = a === 'light' || (a === 'system' && matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark';
}

export function currentTextSize(): TextSize {
  const s = read(SIZE);
  return s && s in PERCENT ? (s as TextSize) : 'default';
}

/** Settings > Display > "Text size": scales the root, so every rem follows. */
export function setTextSize(size: TextSize) {
  write(SIZE, size);
  document.documentElement.style.fontSize = size === 'default' ? '' : `${PERCENT[size]}%`;
}
