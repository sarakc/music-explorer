// Density changes only the space marks keep on screen. Step six starts with half the
// gap of step five, so groups can show through. Step seven always draws every mark.
// Map settings keeps the choice for the tab. Tune sets the starting step.
export const DENSITY = 6;
export const DENSITIES = 7;
/** The step at which marks stand a finger apart: the lines of the whole map join only marks that stand at it, and below it even a small map is thinned. */
export const STANDING = 5;
const KEY = 'umm.density';
/** The share of the fifth step's marks each lower step draws, and how close the sixth lets marks stand; the seventh keeps no space. */
const SHARES = [0.12, 0.25, 0.45, 0.7, 1], CLOSE = [0.5, 0];

export const validDensity = (n) => Number.isInteger(n) && n >= 1 && n <= DENSITIES;
/** The space between marks at a step, × the fifth's: marks thin with its square. */
export const spacingOf = (step) => (step > 5 ? CLOSE[step - 6] : 1 / Math.sqrt(SHARES[step - 1] ?? 1));

/** The space marks keep, px: `px` × the step far out, where it eases to nothing close in (`fade` 1 to 0), but for the lower steps, which stay sparse there too. */
export const densityPx = (px, step, fade) => { const s = spacingOf(step); return px * (s <= 1 ? s * fade : fade + s - 1); };

let start = DENSITY;
export const setStartingDensity = (n) => { start = validDensity(n) ? n : DENSITY; return start; };
export function readDensity(storage = globalThis.sessionStorage) {
    try { const n = Number(storage?.getItem(KEY)); return validDensity(n) ? n : start; } catch (_) { return start; }
}
export function writeDensity(n, storage = globalThis.sessionStorage) {
    const step = validDensity(n) ? n : start;
    try { storage?.setItem(KEY, String(step)); } catch (_) { /* kept for this map */ }
    return step;
}
/** Tune kept another default: the tab's own choice gives way to it. */
export function forgetDensity(storage = globalThis.sessionStorage) { try { storage?.removeItem(KEY); } catch (_) { /* none was kept */ } }
