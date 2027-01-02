// The map's named areas (docs/guide/map-and-discover.md): from far out, the biggest subgenre
// areas are named in place of the tags' names, in the map's name type at low ink, and fade
// out as the camera comes in. Where they sit is worked out once per layout, Show, scope and
// window, in map units; a frame only projects them. Pure: no DOM.
import { ATLAS } from './atlas-config.js';

/** A subgenre's short name: the part after "Genre: " ("Electronic: Techno" → "Techno"). */
export function shortName(subgenre) {
    const s = String(subgenre ?? '').trim(), k = s.indexOf(': ');
    return (k >= 0 ? s.slice(k + 2) : s).trim();
}

/** How much of the named areas shows at this zoom (× the whole map): whole up to `areaFull`, none from `areaGone`. */
export function areaFade(zoom, cfg = ATLAS) {
    const t = (zoom - cfg.areaFull) / Math.max(1e-9, cfg.areaGone - cfg.areaFull);
    if (t <= 0) return 1;
    if (t >= 1) return 0;
    return 1 - t * t * (3 - 2 * t);
}

/** An area name's font at `px`: the map's name type, at the area weight. */
export const areaFont = (px, cfg = ATLAS) => `${cfg.areaWeight} ${px}px -apple-system, BlinkMacSystemFont, Inter, system-ui, sans-serif`;

/**
 * The areas to name: `points` ({ g, x, y }: a shown node's subgenre and spot, map units) grouped
 * by subgenre, the biggest first. An area holds at least `areaMinShare` of the points and
 * `areaMinNodes`. Its name sits at its densest spot: the middle of its nodes in the 3 × 3 cells
 * (`cell` map units each) round the cell whose block holds most of them. The area a tap fits is
 * its nodes within `areaReach` cells of that cell. Each name keeps `areaGapPx` px from the names
 * placed before it at the whole map (`k` px per map unit); one that would overlap is left out,
 * as is a short name already given (the bigger area keeps it), and at most `max` are named.
 * `measure(name, px)` is the text's width in px. Returns [{ g, name, x, y, n, px, w, extent }],
 * `extent` as extentOf gives it.
 */
