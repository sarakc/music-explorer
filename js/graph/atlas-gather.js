// A tighter map (docs/guide/map-and-discover.md): the saved layout leaves wide empty bands between its
// groups, which a phone's screen spends on nothing. Each axis is eased part of the way toward an even
// spread, so empty stretches close up and crowded ones open, while left stays left of right and above
// stays above below: neighbours stay neighbours. Pure: no DOM.
import { ATLAS } from './atlas-config.js';

const BINS = 96;
// The short side of a phone's map as a share of its long side, once the bars are taken off.
const WIDE_SHARE = 0.68;
const extentOfAxis = (v) => v.reduce((m, x) => Math.max(m, x), -Infinity) - v.reduce((m, x) => Math.min(m, x), Infinity);

/** One axis's new positions: `amount` of the way (0 to 1) from where each value is to an even spread over the same range. */
export function gatherAxis(values, amount) {
    let min = Infinity, max = -Infinity;
    for (const v of values) { if (v < min) min = v; if (v > max) max = v; }
    const span = max - min;
    if (!(span > 0) || !(amount > 0) || values.length < BINS) return Float64Array.from(values);
    // How many sit in each band, smoothed over its neighbours, so the ease has no steps in it.
    let share = new Float64Array(BINS);
    for (const v of values) share[Math.min(BINS - 1, Math.floor(((v - min) / span) * BINS))]++;
    for (let pass = 0; pass < 3; pass++) share = share.map((s, i) => ((share[i - 1] ?? s) + 2 * s + (share[i + 1] ?? s)) / 4);
    const upTo = new Float64Array(BINS + 1);
    for (let i = 0; i < BINS; i++) upTo[i + 1] = upTo[i] + share[i];
    const all = upTo[BINS];
    return Float64Array.from(values, (v) => {
        const at = ((v - min) / span) * BINS, i = Math.min(BINS - 1, Math.floor(at));
        const even = (upTo[i] + share[i] * (at - i)) / all;
        return min + span * ((at / BINS) * (1 - amount) + even * amount);
    });
}

/** The nodes' spots gathered in place, `amount` of the way on each axis. */
export function gather(nodes, amount = ATLAS.gather, widenMax = ATLAS.gatherWiden) {
    if (!(amount > 0) || nodes.length < BINS) return nodes;
    const x = gatherAxis(nodes.map((n) => n.x), amount), y = gatherAxis(nodes.map((n) => n.y), amount);
    // A long narrow map (upright, tall and thin) widens toward the screen's own shape, into its empty sides.
    const wide = extentOfAxis(x), tall = extentOfAxis(y), k = wide > 0 && tall > 0 ? Math.max(1, Math.min(widenMax, (WIDE_SHARE * wide) / tall)) : 1;
    nodes.forEach((n, i) => { n.x = x[i]; n.y = y[i] * k; });
    return nodes;
}
