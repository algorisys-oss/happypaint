/**
 * Route controls — the part of the Motion panel for the line a track follows
 * (animation A1, slice 5). One button until the route is on the canvas; then a
 * strip with everything else, so no step needs a keyboard (tablet rule).
 */

import { type Component, Show } from 'solid-js';
import Route from 'lucide-solid/icons/route';
import { animationState, setRouteMode } from '../../state/animation-store';
import {
  canDeletePoint, deleteRoutePoint, removeRoute, reverseRoute, routePoint, targetRoute, toggleRouteClosed, toggleRouteOrient, toggleRoutePointKind,
} from '../../state/animation-route';

const RouteControls: Component = () => {
  const mode = () => animationState.routeMode;
  const picked = () => {
    const i = routePoint();
    return i === null ? null : targetRoute()?.anchors[i];
  };
  return (
    <>
      <button
        class="anim-bar__ops-btn anim-motion__drag-btn"
        classList={{ 'is-active': !!mode() }}
        aria-pressed={!!mode()}
        data-testid="anim-motion-route"
        data-tip="Draw a line on the canvas for the track to follow"
        onClick={() => setRouteMode(mode() ? null : targetRoute() ? 'edit' : 'draw')}
      >
        <Route size={14} />{' '}
        {mode() === 'draw' ? 'Drawing the route — tap to stop' : mode() ? 'Editing the route — tap to finish' : targetRoute() ? 'Edit route' : 'Draw a route'}
      </button>
      <Show when={mode() === 'draw'}>
        <p class="anim-motion__readout">
          One stroke on the canvas, start to end. End near the start for a loop.
        </p>
      </Show>
      <Show when={mode() === 'edit' && targetRoute()}>
        {(route) => (
          <>
            <p class="anim-motion__readout">Drag a point, or the line to move it all. Tap the line to add a point.</p>
            <div class="anim-route__row">
              <button
                class="anim-bar__ops-btn"
                classList={{ 'is-active': !!route().orient }}
                aria-pressed={!!route().orient}
                data-testid="route-orient"
                data-tip="Turn to face the way it goes. A drawing that faces right needs nothing more; for another, set Rotation."
                onClick={toggleRouteOrient}
              >
                Face along it
              </button>
              <button
                class="anim-bar__ops-btn"
                classList={{ 'is-active': !!route().closed }}
                aria-pressed={!!route().closed}
                data-testid="route-loop"
                data-tip="Join the end to the start. Past 100 % the track goes round again."
                onClick={toggleRouteClosed}
              >
                Loop
              </button>
              <button class="anim-bar__ops-btn" data-testid="route-reverse" data-tip="Go the other way" onClick={reverseRoute}>
                Reverse
              </button>
              <button
                class="anim-bar__ops-btn"
                disabled={!picked()}
                data-testid="route-kind"
                data-tip="Make the picked point a corner, or smooth"
                onClick={toggleRoutePointKind}
              >
                {picked()?.kind === 'smooth' ? 'Corner' : 'Smooth'}
              </button>
              <button
                class="anim-bar__ops-btn"
                disabled={!canDeletePoint()}
                data-testid="route-delete-point"
                data-tip="Delete the picked point (Delete)"
                onClick={() => deleteRoutePoint()}
              >
                Delete point
              </button>
              <button class="anim-bar__ops-btn" data-testid="route-redraw" data-tip="Draw it again; the timing stays" onClick={() => setRouteMode('draw')}>
                Redraw
              </button>
              <button
                class="anim-bar__ops-btn anim-bar__ops-btn--danger"
                data-testid="route-remove"
                data-tip="Remove the route and its Along keys"
                onClick={removeRoute}
              >
                Remove
              </button>
            </div>
          </>
        )}
      </Show>
    </>
  );
};

export default RouteControls;
