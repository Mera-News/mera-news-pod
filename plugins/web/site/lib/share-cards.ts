// The Activity share pictures: the app's share-stats cards, one drawing per figure, 1080 by 1920.
import type { ActivityFigures } from './api';
import { flag, languageName } from './format';
import { t } from './i18n';
import { calendar, type CardId } from '@/components/library/logic';

export type ShareTheme = 'dark' | 'light';

const PALETTE = {
  dark: {
    base: '#1F1F1F', primary: '#CCCCCC', secondary: '#9D9D9D', muted: '#909090',
    steps: ['rgba(204,204,204,0.55)', 'rgba(204,204,204,0.34)', 'rgba(204,204,204,0.18)'],
    heat: ['#262626', 'rgba(217,58,58,0.3)', 'rgba(217,58,58,0.52)', 'rgba(217,58,58,0.76)', '#D93A3A'],
  },
  light: {
    base: '#EEEEF2', primary: '#1E1E1E', secondary: '#424242', muted: '#5F5F66',
    steps: ['rgba(30,30,30,0.45)', 'rgba(30,30,30,0.28)', 'rgba(30,30,30,0.14)'],
    heat: ['#F7F7F9', 'rgba(217,58,58,0.3)', 'rgba(217,58,58,0.52)', 'rgba(217,58,58,0.76)', '#D93A3A'],
  },
};
const ACCENT = '#D93A3A';

export const cardLabel = (id: CardId): string => t(`library.stats.${id}`);
/** Past two days an age reads in days. */
export function freshAge(medianHours: number | null) {
  const hours = medianHours ?? 0;
  const days = hours > 48 ? Math.round(hours / 24) : null;
  return days === null
    ? { figure: t('shareStats.card.hoursShort', { n: hours }), line: t('library.stats.freshLine', { count: hours }) }
    : { figure: t('shareStats.card.daysCount', { count: days }), line: t('library.stats.freshLineDays', { count: days }) };
}
export const publicationsLine = (f: ActivityFigures) =>
  t(f.publications.length === 1 ? 'library.stats.pubInCountries' : 'library.stats.pubsInCountries', { count: f.countries.length });

/** The figures that take a whole row; the others stand two to a row. */
const CHARTED: readonly CardId[] = ['publications', 'languages', 'days'];

/** Rows into images, in page order. shortcut: first fit; the app also evens the images out. */
export function packRows(heights: number[], capacity: number, gap: number): number[][] {
  const images: number[][] = [];
  let used = 0;
  heights.forEach((h, i) => {
    if (images.length && used + gap + h <= capacity) {
      images.at(-1)!.push(i);
      used += gap + h;
    } else {
      images.push([i]);
      used = h;
    }
  });
  return images;
}

// Everything below draws on the app's 360-wide grid, scaled three times.
const W = 360;
const H = 640;
const SIDE = 26;
const TOP = 250 / 3;
const font = (size: number, weight = 400) => `${weight} ${size}px -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif`;

type Ctx = CanvasRenderingContext2D;

/** One line, cut with an ellipsis where it would not fit. Returns its height. */
function line(ctx: Ctx, text: string, x: number, y: number, w: number, size: number, color: string, weight = 400): number {
  ctx.font = font(size, weight);
  ctx.fillStyle = color;
  let shown = text;
  if (ctx.measureText(shown).width > w) {
    while (shown && ctx.measureText(`${shown}…`).width > w) shown = shown.slice(0, -1);
    shown += '…';
  }
  ctx.fillText(shown, x, y);
  return Math.ceil(size * 1.4);
}

