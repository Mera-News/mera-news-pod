import type { ReactNode } from 'react';

const HEX = 'M512 170 L745 304 L745 720 L512 854 L279 720 L279 304 Z';

/** The frame, the clip, the light and the card grid every glyph points at. Mounted once, in the layout. */
export function MarkDefs(): ReactNode {
  return (
    // Not display:none, which would take the clip path with it.
    <svg width="0" height="0" className="absolute" aria-hidden focusable="false">
      <defs>
        <path id="mm-hex" d={HEX} />
        <clipPath id="mm-in">
          <path d={HEX} />
        </clipPath>
        <path id="mm-cone" d="M512 760 L450 485 L574 485 Z" />
        <g id="mm-cards" fill="none" stroke="currentColor" strokeWidth="10">
          {[330, 465, 600].map((y) => [320, 490, 660].map((x) => <rect key={`${x}-${y}`} x={x} y={y} width="150" height="110" rx="14" />))}
        </g>
      </defs>
    </svg>
  );
}
