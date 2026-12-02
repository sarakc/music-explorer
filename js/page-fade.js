// One movement (docs/specs/2026-11-28-navigation-design.md, Part 5): a page or a grid that
// arrives fades in over 150ms while the one leaving is cut, "Loading…" shows only after 200ms
// of waiting, and under reduced motion every change is a cut.
import { hasGraph } from './graph-tabs.js';
import { buildRoute } from './router.js';

export const FADE_MS = 150;
export const LOADING_MS = 200;

const onMap = (route) => Boolean((route?.graph && hasGraph(route.view)) || (route?.view === 'discover' && !route.tab));
/** The place without its filter, ☆ and mode: a filter change redraws the same table. */
const placeOf = (route) => buildRoute({ ...route, filter: undefined, fav: undefined, graph: undefined, focus: undefined });

/** Does the arriving place fade in? A page or a grid after another place; never the map (it has
 *  its own crossfade, view-stage.js), a redraw of the same place, or the first load. */
export function fadeWanted(previous, route) {
    if (!previous || !route || onMap(route)) return false;
    return placeOf(previous) !== placeOf(route);
}

const reduced = (win) => Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** Fade `el` in from `from`; a cut under reduced motion or where elements can't animate. */
export function fadeIn(el, { win = globalThis, from = 0, ms = FADE_MS } = {}) {
    if (!el?.animate || reduced(win)) return;
    el.animate([{ opacity: from }, { opacity: 1 }], { duration: ms, easing: 'ease-out' });
}

/** Put "Loading…" into `el` only if the wait outlasts 200ms. Returns the call that ends the wait. */
export function lateLoading(el, text, ms = LOADING_MS) {
    const timer = setTimeout(() => { el.innerHTML = `<div class="loading">${text}</div>`; }, ms);
    return () => clearTimeout(timer);
}
