/**
 * Icons lucide has no match for (vector toolbox, v0.259.1), drawn in the same
 * style: a 24-unit box, 2-unit round strokes in currentColor.
 */

interface IconProps {
  size?: number;
}

function Svg(props: IconProps & { children: unknown }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={props.size ?? 24}
      height={props.size ?? 24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {props.children as never}
    </svg>
  );
}

/** Arc: a quarter curve between two end points. */
export function ArcIcon(props: IconProps) {
  return (
    <Svg size={props.size}>
      <path d="M4 20 C4 11 11 4 20 4" />
      <circle cx="4" cy="20" r="1.5" />
      <circle cx="20" cy="4" r="1.5" />
    </Svg>
  );
}

/** Spiral: a curve winding inwards. */
export function SpiralIcon(props: IconProps) {
  return (
    <Svg size={props.size}>
      <path d="M21 12a9 9 0 1 1-4.2-7.6A7.2 7.2 0 0 1 19 12a5.8 5.8 0 0 1-11.5 1A4.6 4.6 0 0 1 12 7.5a3.6 3.6 0 0 1 3.4 4.5A2.6 2.6 0 0 1 12 14" />
    </Svg>
  );
}

/** Type on a path: a T over a curve. */
export function TextPathIcon(props: IconProps) {
  return (
    <Svg size={props.size}>
      <path d="M3 19c4-6 14-6 18 0" />
      <path d="M8 4h8M12 4v9" />
    </Svg>
  );
}

/** Blend (v0.262.0): a square turning into a circle through steps. */
export function BlendIcon(props: IconProps) {
  return (
    <Svg size={props.size}>
      <rect x="2" y="8" width="7" height="7" />
      <rect x="8.5" y="8.5" width="6" height="6" rx="1.8" stroke-width="1.2" opacity="0.7" />
      <circle cx="18.5" cy="11.5" r="3.5" />
    </Svg>
  );
}

/** Puppet Warp (v0.263.0): a bent arm with three pins on it. */
export function PuppetIcon(props: IconProps) {
  return (
    <Svg size={props.size}>
      <path d="M3 19 Q8 18 11 13 Q14 8 20 6" stroke-width="3.2" />
      <circle cx="4.5" cy="18.6" r="1.8" fill="currentColor" />
      <circle cx="11" cy="13" r="1.8" fill="currentColor" />
      <circle cx="19.5" cy="6.2" r="1.8" fill="currentColor" />
    </Svg>
  );
}

/** Repeat (v0.264.0): copies of a square round a centre. */
export function RepeatIcon(props: IconProps) {
  return (
    <Svg size={props.size}>
      <rect x="9.5" y="2" width="5" height="5" rx="1" />
      <rect x="17" y="9.5" width="5" height="5" rx="1" />
      <rect x="9.5" y="17" width="5" height="5" rx="1" />
      <rect x="2" y="9.5" width="5" height="5" rx="1" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" />
    </Svg>
  );
}

/** Art, scatter and pattern brushes (v0.265.0): leaves along a curve. */
export function ArtBrushIcon(props: IconProps) {
  return (
    <Svg size={props.size}>
      <path d="M3 18c4-9 13-12 18-12" />
      <path d="M6 13.5c1.6-2.4 4.4-2.4 4.4-2.4s-.6 2.8-3 3.6" fill="currentColor" />
      <path d="M12 9.4c1.6-2.2 4.6-2 4.6-2s-.8 2.8-3.2 3.4" fill="currentColor" />
    </Svg>
  );
}

/** Pattern fill (v0.266.0): a rounded square holding a grid of dots. */
export function PatternIcon(props: IconProps) {
  return (
    <Svg size={props.size}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
      <circle cx="8.5" cy="8.5" r="1.3" fill="currentColor" />
      <circle cx="15.5" cy="8.5" r="1.3" fill="currentColor" />
      <circle cx="8.5" cy="15.5" r="1.3" fill="currentColor" />
      <circle cx="15.5" cy="15.5" r="1.3" fill="currentColor" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" />
    </Svg>
  );
}

/** Distort (v0.261.0): a grid bent out of square, with corner points. */
export function DistortIcon(props: IconProps) {
  return (
    <Svg size={props.size}>
      <path d="M4 5 Q12 1 20 5 Q23 12 19 20 Q12 17 5 20 Q1 12 4 5Z" />
      <path d="M12 3.2 Q14 11 12 18.3" stroke-width="1.5" />
      <path d="M2.6 12.5 Q12 10 21.2 12.5" stroke-width="1.5" />
    </Svg>
  );
}

/** Perspective Grid (v0.270.0): two walls and a floor meeting at a corner. */
export function PerspectiveGridIcon(props: IconProps) {
  return (
    <Svg size={props.size}>
      <path d="M12 6 L12 20 L2 15 L2 8 Z" />
      <path d="M12 6 L22 8 L22 15 L12 20" />
      <path d="M2 11.5 L12 13 L22 11.5" stroke-width="1.5" />
    </Svg>
  );
}

/** 3D (v0.271.0): an extruded block, front face and depth. */
export function SolidIcon(props: IconProps) {
  return (
    <Svg size={props.size}>
      <path d="M4 8 L14 8 L14 20 L4 20 Z" />
      <path d="M4 8 L9 3 L20 3 L14 8" />
      <path d="M20 3 L20 15 L14 20" />
    </Svg>
  );
}
