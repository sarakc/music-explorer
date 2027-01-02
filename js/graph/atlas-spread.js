// The one layout: every node of the kinds Show draws at its map spot, nudged apart so that none
// touch once the camera is `spreadZoom(n)` × closer than the whole map (node sizes grow by about
// √zoom while spots spread by zoom, so a cluster opens as you go in). Fewer kinds shown spread at a
// lower zoom, so the nodes left take the room the hidden ones leave. Each node's room is its mark
// as the page draws it (a phone's are larger) and as far as it is seen to reach (a label's
// corners, a track's disc). Collision on a grid, rounds with a pull back home, then rounds that
// move only what still overlaps, all in typed arrays; a large set is worked out in
// atlas-spread-worker.js. Pure: no DOM. Positions are in map units.
import { ATLAS } from './atlas-config.js';
import { markPx, MARK_REACH, trackSeen, zoomGrow } from './atlas-look.js';

/**
 * What the layout reads of ATLAS, as a plain object for the worker: a worker has no page, so its
 * own ATLAS is never the phone's, whose marks are larger (phoneAtlas). `fitK` is the page's
 * whole-map scale (px a map unit), which sets how large a track's disc is drawn and so how far
 * it is seen; without one, the reference view's.
 */
export const spreadConfig = (cfg = ATLAS, fitK = null) => ({
    spreadZoomMax: cfg.spreadZoomMax, spreadPerZoom: cfg.spreadPerZoom, spreadRounds: cfg.spreadRounds, spreadPull: cfg.spreadPull,
    spreadMore: cfg.spreadMore, spreadEase: cfg.spreadEase, spreadCrowded: cfg.spreadCrowded, markScale: cfg.markScale, markContrast: cfg.markContrast, growMax: cfg.growMax, stepPad: cfg.stepPad, fitK,
});

/** The zoom (× the whole map) from which `n` shown nodes no longer touch. */
export const spreadZoom = (n, cfg = ATLAS) => Math.max(1, Math.min(cfg.spreadZoomMax, n / cfg.spreadPerZoom));

/**
 * A node's room in the layout, map units: its mark at the reference view (markPx / refK) × how
 * far it is seen to reach (MARK_REACH; a track's disc as drawn at `zoom`, trackSeen), plus
 * ATLAS.stepPad, shrunk by √ of the spread zoom.
 */
export function spreadRoom(weight, type, refK, zoom, cfg = spreadConfig()) {
    const mark = markPx(weight, cfg);
    const reach = type === 'track' ? trackSeen(mark * ((cfg.fitK || refK) / refK) * zoomGrow(zoom, cfg)) : MARK_REACH[type] ?? 1;
    return (mark * reach + cfg.stepPad) / refK / Math.sqrt(zoom);
}

/**
 * Push the shown nodes apart: `x`, `y` their map spots, `r` their rooms (map units). First the
 * crowded spots ease out (easeCrowds, `ease` passes; the eased spots are home from then on).
 * `rounds` then move every node, each pulled `pull` of the way home; then at most `more` rounds
 * move only the nodes that overlapped in the round before (and the largest), with no pull, so a
 * dense spot keeps opening where the rest has settled. An overlap under `slack` counts as clear,
 * and the rounds stop once nothing overlaps. Returns { x, y } (Float64Array) where they settle;
 * overlap left after the rounds stays.
 */
