// Fewer marks (docs/guide/map-and-discover.md): at every zoom the map draws only nodes that stand at
// least the chosen distance apart, the strongest first, and the rest come in as the camera does. The camera alone
// decides, so nothing is laid out again and nothing moves. Pure: no DOM.
import { ATLAS } from './atlas-config.js';
import { smooth } from './framing.js';
import { hash01 } from './atlas-geometry.js';

/** Each kind's turns in line: for every album, label, tag and track, two artists. */
const TURNS = { artist: 2 };

/**
 * Each node's gap: how far (map units) the nearest node before it in line stands, so a zoom that
 * draws every gap of at least d px draws no two marks nearer than d. In line by owned tracks within
 * each kind, the kinds taking turns; among equals a New track (`fresh`, ids) first, then a hash of its id,
 * the same on every load. Every kind is in line whether Show draws it or not, so turning one off
 * takes its nodes away and moves no other in or out. `at(i)`: a node's spot. `within(n)`: in scope;
 * a node out of it has gap 0. Returns { gap, n }: the first in line has gap Infinity.
 */
export function thinGaps(nodes, at, { fresh = null, within = null } = {}) {
    const kinds = new Map(), gap = new Float64Array(nodes.length);
    for (const n of nodes) if (!within || within(n)) (kinds.get(n.type) || kinds.set(n.type, []).get(n.type)).push({ i: n.i, w: n.weight || 0, t: fresh?.has(n.id) ? 0 : 1, h: hash01(String(n.id)) });
    const line = [];
    for (const [type, list] of kinds) {
        list.sort((a, b) => b.w - a.w || a.t - b.t || a.h - b.h || a.i - b.i);
        list.forEach((x, k) => { x.turn = k / (TURNS[type] || 1); line.push(x); });
    }
    line.sort((a, b) => a.turn - b.turn || b.w - a.w || a.h - b.h || a.i - b.i);
    if (!line.length) return { gap, n: 0 };
    const n = line.length, X = new Float64Array(n), Y = new Float64Array(n);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < n; k++) {
        const [x, y] = at(line[k].i);
        X[k] = x; Y[k] = y;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    // A grid of about two nodes a cell (each cell a chain of places in line); from a node's cell
    // outward, ring by ring, until no nearer one can be left.
    const side = Math.max(1, Math.ceil(Math.sqrt(n / 2))), cell = Math.max(x1 - x0, y1 - y0) / side || 1, head = new Int32Array((side + 1) ** 2).fill(-1), next = new Int32Array(n);
    for (let k = 0; k < n; k++) {
        const x = X[k], y = Y[k], cx = Math.floor((x - x0) / cell), cy = Math.floor((y - y0) / cell);
        let best = Infinity; // squared
        for (let r = 0; r <= side; r++) {
            if (r > 1 && best <= ((r - 1) * cell) ** 2) break;
            for (let gx = Math.max(0, cx - r), last = Math.min(side, cx + r); gx <= last; gx++) {
                const step = r === 0 || Math.abs(gx - cx) === r ? 1 : 2 * r;
                for (let gy = cy - r; gy <= cy + r; gy += step) {
                    if (gy < 0 || gy > side) continue;
                    for (let o = head[gx * (side + 1) + gy]; o >= 0; o = next[o]) { const d = (X[o] - x) ** 2 + (Y[o] - y) ** 2; if (d < best) best = d; }
                }
            }
        }
        gap[line[k].i] = Math.sqrt(best);
        const c = cx * (side + 1) + cy;
        next[k] = head[c]; head[c] = k;
    }
    return { gap, n };
}

/** How much of a node with this gap shows at `k` px per map unit, marks `px` apart: none until its gap opens, whole `thinFade` past it. */
export function thinShare(gap, k, px, cfg = ATLAS) {
    // Even coincident nodes fade in as the last pixel of spacing disappears.
    if (px <= 0) return 1;
    const share = smooth((gap * k / px - 1) / cfg.thinFade);
    return px < 1 ? Math.max(share, smooth(1 - px)) : share;
}
