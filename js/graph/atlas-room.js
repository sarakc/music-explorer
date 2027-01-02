// Making space on screen: once the camera rests, marks in view that still overlap at this zoom
// ease apart by a few px, and ease back as zooming in gives them room. The layout (atlas-spread.js)
// spaces the map for a zoom; this is for what is drawn now. Offsets are screen px, so a pan carries
// them. Pure: no DOM.
import { ATLAS } from './atlas-config.js';

/**
 * Screen offsets that pull overlapping marks apart: `items` ({ sx, sy, r, pinned }), each pushed
 * from every mark it overlaps until `gap` px is left between their edges, at most `maxPx` from its
 * own spot. A pinned mark (the selection and its lifted rings, which make room their own way)
 * doesn't move; the other mark takes the whole push. Returns Float64Arrays dx and dy by item.
 */
export function apartOffsets(items, { gap = ATLAS.apartGap, maxPx = ATLAS.apartMax, iterations = ATLAS.apartIterations } = {}) {
    const n = items.length, dx = new Float64Array(n), dy = new Float64Array(n);
    if (n < 2 || maxPx <= 0) return { dx, dy };
    let rMax = 0;
    for (const it of items) rMax = Math.max(rMax, it.r);
    // A cell is the widest touch (two of the widest marks and the gap), so a mark meets only its own
    // cell and the 8 round it; the bins are made again each round, after the marks moved.
    const cell = Math.max(4, 2 * Math.min(rMax, 40) + gap);
    const cx = new Int32Array(n), cy = new Int32Array(n), order = new Int32Array(n);
    for (let round = 0; round < iterations; round++) {
        // Bin every mark by cell, sorted by cell (a counting sort), so each cell is one run of `order`.
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (let a = 0; a < n; a++) {
            const x = items[a].sx + dx[a], y = items[a].sy + dy[a];
            if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
        // Marks spread far apart get larger cells, so the bins never outnumber the marks by much.
        const w = x1 - x0, h = y1 - y0, size = Math.max(cell, Math.sqrt((w * h) / (4 * n)), w / (4 * n), h / (4 * n));
        const cols = Math.floor(w / size) + 1, rows = Math.floor(h / size) + 1;
        const start = new Int32Array(cols * rows + 1);
        for (let a = 0; a < n; a++) {
            cx[a] = Math.floor((items[a].sx + dx[a] - x0) / size); cy[a] = Math.floor((items[a].sy + dy[a] - y0) / size);
            start[cy[a] * cols + cx[a] + 1]++;
        }
        for (let c = 0; c < cols * rows; c++) start[c + 1] += start[c];
        const fill = start.slice(0, cols * rows);
        for (let a = 0; a < n; a++) order[fill[cy[a] * cols + cx[a]]++] = a;
        let moved = false;
        for (let a = 0; a < n; a++) {
            const A = items[a];
            for (let v = Math.max(0, cy[a] - 1); v <= Math.min(rows - 1, cy[a] + 1); v++) {
                for (let u = Math.max(0, cx[a] - 1); u <= Math.min(cols - 1, cx[a] + 1); u++) {
                    const c = v * cols + u;
                    for (let k = start[c]; k < start[c + 1]; k++) {
                        const b = order[k];
                        if (b <= a) continue;
                        const B = items[b];
                        if (A.pinned && B.pinned) continue;
                        let ex = B.sx + dx[b] - A.sx - dx[a], ey = B.sy + dy[b] - A.sy - dy[a];
                        const need = A.r + B.r + gap;
                        if (Math.abs(ex) >= need || Math.abs(ey) >= need) continue;
                        let d = Math.hypot(ex, ey), push = need - d;
                        if (push <= 0) continue;
                        // Two marks on one spot part along a direction from their indices, the same every time.
                        if (d < 1e-6) { const t = ((a * 7 + b * 13) % 360) * (Math.PI / 180); ex = Math.cos(t); ey = Math.sin(t); d = 1; push = need; }
                        const ux = ex / d, uy = ey / d;
                        const wa = A.pinned ? 0 : B.pinned ? 1 : 0.5, wb = 1 - wa;
                        dx[a] -= ux * push * wa; dy[a] -= uy * push * wa;
                        dx[b] += ux * push * wb; dy[b] += uy * push * wb;
                        moved = true;
                    }
                }
            }
        }
        // None strays far from its own spot.
        for (let a = 0; a < n; a++) {
            const m = Math.hypot(dx[a], dy[a]);
            if (m > maxPx) { dx[a] *= maxPx / m; dy[a] *= maxPx / m; }
        }
        if (!moved) break;
    }
    return { dx, dy };
}

/** Every node's offset now and the one it eases to, in screen px, by node index. */
export class ScreenApart {
    constructor(n) {
        this.ox = new Float64Array(n); this.oy = new Float64Array(n);
        this.tx = new Float64Array(n); this.ty = new Float64Array(n);
        this.at = null;
        this.idle = true; // every offset at its target: nothing to step
    }

    /**
     * New targets: `items` ({ i, sx, sy, r, pinned }) at their own spots; a node not among them
     * eases home. True when any target moved by more than a tenth of a px.
     */
    aim(items, opts) {
        const { dx, dy } = apartOffsets(items, opts), tx = new Float64Array(this.tx.length), ty = new Float64Array(this.ty.length);
        items.forEach((it, k) => { tx[it.i] = dx[k]; ty[it.i] = dy[k]; });
        let changed = false;
        for (let i = 0; i < tx.length && !changed; i++) changed = Math.abs(tx[i] - this.tx[i]) > 0.1 || Math.abs(ty[i] - this.ty[i]) > 0.1;
        if (changed) { this.tx = tx; this.ty = ty; this.idle = false; }
        return changed;
    }

    /** Ease toward the targets (snap with `reduced`); true while any is still on its way. */
    step(now, { reduced = false, ms = ATLAS.apartMs } = {}) {
        if (this.idle) return false;
        const dt = this.at == null ? 16 : Math.min(100, Math.max(0, now - this.at));
        this.at = now;
        const k = reduced ? 1 : 1 - Math.exp(-dt / Math.max(1, ms / 3));
        let moving = false;
        for (let i = 0; i < this.ox.length; i++) {
            const ex = this.tx[i] - this.ox[i], ey = this.ty[i] - this.oy[i];
            if (Math.abs(ex) < 0.05 && Math.abs(ey) < 0.05) { this.ox[i] = this.tx[i]; this.oy[i] = this.ty[i]; continue; }
            this.ox[i] += ex * k; this.oy[i] += ey * k;
            moving = true;
        }
        if (!moving) { this.at = null; this.idle = true; }
        return moving;
    }
}
