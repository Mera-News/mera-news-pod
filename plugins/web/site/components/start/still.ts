// The last frame of the app's welcome film, from mera-app's welcome-film.ts: the same numbers with the clock at its end,
// on the drawing's own 402 wide page.

const CX = 201;
/** The icon's centre, and its width on the page. */
const CY = 282;
const K = 204 / 1024;
export const TILE_HALF = 512 * K;
const PITCH = 23;
const FIELD_R = 212;
/** The title's box under the drawing, which the field makes room for. */
const TITLE = { y: 459, half: 24, halfWidth: 170 };

export const VIEW_BOX = '0 68 402 376';
export const ICON_TRANSFORM = `translate(${CX} ${CY}) scale(${K}) translate(-512 -512)`;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, x: number) => {
  const v = clamp((x - a) / (b - a));
  return v * v * (3 - 2 * v);
};
const bell = (x: number) => Math.exp(-x * x);

/** One shape of the field, centred on 0 0 and about 1 across: you, a card, a beam, a space of your own. */
const SHAPES = [
  'M0.34 0C0.34 0.1878 0.1878 0.34 0 0.34C-0.1878 0.34 -0.34 0.1878 -0.34 0C-0.34 -0.1878 -0.1878 -0.34 0 -0.34C0.1878 -0.34 0.34 -0.1878 0.34 0Z',
  'M-0.37 -0.367L0.37 -0.367C0.4418 -0.367 0.5 -0.3088 0.5 -0.237L0.5 0.237C0.5 0.3088 0.4418 0.367 0.37 0.367L-0.37 0.367C-0.4418 0.367 -0.5 0.3088 -0.5 0.237L-0.5 -0.237C-0.5 -0.3088 -0.4418 -0.367 -0.37 -0.367Z' +
    'M-0.31 -0.207L-0.34 -0.177L-0.34 0.177L-0.31 0.207L0.31 0.207L0.34 0.177L0.34 -0.177L0.31 -0.207Z',
  'M0 0.5L-0.32 -0.46Q-0.34 -0.5 -0.29 -0.5L0.29 -0.5Q0.34 -0.5 0.32 -0.46Z',
  'M0 -0.56L0.382 -0.341L0.382 0.341L0 0.56L-0.382 0.341L-0.382 -0.341ZM0 -0.375L-0.222 -0.248L-0.222 0.248L0 0.375L0.222 0.248L0.222 -0.248Z',
];

export const shapePath = ({ kind, x, y, size }: { kind: number; x: number; y: number; size: number }) =>
  SHAPES[kind]!.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, a, b) => `${(x + +a * size).toFixed(2)} ${(y + +b * size).toFixed(2)}`);

/** The shapes on their hexagonal grid: the icon's beam goes on into them, and they end by getting smaller. */
export function stillField(): { kind: number; x: number; y: number; size: number; alpha: number }[] {
  const out = [];
  const reach = Math.ceil(FIELD_R / PITCH / 0.866);
  const apex = CY + (760 - 512) * K;
  const phase = (2 * Math.PI * 5000) / 8000;
  const corner = TILE_HALF * 0.5;
  for (let j = -reach; j <= reach; j++)
    for (let i = -reach; i <= reach; i++) {
      const gx = i + (j & 1 ? 0.5 : 0);
      const gy = j * 0.8660254;
      const dist = (Math.hypot(gx, gy) * PITCH) / FIELD_R;
      if (!(i || j) || dist >= 1) continue;
      const x = CX + gx * PITCH;
      const y = CY + gy * PITCH;
      const qx = Math.abs(x - CX) - TILE_HALF + corner;
      const qy = Math.abs(y - CY) - TILE_HALF + corner;
      const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - corner;
      let w = smooth(4, 15, outside) * (1 - smooth(0.7, 1.02, dist));
      w *= 1 - (1 - smooth(TITLE.half + 2, TITLE.half + 24, Math.abs(y - TITLE.y))) * (1 - smooth(TITLE.halfWidth + 4, TITLE.halfWidth + 26, Math.abs(x - CX)));
      if (w < 0.02) continue;
      const hx = Math.abs(x - CX) / K;
      const h = Math.max(hx / 233, (Math.abs(y - CY) / K + (hx * 134) / 233) / 342);
      const beam = bell(Math.atan2(x - CX, apex - y) / 0.25) * (1 - 0.35 * dist);
      const breath = 0.5 + 0.5 * Math.sin(h * 1.25 - phase) * Math.cos(gx * 0.33 + gy * 0.21 + phase);
      out.push({
        kind: (((i - (j >> 1) + j * 3) % 4) + 4) % 4,
        x,
        y,
        size: Math.min(0.76, 0.33 + 0.2 * breath + 0.2 * beam) * PITCH * Math.sqrt(w),
        alpha: Math.min(0.8, 0.07 + 0.1 * breath + 0.34 * beam) * w,
      });
    }
  return out;
}

/** The app icon's ground: iOS's continuous corner, per corner a line and three curves. */
export function tilePath(): string {
  const r = 2 * TILE_HALF * 0.2237;
  const C = [1.528665, 0, 1.08849296, 0, 0.86840694, 0, 0.63149379, 0.07491139, 0.37282383, 0.16905956, 0.16905956, 0.37282383, 0.07491139, 0.63149379, 0, 0.86840694, 0, 1.08849296, 0, 1.528665];
  let d = '';
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < C.length; j += 2) {
      let x = TILE_HALF - C[j]! * r;
      let y = -TILE_HALF + C[j + 1]! * r;
      for (let n = 0; n < i; n++) [x, y] = [-y, x];
      d += `${d === '' ? 'M' : j === 0 ? 'L' : j % 6 === 2 ? 'C' : ' '}${(CX + x).toFixed(3)} ${(CY + y).toFixed(3)}`;
    }
  return `${d}Z`;
}
