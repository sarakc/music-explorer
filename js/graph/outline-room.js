// Room for Discover's outlines and their names. Pure: where a name may sit round its mark, and which outlines have room
// for both at this moment, in their order. An outline is drawn with its name or it waits for zoom.
import { ATLAS } from './atlas-config.js';

// Where a name may sit round its node, nearest first: under it, right, left, above; the
// always-named also try the four corners. Each gives the ink box's top-left for width w and
// reach R (how far the node's shape, or its ring, reaches), `gap` px clear of it.
export const SPOTS = [
    (x, y, R, w, h, g) => [x - w / 2, y + R + g],
    (x, y, R, w, h, g) => [x + R + g + 1, y - h / 2],
    (x, y, R, w, h, g) => [x - R - g - 1 - w, y - h / 2],
    (x, y, R, w, h, g) => [x - w / 2, y - R - g - h],
];

/** The box a name takes at spot `s` (an index of SPOTS), its pad with it. */
export function nameBox(s, { x, y, r, w, h }, { gap = ATLAS.nameGap, pad = ATLAS.namePad } = {}) {
    const [x0, y0] = SPOTS[s](x, y, r, w, h, gap);
    return { x0: x0 - pad, x1: x0 + w + pad, y0: y0 - pad, y1: y0 + h + pad };
}

export const boxesMeet = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
/** Does a circle ({ x, y, r }) reach into a box? */
export const circleMeets = (c, b) => Math.hypot(Math.max(b.x0 - c.x, c.x - b.x1, 0), Math.max(b.y0 - c.y, c.y - b.y1, 0)) < c.r;

/** The spots to try, those away from where its line goes (`to`, on screen) first; under it first with no line. */
export function spotOrder(at, to = null) {
    if (!to) return [0, 1, 2, 3];
    const dx = to.x - at.x, dy = to.y - at.y, d = Math.hypot(dx, dy) || 1;
    const toward = [dy / d, dx / d, -dx / d, -dy / d];
    return [0, 1, 2, 3].sort((a, b) => Math.round(2 * toward[a]) - Math.round(2 * toward[b]) || a - b);
}

/**
 * The outlines with room, in order: each keeps its mark and its name clear of `marks` (circles) and `boxes` already there
 * and of every one before it, its name inside the window and off the controls (`chrome`); one without waits.
 * `spare`: boxes a name keeps off where another side is as free (the favorites' names), never at the cost of its place.
 * `items`: { id, x, y, r, w, h, spots }; `held`: ids that go first (what is picked or pointed at).
 * → Map of id → the box of its name.
 */
export function withRoom(items, { W, H, chrome = [], marks = [], boxes = [], spare = [], held = new Set() }) {
    const out = new Map(), circles = [...marks], names = [...boxes];
    for (const it of held.size ? [...items.filter((i) => held.has(i.id)), ...items.filter((i) => !held.has(i.id))] : items) {
        if (names.some((b) => circleMeets(it, b)) || circles.some((c) => Math.hypot(c.x - it.x, c.y - it.y) < c.r + it.r + 1)) continue;
        let box = null;
        for (const s of it.spots) {
            const b = nameBox(s, it);
            if (b.x0 < 0 || b.y0 < 0 || b.x1 > W || b.y1 > H) continue;
            if (names.some((o) => boxesMeet(b, o)) || circles.some((c) => circleMeets(c, b)) || chrome.some((o) => boxesMeet(b, o))) continue;
            if (!spare.some((o) => boxesMeet(b, o))) { box = b; break; }
            box ||= b;
        }
        if (box) { out.set(it.id, box); names.push(box); circles.push(it); }
    }
    return out;
}

const GOLDEN = 2.39996, STEP = 9, TRIES = 900, REACH = 300;

const CELL = 48;
/** Circles by where they are, so a spot is checked against those near it alone. */
class Near {
    constructor(list) {
        this.cells = new Map(); this.most = 0;
        for (const q of list) { const key = `${Math.floor(q.x / CELL)},${Math.floor(q.y / CELL)}`; (this.cells.get(key) || this.cells.set(key, []).get(key)).push(q); this.most = Math.max(this.most, q.r); }
    }

