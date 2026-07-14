import type { Component } from 'solid-js';
import { createEffect, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import './onboarding-tour.css';

/**
 * OnboardingTour — a lightweight, dependency-free guided tour. A dimmed overlay
 * spotlights real UI landmarks (by CSS selector) one at a time, with a tooltip
 * card explaining each. Auto-starts once on the first editor visit (a single
 * localStorage "seen" flag), and is replayable anytime from the Help dialog.
 *
 * Borrowed from the sibling `yappy` app's onboarding overlay; restyled to
 * HappyPaint's theme variables and landmarks. No third-party tour library — just
 * Solid + an inline SVG mask for the spotlight hole.
 */

export interface TourStep {
  id: string;
  title: string;
  content: string;
  /** CSS selector to spotlight; omit → centered card over a full dim. */
  target?: string;
  position?: 'top' | 'bottom' | 'left' | 'right' | 'center';
}

const tourSteps: TourStep[] = [
  {
    id: 'welcome',
    title: 'Welcome to HappyPaint 🎨',
    content:
      'A painting studio for artists — natural-media brushes, layers, and first-class pen & touch. Here’s a 30-second tour of the room.',
    position: 'center',
  },
  {
    id: 'toolbar',
    title: 'Tools, brushes & colour',
    content:
      'Pick a tool and brush here, set size and opacity, and choose your colour. Press B for Brush, E for Eraser, G for Fill — [ and ] resize the brush.',
    target: '.toolbar',
    position: 'right',
  },
  {
    id: 'canvas',
    title: 'Your canvas',
    content:
      'Draw here with a pen, finger, or mouse. Pinch to zoom/rotate, two fingers to pan. Two-finger tap undoes, three-finger tap redoes.',
    target: '.editor__stage',
    position: 'center',
  },
  {
    id: 'layers',
    title: 'Layers',
    content:
      'Stack your work on layers — reorder, blend, add masks, and adjust opacity. Everything composites live as you paint.',
    target: '.layer-panel',
    position: 'left',
  },
  {
    id: 'version',
    title: 'What’s new & updates',
    content:
      'Tap the version here anytime to see what’s new and check for the latest build. You’ll get a little dot when there’s an update to read.',
    target: '.statusbar__version',
    position: 'top',
  },
  {
    id: 'finish',
    title: 'You’re all set 🚀',
    content:
      'Open the ? Help dialog for every shortcut and gesture — and to replay this tour. Now go make something beautiful.',
    position: 'center',
  },
];

const TOUR_KEY = 'happypaint-tour-seen';

const [active, setActive] = createSignal(false);
const [stepIndex, setStepIndex] = createSignal(0);
/** Reactive: is the tour running? */
export const isTourActive = active;

export function hasSeenTour(): boolean {
  try {
    return localStorage.getItem(TOUR_KEY) === '1';
  } catch {
    return false;
  }
}

export function startTour(): void {
  setStepIndex(0);
  setActive(true);
}

export function endTour(markSeen = true): void {
  setActive(false);
  if (markSeen) {
    try {
      localStorage.setItem(TOUR_KEY, '1');
    } catch {
      /* storage unavailable */
    }
  }
}

/** First-run trigger: start the tour once, after the editor has laid out. */
export function maybeAutoStartTour(): void {
  if (hasSeenTour()) return;
  // Let the landmark components mount + lay out before we measure them.
  setTimeout(() => {
    if (!hasSeenTour() && !active()) startTour();
  }, 900);
}

// Tooltip sizing used for viewport clamping (approximate; the card grows to fit).
const TOOLTIP_W = 340;
const TOOLTIP_H = 210;
const PAD = 16;

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const OnboardingTour: Component = () => {
  const [targetRect, setTargetRect] = createSignal<Rect | null>(null);
  const [tipPos, setTipPos] = createSignal<{ top: number; left: number }>({ top: 0, left: 0 });

  const step = () => tourSteps[stepIndex()];
  const isLast = () => stepIndex() >= tourSteps.length - 1;
  const isFirst = () => stepIndex() === 0;

  const clampToViewport = (top: number, left: number): { top: number; left: number } => {
    const maxLeft = window.innerWidth - TOOLTIP_W - PAD;
    const maxTop = window.innerHeight - TOOLTIP_H - PAD;
    return {
      top: Math.max(PAD, Math.min(top, maxTop)),
      left: Math.max(PAD, Math.min(left, maxLeft)),
    };
  };

  const updatePosition = (): void => {
    const s = step();
    const el = s.target ? (document.querySelector(s.target) as HTMLElement | null) : null;
    if (!el || s.position === 'center') {
      setTargetRect(null);
      setTipPos({
        top: window.innerHeight / 2 - TOOLTIP_H / 2,
        left: window.innerWidth / 2 - TOOLTIP_W / 2,
      });
      return;
    }
    const r = el.getBoundingClientRect();
    setTargetRect({ top: r.top, left: r.left, width: r.width, height: r.height });

    const cx = r.left + r.width / 2 - TOOLTIP_W / 2;
    const cy = r.top + r.height / 2 - TOOLTIP_H / 2;
    let top = cy;
    let left = cx;
    switch (s.position) {
      case 'top':
        top = r.top - TOOLTIP_H - PAD;
        left = cx;
        break;
      case 'bottom':
        top = r.bottom + PAD;
        left = cx;
        break;
      case 'left':
        left = r.left - TOOLTIP_W - PAD;
        top = cy;
        break;
      case 'right':
        left = r.right + PAD;
        top = cy;
        break;
      default:
        top = r.bottom + PAD;
        left = cx;
    }
    setTipPos(clampToViewport(top, left));
  };

  // Recompute when the step changes (double rAF lets landmarks settle) and on
  // viewport changes while the tour is open.
  createEffect(() => {
    if (!active()) return;
    stepIndex(); // track
    requestAnimationFrame(() => requestAnimationFrame(updatePosition));
  });

  const onResize = () => active() && updatePosition();

  const next = (): void => {
    if (isLast()) endTour();
    else setStepIndex((i) => i + 1);
  };
  const prev = (): void => {
    if (!isFirst()) setStepIndex((i) => i - 1);
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (!active()) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      endTour();
    } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      next();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      prev();
    }
  };

  onMount(() => {
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    // Capture phase so our Escape/arrows beat the canvas key handlers.
    window.addEventListener('keydown', onKeyDown, true);
  });
  onCleanup(() => {
    window.removeEventListener('resize', onResize);
    window.removeEventListener('scroll', onResize, true);
    window.removeEventListener('keydown', onKeyDown, true);
  });

  // Padding around the spotlight hole.
  const hole = () => {
    const r = targetRect();
    if (!r) return null;
    const pad = 6;
    return { x: r.left - pad, y: r.top - pad, w: r.width + pad * 2, h: r.height + pad * 2 };
  };

  return (
    <Show when={active()}>
      <div class="tour" role="dialog" aria-label="Guided tour" aria-modal="true">
        {/* Dimming with a spotlight hole punched via an SVG mask. */}
        <svg class="tour__dim" width="100%" height="100%">
          <defs>
            <mask id="tour-mask">
              <rect x="0" y="0" width="100%" height="100%" fill="white" />
              <Show when={hole()}>
                {(h) => (
                  <rect x={h().x} y={h().y} width={h().w} height={h().h} rx="10" fill="black" />
                )}
              </Show>
            </mask>
          </defs>
          <rect
            x="0"
            y="0"
            width="100%"
            height="100%"
            fill="rgba(0,0,0,0.6)"
            mask="url(#tour-mask)"
          />
        </svg>

        {/* A pulsing ring around the spotlighted element. */}
        <Show when={hole()}>
          {(h) => (
            <div
              class="tour__ring"
              style={{
                top: `${h().y}px`,
                left: `${h().x}px`,
                width: `${h().w}px`,
                height: `${h().h}px`,
              }}
            />
          )}
        </Show>

        {/* Tooltip card. */}
        <div class="tour__tip" style={{ top: `${tipPos().top}px`, left: `${tipPos().left}px` }}>
          <div class="tour__tip-top">
            <span class="tour__count">
              {stepIndex() + 1} / {tourSteps.length}
            </span>
            <button class="tour__skip" onClick={() => endTour()}>
              Skip
            </button>
          </div>
          <h3 class="tour__title">{step().title}</h3>
          <p class="tour__content">{step().content}</p>
          <div class="tour__dots">
            <For each={tourSteps}>
              {(_, i) => (
                <button
                  class="tour__dot"
                  classList={{ 'is-active': i() === stepIndex() }}
                  aria-label={`Go to step ${i() + 1}`}
                  onClick={() => setStepIndex(i())}
                />
              )}
            </For>
          </div>
          <div class="tour__actions">
            <button class="tour__btn" onClick={prev} disabled={isFirst()}>
              Back
            </button>
            <button class="tour__btn tour__btn--primary" onClick={next}>
              {isLast() ? 'Get started' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
};

export default OnboardingTour;