function box(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

/** One figure's body at `y`; returns its height. `big`: alone on the image. */
function figure(ctx: Ctx, id: CardId, f: ActivityFigures, x: number, y: number, w: number, big: boolean, theme: ShareTheme): number {
  const p = PALETTE[theme];
  const size = big ? 56 : 32;
  const small = big ? 15 : 12;
  const k = big ? 1 : 0.75;
  let at = y;
  const big1 = (value: string, words: string) => {
    at += line(ctx, value, x, at, w, size, p.primary, 700);
    if (words) at += line(ctx, words, x, at, w, small, p.secondary);
    at += 4;
  };
  switch (id) {
    case 'publications': {
      big1(String(f.publications.length), publicationsLine(f));
      const shown = f.countries.length > 24 ? f.countries.slice(0, 23) : f.countries;
      const cell = 31 * k;
      const per = Math.max(1, Math.floor(w / cell));
      shown.forEach((c, i) => line(ctx, flag(c.alpha3) || '🌐', x + (i % per) * cell, at + Math.floor(i / per) * cell, cell, 19 * k, p.primary));
      at += Math.ceil(shown.length / per) * cell;
      if (f.countries.length > shown.length) at += line(ctx, t('shareStats.card.flagsMore', { n: f.countries.length - shown.length }), x, at, w, 10, p.muted);
      break;
    }
    case 'languages': {
      big1(String(f.languages.length), t('library.stats.languagesLine', { count: f.languages.length }));
      const lead = f.languages.slice(0, 4).map((l) => ({ share: l.share, label: `${languageName(l.code)} ${Math.round(l.share * 100)}%` }));
      const rest = 1 - lead.reduce((sum, l) => sum + l.share, 0);
      const parts = f.languages.length > 4 ? [...lead, { share: rest, label: t('shareStats.card.countriesRest') }] : lead;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, at, w, 9, 4.5);
      ctx.clip();
      let left = x;
      parts.forEach((part, i) => {
        ctx.fillStyle = i === 0 ? ACCENT : p.steps[Math.min(i - 1, 2)]!;
        ctx.fillRect(left, at, w * part.share, 9);
        left += w * part.share;
      });
      ctx.restore();
      at += 16;
      let across = x;
      parts.forEach((part, i) => {
        ctx.font = font(9.5);
        const wide = ctx.measureText(part.label).width + 16;
        if (across > x && across + wide > x + w) ((across = x), (at += 14));
        box(ctx, across, at + 4, 6, 6, 3, i === 0 ? ACCENT : p.steps[Math.min(i - 1, 2)]!);
        line(ctx, part.label, across + 9, at, w, 9.5, p.secondary);
        across += wide;
      });
      at += 14;
      break;
    }
    case 'days': {
      big1(String(f.daysRead), t('library.stats.daysLine', { days: 30 }));
      const cell = (big ? 24 : 16) + 3;
      t('shareStats.card.rhythmWeekdays').split(',').forEach((d, i) => line(ctx, d.trim(), x + i * cell + 4, at, cell, 9.5, p.muted));
      at += 16;
      const { lead, cells } = calendar(f.days);
      cells.forEach((c, i) => box(ctx, x + ((lead + i) % 7) * cell, at + Math.floor((lead + i) / 7) * cell, cell - 3, cell - 3, 4, p.heat[c.level]!));
      at += Math.ceil((lead + cells.length) / 7) * cell + 4;
      line(ctx, t('shareStats.card.heatLegendLess'), x, at, w, 9.5, p.muted);
      let across = x + ctx.measureText(t('shareStats.card.heatLegendLess')).width + 5;
      for (const tone of p.heat) (box(ctx, across, at + 2, 9, 9, 2, tone), (across += 13));
      at += line(ctx, t('shareStats.card.heatLegendMore'), across + 2, at, w, 9.5, p.muted);
      break;
    }
    case 'opened':
      big1(String(f.opened), t('library.stats.openedLine', { count: f.opened }));
      break;
    case 'fresh': {
      const age = freshAge(f.fresh.medianHours);
      big1(age.figure, age.line);
      break;
    }
    case 'now':
      if (f.now.saved) big1(String(f.now.saved), t('library.stats.savedLine', { count: f.now.saved }));
      if (f.now.following) big1(String(f.now.following), t('library.stats.followedLine', { count: f.now.following }));
      break;
    case 'top': {
      const [first, second, third] = f.publications;
      if (!first) break;
      at += line(ctx, first.name, x, at, w, big ? 40 : 22, p.primary, 700);
      const then = third
        ? t('library.stats.topLine', { second: second!.name, third: third.name })
        : second
          ? t('library.stats.topLineOne', { second: second.name })
          : '';
      if (then) at += line(ctx, then, x, at, w, small, p.secondary);
      break;
    }
  }
  return at - y;
}

