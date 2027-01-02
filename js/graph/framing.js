// Where the map's camera goes, and how it travels (docs/guide/map-and-discover.md, Fit all and
// Focus): Focus fits the pick and what is round it as one group in the free part of the screen, as close as
// that goes, and Fit all keeps the pick in the middle of it; the way there is one pan and one zoom. Marks brought up round a pick step
// apart where they crowd. Pure: no DOM, screen px and map units in, a camera out.
import { ATLAS } from './atlas-config.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** The ease of every programmatic move: smoothstep. */
export const smooth = (t) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
/** Its slope (progress per unit of t). */
export const smoothSlope = (t) => { const u = clamp(t, 0, 1); return 6 * u * (1 - u); };

/** What is left of a `W` × `H` map once `inset` ({ top, right, bottom, left }, px) covers its edges, at least a fifth of each side. */
export function freeRect(W, H, { top = 0, right = 0, bottom = 0, left = 0 } = {}) {
    const x0 = Math.min(left, W * 0.4), y0 = Math.min(top, H * 0.4);
    const x1 = Math.max(x0 + W * 0.2, W - right), y1 = Math.max(y0 + H * 0.2, H - bottom);
    return { x0, x1, y0, y1, x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
}

/**
 * The camera with `at` ({ x, y }, map units) in the middle of `free` and every one of `points` on it: one
 * scale, the lesser of what the farthest point on each axis needs, `pad` ({ x, y }, px) left for
 * marks and names, or a point's own `rx` (half its name) where that is wider, between `min` and `max` (px per map unit).
 */
export function frameOn(at, points, { free, W, H, pad = { x: 0, y: 0 }, min = 0, max = Infinity }) {
    const half = (free.x1 - free.x0) / 2, hh = Math.max(20, (free.y1 - free.y0) / 2 - pad.y);
    let k = max;
    for (const p of points || []) k = Math.min(k, Math.max(20, half - Math.max(pad.x, p.rx || 0)) / Math.max(1e-9, Math.abs(p.x - at.x)), hh / Math.max(1e-9, Math.abs(p.y - at.y)));
    return centredOn(at, Math.max(min, k), { free, W, H });
}

/**
 * The camera that fits `at` and `points` as one group: their box in the middle of `free`, at the largest scale
 * between `min` and `max` that keeps each clear of the edges by `pad` ({ x, y }, px), or by its own reach (`rx`, `ry`) where
 * that is wider; one with a `reach` ({ x0, x1, y0, y1 }, px each way: a mark and its name) by that alone, a point on a `line` by `lineClear`. `at` is inside even where `min` leaves some of the rest out.
 */
export function frameGroup(at, points, { free, W, H, pad = { x: 0, y: 0 }, min = 0, max, lineClear = 6 }) {
    const w = free.x1 - free.x0, h = free.y1 - free.y0, all = [at, ...points];
    const keep = (p, own, room, side) => Math.min(side / 2 - 20, p.line ? lineClear : Math.max(room, own || 0));
    const ends = (p, v, a, b, own, room, side) => (p.reach ? [v, ...[a, b].map((r) => Math.min(side / 2 - 20, r + lineClear))] : ((r) => [v, r, r])(keep(p, own, room, side)));
    const xs = all.map((p) => ends(p, p.x, p.reach?.x0, p.reach?.x1, p.rx, pad.x, w)), ys = all.map((p) => ends(p, p.y, p.reach?.y0, p.reach?.y1, p.ry, pad.y, h));
    // Never narrower as the scale grows, so the largest that fits is found by halving.
    const span = (list, k) => { let lo = Infinity, hi = -Infinity; for (const [v, a, b] of list) { lo = Math.min(lo, v * k - a); hi = Math.max(hi, v * k + b); } return [lo, hi]; };
    const fits = (k) => { const [a, b] = span(xs, k), [c, d] = span(ys, k); return b - a <= w && d - c <= h; };
    let k = max;
    if (!fits(max)) { let lo = 0, hi = max; for (let n = 0; n < 40; n++) { k = (lo + hi) / 2; if (fits(k)) lo = k; else hi = k; } k = lo; }
    k = Math.max(min, k);
    const middle = (list, own, side) => { const [lo, hi] = span(list, k), room = Math.max(0, side / 2 - list[0][1]); return clamp((lo + hi) / 2, own * k - room, own * k + room) / k; };
    return centredOn({ x: middle(xs, at.x, w), y: middle(ys, at.y, h) }, k, { free, W, H });
}

/** The camera at scale `k` with `at` in the middle of `free`. */
export function centredOn(at, k, { free, W, H }) {
    return { cx: at.x - (free.x - W / 2) / k, cy: at.y - (free.y - H / 2) / k, k };
}

/** How long the way between two cameras takes (ms), and how far a long one pulls back on it (a share of its zoom). */
export function travel(from, to, W) {
    const far = Math.hypot(to.cx - from.cx, to.cy - from.cy) * Math.min(from.k, to.k);
    const [lo, hi] = ATLAS.travelMs;
    if (!Number.isFinite(far)) return { ms: lo, dip: 0 };
    return { ms: clamp(lo + far * 0.25, lo, hi), dip: W > 0 ? clamp((far / W - 0.45) * 0.32, 0, ATLAS.travelDip) : 0 };
}

/** The camera `t` (0 to 1) of the way: panned evenly, zoomed by its logarithm, pulled back by `dip` midway. */
export function onTheWay(from, to, t, dip = 0) {
    const u = smooth(t);
    if (t >= 1) return { cx: to.cx, cy: to.cy, k: to.k };
    return { cx: from.cx + (to.cx - from.cx) * u, cy: from.cy + (to.cy - from.cy) * u, k: from.k * (to.k / from.k) ** u * (1 - dip * Math.sin(Math.PI * u)) };
}

/**
 * Marks ({ x, y, r, room, fixed }: map units, but `r` and `room` in px at scale `k`) pushed apart in
 * place until no two are nearer than their radii, nor than their two rooms together, and no two
 * names (`name`: a mark's name's width in px, on a row `row` px tall) lie over each other. Each keeps inside `box` ({ x0, x1, y0, y1 }, map units),
 * `rx` px in from its sides where given (at most to its middle, and never moved in from where it started); a `fixed`
 * one never moves. The same marks always give the same spots.
 */
export function stepApart(marks, { k, box = null, passes = ATLAS.apartPasses, gap = 3, row = ATLAS.apartRow }) {
    const mid = box ? (box.x0 + box.x1) / 2 : 0;
    const side = box ? marks.map((m) => { const half = Math.max(Math.abs(m.x - mid), (box.x1 - box.x0) / 2 - (m.rx || 0) / k); return Math.min((box.x1 - box.x0) / 2, Math.max(0, half)); }) : null;
    marks.forEach((m, i) => { if (side) m.half = side[i]; });
    const put = (m, x, y) => { m.x = box ? clamp(x, mid - m.half, mid + m.half) : x; m.y = box ? clamp(y, box.y0, box.y1) : y; };
    // First with room for names, then by the marks alone: whatever else gives way, none touch.
    for (let pass = 0; pass < 5 * passes; pass++) {
        const bare = pass >= passes;
        let changed = false;
        for (let a = 1; a < marks.length; a++) for (let b = 0; b < a; b++) {
            const p = marks[a], q = marks[b];
            if (p.fixed && q.fixed) continue;
            const need = (bare ? p.r + q.r + gap : Math.max(p.r + q.r + gap, p.room + q.room)) / k;
            const dx = p.x - q.x, dy = p.y - q.y;
            const share = q.fixed ? 1 : p.fixed ? 0 : 0.5;
            if (!bare && p.name && q.name) {
                // Two names on one row part up and down, the shorter way to room.
                const low = row / k - Math.abs(dy), side = (p.name + q.name) / 2 / k - Math.abs(dx);
                if (low * k > 0.05 && side * k > 0.05) {
                    const up = low <= side, s = up ? (dy || (a % 2 ? 1 : -1)) : (dx || (a % 2 ? 1 : -1)), by = Math.sign(s) * (up ? low : side);
                    put(p, p.x + (up ? 0 : by * share), p.y + (up ? by * share : 0));
                    put(q, q.x - (up ? 0 : by * (1 - share)), q.y - (up ? by * (1 - share) : 0));
                    changed = true;
                    continue;
                }
            }
            if (Math.abs(dx) >= need || Math.abs(dy) >= need) continue;
            const d = Math.hypot(dx, dy), lack = need - d;
            if (lack * k < 0.05) continue;
            // Two on one spot part along an angle of their own.
            const ux = d > 1e-9 ? dx / d : Math.cos(a * 2.39996), uy = d > 1e-9 ? dy / d : Math.sin(a * 2.39996);
            if (share) put(p, p.x + ux * lack * share, p.y + uy * lack * share);
            if (share < 1) put(q, q.x - ux * lack * (1 - share), q.y - uy * lack * (1 - share));
            changed = true;
        }
        if (!changed) { if (bare) break; pass = passes - 1; }
    }
    return marks;
}