export function spreadApart(hx, hy, r, { rounds = ATLAS.spreadRounds, pull = ATLAS.spreadPull, more = ATLAS.spreadMore, slack = 0, ease = ATLAS.spreadEase, crowded = ATLAS.spreadCrowded } = {}) {
    const n = hx.length, x = Float64Array.from(hx), y = Float64Array.from(hy);
    if (n < 2) return { x, y };
    const room = Float64Array.from(r);
    if (ease) {
        let mean = 0;
        for (let i = 0; i < n; i++) mean += room[i] / n;
        easeCrowds(x, y, room, { passes: ease, size: CROWD_CELL * mean, full: crowded });
        hx = Float64Array.from(x); hy = Float64Array.from(y);
    }
    // The grid's cells fit all but the largest 1% of rooms: a pair of the rest is always in
    // neighbouring cells. Each larger node (`big`) looks as many cells out as its room needs and
    // meets every pair it is in, so the rest never look for it.
    const sorted = Float64Array.from(room).sort(), maxR = sorted[n - 1], q = sorted[Math.floor((n - 1) * 0.99)] || maxR;
    const cell = 2 * q || 1;
    const big = new Uint8Array(n), out = new Int32Array(n).fill(1);
    for (let i = 0; i < n; i++) if (room[i] > q) { big[i] = 1; out[i] = Math.ceil((room[i] + maxR) / cell); }
    const dx = new Float64Array(n), dy = new Float64Array(n), next = new Int32Array(n), cx = new Int32Array(n), cy = new Int32Array(n);
    // The nodes a round moves: every one for the first `rounds`, then those that overlapped and the big ones.
    const list = new Int32Array(n), active = new Uint8Array(n).fill(1), hit = new Uint8Array(n), hits = new Int32Array(n);
    for (let i = 0; i < n; i++) list[i] = i;
    let count = n, head = new Int32Array(0);
    for (let round = 0; round < rounds + more; round++) {
        const all = round < rounds;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let i = 0; i < n; i++) { if (x[i] < minX) minX = x[i]; if (x[i] > maxX) maxX = x[i]; if (y[i] < minY) minY = y[i]; if (y[i] > maxY) maxY = y[i]; }
        const gw = Math.floor((maxX - minX) / cell) + 1, gh = Math.floor((maxY - minY) / cell) + 1;
        if (head.length < gw * gh) head = new Int32Array(gw * gh);
        head.fill(-1, 0, gw * gh);
        for (let i = 0; i < n; i++) {
            const a = Math.floor((x[i] - minX) / cell), b = Math.floor((y[i] - minY) / cell), c = b * gw + a;
            cx[i] = a; cy[i] = b; next[i] = head[c]; head[c] = i;
        }
        let nh = 0;
        for (let k = 0; k < count; k++) {
            const i = list[k], a0 = cx[i], b0 = cy[i], s = out[i], bi = big[i], ri = room[i];
            // While every node moves, a small one meets the pairs in its own cell and the four
            // after it (east, and the row below), so each pair is met once without looking twice.
            const half = all && !bi;
            for (let b = half ? b0 : Math.max(0, b0 - s), b1 = Math.min(gh - 1, b0 + s); b <= b1; b++) {
                for (let a = Math.max(0, half && b === b0 ? a0 : a0 - s), a1 = Math.min(gw - 1, a0 + s); a <= a1; a++) {
                    const own = b === b0 && a === a0;
                    for (let j = head[b * gw + a]; j >= 0; j = next[j]) {
                        // Each pair once: from its big node, else as above, else from its lower index when both move this round.
                        if (j === i || big[j] > bi || (half ? own && j < i : big[j] === bi && j < i && active[j])) continue;
                        let ex = x[j] - x[i], ey = y[j] - y[i];
                        const R = ri + room[j], F = R - slack, d2 = ex * ex + ey * ey;
                        if (F <= 0 || d2 >= F * F) continue;
                        let d = Math.sqrt(d2);
                        // Two nodes on one spot part along a direction of their own, the same on every load.
                        if (d < 1e-9) { const t = ((i * 7919 + j * 104729) % 6283) / 1000; ex = Math.cos(t); ey = Math.sin(t); d = 1e-9; } else { ex /= d; ey /= d; }
                        if (!hit[i]) { hit[i] = 1; dx[i] = 0; dy[i] = 0; hits[nh++] = i; }
                        if (!hit[j]) { hit[j] = 1; dx[j] = 0; dy[j] = 0; hits[nh++] = j; }
                        // The smaller moves more.
                        const o = R - d, wi = (room[j] * room[j]) / (ri * ri + room[j] * room[j]);
                        if (all) { dx[i] -= ex * o * wi; dy[i] -= ey * o * wi; dx[j] += ex * o * (1 - wi); dy[j] += ey * o * (1 - wi); }
                        // Once only the overlapping nodes move, each pair's push lands at once, so the next pair sees it.
                        else { x[i] -= ex * o * wi * 0.8; y[i] -= ey * o * wi * 0.8; x[j] += ex * o * (1 - wi) * 0.8; y[j] += ey * o * (1 - wi) * 0.8; }
                    }
                }
            }
        }
        if (all) {
            for (let i = 0; i < n; i++) {
                const mx = hit[i] ? dx[i] * 0.8 : 0, my = hit[i] ? dy[i] * 0.8 : 0;
                x[i] += mx + (hx[i] - x[i]) * pull; y[i] += my + (hy[i] - y[i]) * pull;
            }
        }
        for (let k = 0; k < nh; k++) hit[hits[k]] = 0;
        if (!nh) break;
        // From the last round of the first `rounds` on, the next moves only what overlapped and the big ones.
        if (round + 1 >= rounds) {
            active.fill(0);
            for (let k = 0; k < nh; k++) active[hits[k]] = 1;
            for (let i = 0; i < n; i++) if (big[i]) active[i] = 1;
            count = 0;
            for (let i = 0; i < n; i++) if (active[i]) list[count++] = i;
        }
    }
    return { x, y };
}

// easeCrowds' cells, × the mean room.
const CROWD_CELL = 8;