export function pickAreas(points, { cell, k, measure, max = ATLAS.areasMax, cfg = ATLAS }) {
    const groups = new Map(), keyOf = (gx, gy) => (gx + 32768) * 65536 + gy + 32768;
    let total = 0;
    for (const p of points) {
        if (!p.g || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
        total++;
        let g = groups.get(p.g);
        if (!g) groups.set(p.g, g = { g: p.g, n: 0, cells: new Map() });
        g.n++;
        const gx = Math.floor(p.x / cell), gy = Math.floor(p.y / cell), key = keyOf(gx, gy);
        let c = g.cells.get(key);
        if (!c) g.cells.set(key, c = { gx, gy, n: 0, x: 0, y: 0, minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity });
        c.n++; c.x += p.x; c.y += p.y;
        if (p.x < c.minX) c.minX = p.x; if (p.x > c.maxX) c.maxX = p.x;
        if (p.y < c.minY) c.minY = p.y; if (p.y > c.maxY) c.maxY = p.y;
    }
    const least = Math.max(cfg.areaMinNodes, cfg.areaMinShare * total);
    const big = [...groups.values()].filter((g) => g.n >= least).sort((a, b) => b.n - a.n || (a.g < b.g ? -1 : 1));
    const top = big[0]?.n || 1, [s0, s1] = cfg.areaSizes, gap = cfg.areaGapPx / k;
    const out = [], boxes = [], said = new Set();
    for (const g of big) {
        if (out.length >= max) break;
        const name = shortName(g.g);
        if (!name || said.has(name)) continue;
        const block = (c, reach) => {
            let n = 0, x = 0, y = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            for (let a = -reach; a <= reach; a++) for (let b = -reach; b <= reach; b++) {
                const d = g.cells.get(keyOf(c.gx + a, c.gy + b));
                if (!d) continue;
                n += d.n; x += d.x; y += d.y;
                minX = Math.min(minX, d.minX); maxX = Math.max(maxX, d.maxX); minY = Math.min(minY, d.minY); maxY = Math.max(maxY, d.maxY);
            }
            return { n, x, y, minX, maxX, minY, maxY };
        };
        let best = null, bestBlock = null;
        for (const c of g.cells.values()) {
            const b = block(c, 1);
            if (!best || b.n > bestBlock.n || (b.n === bestBlock.n && c.n > best.n)) { best = c; bestBlock = b; }
        }
        const x = bestBlock.x / bestBlock.n, y = bestBlock.y / bestBlock.n;
        const px = Math.round(s0 + (s1 - s0) * Math.sqrt(g.n / top)), w = measure(name, px);
        const hw = w / 2 / k + gap, hh = px / 2 / k + gap;
        const box = { x0: x - hw, x1: x + hw, y0: y - hh, y1: y + hh };
        if (boxes.some((o) => o.x0 < box.x1 && box.x0 < o.x1 && o.y0 < box.y1 && box.y0 < o.y1)) continue;
        boxes.push(box); said.add(name);
        const r = block(best, cfg.areaReach);
        const extent = { minX: r.minX, maxX: r.maxX, minY: r.minY, maxY: r.maxY, w: Math.max(1e-9, r.maxX - r.minX), h: Math.max(1e-9, r.maxY - r.minY) };
        out.push({ g: g.g, name, x, y, n: g.n, px, w, extent });
    }
    return out;
}

/**
 * Where an area's name goes, as its offset in px from its own spot (x, y): there when it is free, else the
 * nearest place within `areaNudgePx` wholly inside the window (`areaEdgePx` from its edges), clear of the
 * boxes in `taken` and of the `marks` ({ x, y, r }); null where there is none, and the name waits. `was`, the
 * place it had, is kept while it is still free, so a name doesn't jump about as the map moves.
 */
export function areaSpot(x, y, w, px, { W, H, taken = [], marks = [], was = null, cfg = ATLAS }) {
    const hw = w / 2 + cfg.namePad, hh = px / 2 + cfg.namePad, far = cfg.areaNudgePx, edge = cfg.areaEdgePx;
    const boxes = taken.filter((b) => b.x0 < x + hw + far && b.x1 > x - hw - far && b.y0 < y + hh + far && b.y1 > y - hh - far);
    const near = marks.filter((m) => Math.abs(m.x - x) < hw + far + m.r && Math.abs(m.y - y) < hh + far + m.r);
    const free = ({ dx, dy }) => {
        const x0 = x + dx - hw, x1 = x + dx + hw, y0 = y + dy - hh, y1 = y + dy + hh;
        if (x0 < edge || y0 < edge || x1 > W - edge || y1 > H - edge) return false;
        if (boxes.some((b) => b.x0 < x1 && b.x1 > x0 && b.y0 < y1 && b.y1 > y0)) return false;
        return !near.some((m) => Math.hypot(m.x - Math.min(x1, Math.max(x0, m.x)), m.y - Math.min(y1, Math.max(y0, m.y))) < m.r);
    };
    if (was && free(was)) return was;
    return nudges(far).find(free) || null;
}

/** The offsets a name may take, nearest first. */
let NUDGES = null;
function nudges(far) {
    if (NUDGES?.far === far) return NUDGES.list;
    const list = [], step = 6;
    for (let dx = -far; dx <= far; dx += step) for (let dy = -far; dy <= far; dy += step) if (Math.hypot(dx, dy) <= far) list.push({ dx, dy });
    list.sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy));
    NUDGES = { far, list };
    return list;
}

/**
 * An area name's tap target on screen, centred on (x, y): its text box with `namePad` round it,
 * at least `areaHitMinPx` tall (44 on a phone).
 */
export function areaTarget(x, y, w, px, cfg = ATLAS) {
    const pad = cfg.namePad, h = Math.max(px + 2 * pad, cfg.areaHitMinPx);
    return { x0: x - w / 2 - pad, x1: x + w / 2 + pad, y0: y - h / 2, y1: y + h / 2 };
}