/** The mark: the frame, its highlighted card and the point. */
function mark(ctx: Ctx, x: number, y: number, size: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 732, size / 732);
  ctx.translate(-146, -146);
  ctx.strokeStyle = color;
  ctx.lineJoin = 'round';
  ctx.lineWidth = 34;
  ctx.stroke(new Path2D('M512 170 L745 304 L745 720 L512 854 L279 720 L279 304 Z'));
  ctx.lineWidth = 24;
  ctx.beginPath();
  ctx.roundRect(490, 465, 150, 110, 14);
  ctx.stroke();
  ctx.fillStyle = ACCENT;
  ctx.beginPath();
  ctx.arc(512, 748, 30, 0, 2 * Math.PI);
  ctx.fill();
  ctx.restore();
}

/** The picked figures as PNG data addresses, as few pictures as they fit on. */
export function drawImages(f: ActivityFigures, ids: CardId[], theme: ShareTheme): string[] {
  const canvas = document.createElement('canvas');
  canvas.width = W * 3;
  canvas.height = H * 3;
  const ctx = canvas.getContext('2d')!;
  const p = PALETTE[theme];
  ctx.setTransform(3, 0, 0, 3, 0, 0);
  ctx.textBaseline = 'top';
  const full = W - 2 * SIDE;
  // A row: one charted figure, or up to two short ones.
  const rows: CardId[][] = [];
  for (const id of ids) {
    const last = rows.at(-1);
    if (last?.length === 1 && !CHARTED.includes(id) && !CHARTED.includes(last[0]!)) last.push(id);
    else rows.push([id]);
  }
  const packed = ids.length > 1;
  const draw = (row: CardId[], y: number) =>
    Math.max(
      ...row.map((id, i) => {
        const w = CHARTED.includes(id) || !packed ? full : (full - 12) / 2;
        const x = SIDE + i * (w + 12);
        const label = packed ? line(ctx, cardLabel(id), x, y, w, 13, p.secondary) + 4 : 0;
        return label + figure(ctx, id, f, x, y + label, w, !packed, theme);
      }),
    );
  const bodyTop = TOP + 100;
  // Drawn once to be measured; every picture is painted over before it is drawn again.
  const heights = rows.map((row) => draw(row, bodyTop));
  return packRows(heights, H - TOP - 24 - bodyTop, 14).map((image) => {
    ctx.fillStyle = p.base;
    ctx.fillRect(0, 0, W, H);
    mark(ctx, SIDE, TOP + 10, 24, p.primary);
    line(ctx, 'mera.news', SIDE + 32, TOP + 11, full, 18, p.primary, 600);
    const title = packed ? t('library.stats.title') : ids[0] === 'now' ? t('library.stats.now') : t('shareStats.card.windowLine', { label: cardLabel(ids[0]!) });
    line(ctx, title, SIDE, TOP + 56, full, 13, p.secondary);
    let y = bodyTop;
    for (const i of image) y += draw(rows[i]!, y) + 14;
    line(ctx, t('shareStats.card.privacyMine'), SIDE, H - TOP - 14, full, 9.5, p.muted);
    return canvas.toDataURL('image/png');
  });
}

/** Hands a file to the reader's downloads. */
export function download(name: string, href: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
}
