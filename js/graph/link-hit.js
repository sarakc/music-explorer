// What a pointer on the map's lines is on: the nearest drawn curve, and whether a mark near it wins.
// Pure: screen px in; the view gives the curves as it drew them this frame.
import { LINK } from './link-config.js';
import { cubicAt } from './atlas-look.js';

const inside = (box, x, y) => x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;

/** The point at `s` (0 to 1) of a drawn curve [x0, y0, c1x, c1y, c2x, c2y, x1, y1]. */
export const curvePoint = (q, s) => ({ x: cubicAt(q[0], q[2], q[4], q[6], s), y: cubicAt(q[1], q[3], q[5], q[7], s) });

/** The nearest point of curve `q` to (x, y) that `seen(x, y)` lets through: { d, s, x, y }, or null. */
export function nearestOnCurve(q, x, y, { segments = LINK.segments, seen = () => true } = {}) {
    let best = null, a = curvePoint(q, 0);
    for (let n = 1; n <= segments; n++) {
        const b = curvePoint(q, n / segments), dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
        const t = len ? Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / len)) : 0;
        const px = a.x + dx * t, py = a.y + dy * t, d = Math.hypot(px - x, py - y);
        if ((!best || d < best.d) && seen(px, py)) best = { d, s: (n - 1 + t) / segments, x: px, y: py };
        a = b;
    }
    return best;
}

/**
 * The line at (x, y), or null: the nearest of `curves` ({ id, q, strength, … }, `id` the far end's) within reach of a mouse, or
 * of a finger (`touch`). Where two are as near, the stronger, then the first by id, so a crossing always answers the same.
 * Only what is seen counts: nothing under `covers` (boxes { x0, y0, x1, y1 }) or outside `bounds`, the map's own box.
 */
export function hitLink(curves, x, y, { touch = false, bounds = null, covers = [], reach = touch ? LINK.touchPx : LINK.hitPx } = {}) {
    const seen = (px, py) => (!bounds || inside(bounds, px, py)) && !covers.some((c) => inside(c, px, py));
    if (!seen(x, y)) return null;
    let best = null;
    for (const c of curves || []) {
        const q = c.q;
        // A curve stays inside the box of its four points.
        if (x < Math.min(q[0], q[2], q[4], q[6]) - reach || x > Math.max(q[0], q[2], q[4], q[6]) + reach
            || y < Math.min(q[1], q[3], q[5], q[7]) - reach || y > Math.max(q[1], q[3], q[5], q[7]) + reach) continue;
        const at = nearestOnCurve(q, x, y, { seen });
        if (!at || at.d > reach) continue;
        const closer = best ? best.d - at.d : Infinity;
        if (closer > LINK.tiePx || (closer >= -LINK.tiePx && ((c.strength || 0) - (best.curve.strength || 0) || (c.id < best.curve.id ? 1 : -1)) > 0)) best = { ...at, curve: c };
    }
    return best && { kind: 'link', id: best.curve.id, d: best.d, s: best.s, sx: best.x, sy: best.y, curve: best.curve };
}

/**
 * A mark and a line both within reach of (x, y): which one is meant. `end`: the mark is an end of the lines (the pick or one of its
 * connections), which always wins. Any other mark wins when the pointer is on it, else whichever is nearer.
 */
export function markOrLink(mark, link, x, y, { end = false } = {}) {
    if (!mark || !link) return mark || link || null;
    const off = Math.hypot(mark.sx - x, mark.sy - y) - (mark.r || 0);
    return end || off <= 0 || off < link.d ? mark : link;
}

/** The line the pointer rests on: `change(id)` once it has stayed `ms`, at once when moving from one line to the next, and null as it leaves. */
export function linkHover(change, { ms = LINK.hoverMs, later = setTimeout, drop = clearTimeout } = {}) {
    let lit = null, next = null, timer = null;
    const set = (id) => { if (id !== lit) { lit = id; change(id); } };
    return {
        point(id = null) {
            if (id === next) return;
            next = id;
            drop(timer); timer = null;
            if (!id || lit) set(id);
            else timer = later(() => { timer = null; set(next); }, ms);
        },
        get id() { return lit; },
    };
}
