import type { Component } from 'solid-js';

/**
 * AppLogo — the HappyPaint "HP" mark: just the letters + a brush sweep, no
 * background (accent-coloured so it reads on any surface). Inline SVG so it
 * stays crisp at any size. The browser-tab favicon (public/favicon.svg) uses the
 * filled-square variant (white HP on the accent square) so it stays legible at
 * 16px; this background-less variant is for in-app UI surfaces.
 */

const AppLogo: Component<{ size?: number }> = (props) => {
  const size = () => props.size ?? 24;
  return (
    <svg
      class="app-logo"
      width={size()}
      height={size()}
      viewBox="0 0 32 32"
      role="img"
      aria-label="HappyPaint"
    >
      {/* No background — just bold HP with a brush sweep beneath it. */}
      <text
        x="16"
        y="19"
        text-anchor="middle"
        font-family="system-ui, -apple-system, sans-serif"
        font-size="16"
        font-weight="800"
        fill="#4c8dff"
      >
        HP
      </text>
      <path
        d="M6 26c5 1.6 14 1.6 20 0"
        fill="none"
        stroke="#4c8dff"
        stroke-width="2.6"
        stroke-linecap="round"
      />
    </svg>
  );
};

export default AppLogo;
