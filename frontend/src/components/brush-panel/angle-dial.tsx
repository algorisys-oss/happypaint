import type { Component } from 'solid-js';
import { dialAngleDeg } from '../../utils/angle-dial';

/**
 * A small knob for the brush tip angle (Photoshop's angle widget): the line is
 * the nib's long axis, the dot marks which end the angle points at. Press or
 * drag to set it, Shift snaps to 15°, double-click resets to 0°. Arrow keys
 * step 1° (Shift: 15°) for keyboard users.
 */
const AngleDial: Component<{ value: number; onChange: (deg: number) => void; label: string }> = (props) => {
  let el!: SVGSVGElement;

  const setFrom = (e: PointerEvent) => {
    const r = el.getBoundingClientRect();
    const deg = dialAngleDeg(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), e.shiftKey);
    if (deg !== null) props.onChange(deg);
  };
  const onDown = (e: PointerEvent) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    setFrom(e);
  };
  const onMove = (e: PointerEvent) => {
    if (el.hasPointerCapture(e.pointerId)) setFrom(e);
  };
  const onUp = (e: PointerEvent) => {
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
  };
  const onKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 15 : 1;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') props.onChange(props.value + step);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') props.onChange(props.value - step);
    else if (e.key === 'Home') props.onChange(0);
    else return;
    e.preventDefault();
  };

  return (
    <svg
      ref={el}
      class="angle-dial"
      viewBox="-10 -10 20 20"
      role="slider"
      tabindex="0"
      aria-label={props.label}
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={Math.round(props.value)}
      aria-valuetext={`${Math.round(props.value)}°`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onDblClick={() => props.onChange(0)}
      onKeyDown={onKey}
    >
      <circle class="angle-dial__ring" cx="0" cy="0" r="8.5" />
      {/* SVG rotate() is clockwise on screen; the angle is counter-clockwise. */}
      <g transform={`rotate(${-props.value})`}>
        <line class="angle-dial__axis" x1="-6.5" y1="0" x2="6.5" y2="0" />
        <circle class="angle-dial__tip" cx="6.5" cy="0" r="1.8" />
      </g>
    </svg>
  );
};

export default AngleDial;