/**
 * Ease crowded spots out before the collision rounds (in place): on a coarse grid of cells
 * `size` across, each cell's crowding is the area its nodes' rooms take packed (2√3 r² each) over
 * its own, smoothed over its neighbours; where that passes `full`, the nodes flow down its slope,
 * `step` cells a unit of slope a pass, for at most `passes` passes. Collision alone opens a
 * crowded spot from its edge in, a little a round; this opens it all at once, in a few passes
 * that cost about one round each.
 */
export function easeCrowds(x, y, room, { passes, size, full = ATLAS.spreadCrowded, step = 1 }) {
    const n = x.length;
    if (!passes || n < 2) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) { if (x[i] < minX) minX = x[i]; if (x[i] > maxX) maxX = x[i]; if (y[i] < minY) minY = y[i]; if (y[i] > maxY) maxY = y[i]; }
    // A margin of cells round the map for the crowds to flow into.
    const M = 4, ox = minX - M * size, oy = minY - M * size;
    const gw = Math.floor((maxX - minX) / size) + 2 * M + 1, gh = Math.floor((maxY - minY) / size) + 2 * M + 1;
    const need = new Float64Array(gw * gh), over = new Float64Array(gw * gh), area = 2 * Math.sqrt(3) / (size * size);
    for (let pass = 0; pass < passes; pass++) {
        need.fill(0);
        for (let i = 0; i < n; i++) {
            const a = Math.min(gw - 1, Math.max(0, Math.floor((x[i] - ox) / size))), b = Math.min(gh - 1, Math.max(0, Math.floor((y[i] - oy) / size)));
            need[b * gw + a] += room[i] * room[i] * area;
        }
        // How far each cell is past full, smoothed over its neighbours.
        let any = false;
        for (let b = 0; b < gh; b++) for (let a = 0; a < gw; a++) {
            let s = 0, w = 0;
            for (let v = Math.max(0, b - 1); v <= Math.min(gh - 1, b + 1); v++) for (let u = Math.max(0, a - 1); u <= Math.min(gw - 1, a + 1); u++) {
                const k = (u === a ? 2 : 1) * (v === b ? 2 : 1); s += k * need[v * gw + u]; w += k;
            }
            const e = s / w - full;
            over[b * gw + a] = e > 0 ? e : 0;
            if (e > 0) any = true;
        }
        if (!any) break;
        for (let i = 0; i < n; i++) {
            // Bilinear between cell middles, so nodes in one cell flow apart, not as one.
            const fx = (x[i] - ox) / size - 0.5, fy = (y[i] - oy) / size - 0.5;
            const a = Math.min(gw - 2, Math.max(0, Math.floor(fx))), b = Math.min(gh - 2, Math.max(0, Math.floor(fy)));
            const tx = Math.min(1, Math.max(0, fx - a)), ty = Math.min(1, Math.max(0, fy - b));
            const e00 = over[b * gw + a], e10 = over[b * gw + a + 1], e01 = over[(b + 1) * gw + a], e11 = over[(b + 1) * gw + a + 1];
            if (!(e00 || e10 || e01 || e11)) continue;
            const gx = (e10 - e00) * (1 - ty) + (e11 - e01) * ty, gy = (e01 - e00) * (1 - tx) + (e11 - e10) * tx;
            x[i] -= gx * step * size; y[i] -= gy * step * size;
        }
    }
}

/**
 * The layout for the nodes `shown` (atlas indices) of `nodes` ({ x, y, weight, type }): a flat
 * [x, y] by node index (NaN for the rest, as Settle.retarget reads it) and the zoom it is spread
 * for, each node's room as `cfg` (spreadConfig) draws its mark.
 */
export function spreadLayout(nodes, shown, refK, cfg = spreadConfig()) {
    const n = shown.length, zoom = spreadZoom(n, cfg);
    const hx = new Float64Array(n), hy = new Float64Array(n), r = new Float64Array(n);
    shown.forEach((i, k) => { const d = nodes[i]; hx[k] = d.x; hy[k] = d.y; r[k] = spreadRoom(d.weight, d.type, refK, zoom, cfg); });
    const { x, y } = spreadApart(hx, hy, r, {
        rounds: cfg.spreadRounds, pull: cfg.spreadPull, more: cfg.spreadMore, ease: cfg.spreadEase, crowded: cfg.spreadCrowded,
        // Rooms keep stepPad each past a mark's reach: an overlap of up to one of them leaves a gap still.
        slack: cfg.stepPad / refK / Math.sqrt(zoom),
    });
    const xy = new Float32Array(2 * nodes.length).fill(NaN);
    shown.forEach((i, k) => { xy[2 * i] = x[k]; xy[2 * i + 1] = y[k]; });
    return { xy, zoom };
}