    /** Does any within reach of the box pass `hit`? */
    some(b, hit) {
        const m = this.most;
        for (let cx = Math.floor((b.x0 - m) / CELL); cx <= Math.floor((b.x1 + m) / CELL); cx++) for (let cy = Math.floor((b.y0 - m) / CELL); cy <= Math.floor((b.y1 + m) / CELL); cy++) if (this.cells.get(`${cx},${cy}`)?.some(hit)) return true;
        return false;
    }
}

/**
 * Where outlines settle so each has room for its mark and its name: in order, each at the free spot nearest its own.
 * Everything here is in map units but sizes, which are px; `k` is the scale (px per map unit) an outline is first seen at.
 * `items`: { x, y, k, r, w, h, to }; `walls`: the marks already there, { x, y, r }, which never move; of them those with
 * `hard` keep a name off too, and one with a `name` ({ w, h }) keeps the box under it. A name keeps off the rest of
 * `walls` where that is not far to go; with nowhere clear of them all, only those with `hard` hold. `box` ({ x0, x1, y0, y1 }): all of it stays inside. → { x, y, spot } for each, in order: `spot` the side its name is on (SPOTS).
 */
export function settleNamed(items, walls, box = null) {
    const done = [], gap = ATLAS.outlineGap;
    for (const it of items) {
        const { k, r, w, h } = it, into = (v, lo, hi) => (hi > lo ? Math.min(hi, Math.max(lo, v)) : (lo + hi) / 2);
        const page = box && { x0: box.x0 * k, x1: box.x1 * k, y0: box.y0 * k, y1: box.y1 * k };
        const cx = page ? into(it.x * k, page.x0 + r, page.x1 - r) : it.x * k, cy = page ? into(it.y * k, page.y0 + r, page.y1 - r) : it.y * k;
        const off = (b) => page && (b.x0 < page.x0 || b.x1 > page.x1 || b.y0 < page.y0 || b.y1 > page.y1);
        const near = (list, reach) => list.filter((q) => Math.abs(q.x * k - cx) < reach && Math.abs(q.y * k - cy) < reach).map((q) => ({ x: q.x * k, y: q.y * k, r: q.r + (q.hard || q.spot != null ? gap : 1), hard: q.hard, name: q.name, spot: q.spot }));
        const round = near(walls, REACH + w), kin = near(done, REACH + 2 * w);
        const hard = [...kin, ...round.filter((q) => q.hard)], soft = new Near(round.filter((q) => !q.hard));
        const boxes = hard.filter((q) => q.name).map((q) => nameBox(q.spot ?? 0, { ...q, r: q.r - gap, ...q.name }));
        const to = it.to && { x: it.to.x * k, y: it.to.y * k };
        let spare = null, found = null, last = null;
        for (let n = 0; n < TRIES && !found; n++) {
            const d = STEP * Math.sqrt(n), x = cx + Math.cos(n * GOLDEN) * d, y = cy + Math.sin(n * GOLDEN) * d;
            if (spare && d > spare.d + 70) break;
            if (off({ x0: x - r, x1: x + r, y0: y - r, y1: y + r })) continue;
            const clear = (q) => Math.hypot(q.x - x, q.y - y) >= q.r + r;
            if (!hard.every(clear) || boxes.some((b) => circleMeets({ x, y, r: r + gap }, b))) continue;
            const covers = soft.some({ x0: x - r, x1: x + r, y0: y - r, y1: y + r }, (q) => !clear(q));
            if (covers && last) continue;
            for (const spot of spotOrder({ x, y }, to)) {
                const b = nameBox(spot, { x, y, r, w, h });
                if (off(b) || boxes.some((o) => boxesMeet(b, o)) || hard.some((q) => circleMeets(q, b))) continue;
                if (covers) { last = { x, y, spot }; break; }
                if (soft.some(b, (q) => circleMeets(q, b))) { spare ??= { x, y, spot, d }; continue; }
                found = { x, y, spot }; break;
            }
        }
        const at = found || spare || last || { x: cx, y: cy, spot: 0 };
        done.push({ x: at.x / k, y: at.y / k, r, name: { w, h }, spot: at.spot });
    }
    return done.map(({ x, y, spot }) => ({ x, y, spot }));
}
