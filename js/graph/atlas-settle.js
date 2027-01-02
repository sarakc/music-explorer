// Which nodes show, and the one short ease that takes them there. The one layout comes from
// atlas-spread.js; anything shown outside it (a selection's centre of a kind Show hides) is
// placed by a quick push-apart from its map spot. Then all is still.
// Pure: no DOM. Positions are in map units.
import { ATLAS } from './atlas-config.js';

export const easeOut = (t) => 1 - (1 - t) ** 3;
const clamp01 = (t) => Math.max(0, Math.min(1, t));

/**
 * Push overlapping items apart in place, starting from `extra` (items placed off their
 * layout spot): each overlapping pair moves apart by half its overlap each, and whatever moved
 * is checked again next round, up to `iterations` rounds. A `fixed` item pushes but never
 * moves; of a pair with different `ranks` (item → number, 0 when missing) the lower-ranked
 * moves all of it, for the first `rankRounds` rounds (after that a jam splits it). Two nodes
 * may share up to `slack` of their rooms (part of their padding; an obstacle, i < 0, keeps
 * its whole room): a pair overlapping by no more than that counts as clear, and one
 * overlapping by more is pushed only to it, so a push fades within a few neighbours instead
 * of rippling across a tightly packed map. Items: { i, x, y, r }. The lookup grid follows the
 * items as they move, so a round costs what moved, not the whole list; the few obstacles far
 * bigger than the rest (a sunflower's room) stay out of it and are checked against everything.
 */
export function pushApart(list, extra, { iterations = 80, fixed = null, ranks = null, rankRounds = 20, slack = 0 } = {}) {
    if (!list.length) return;
    const rs = list.map((s) => s.r).sort((a, b) => a - b), cap = 4 * rs[Math.floor((rs.length - 1) / 2)];
    // Each push goes a hair past touching, so the next nudge nearby does not reopen it.
    const hair = 0.02 * rs[0];
    const big = list.filter((s) => s.i < 0 && s.r > cap), isBig = new Set(big);
    const maxR = list.reduce((m, s) => (isBig.has(s) ? m : Math.max(m, s.r)), 0), cell = 2 * maxR || 1, OFF = 50000;
    const key = (x, y) => (Math.floor(x / cell) + OFF) * 100000 + Math.floor(y / cell) + OFF;
    const grid = new Map(), cellOf = new Map();
    const put = (s) => { const k = key(s.x, s.y); cellOf.set(s, k); (grid.get(k) || grid.set(k, []).get(k)).push(s); };
    const moved = (s) => {
        if (isBig.has(s)) return;
        const k = key(s.x, s.y), old = cellOf.get(s);
        if (k === old) return;
        const bucket = grid.get(old);
        bucket.splice(bucket.indexOf(s), 1);
        put(s);
    };
    for (const s of list) if (!isBig.has(s)) put(s);
    const scratch = [];
    const near = (s) => {
        if (isBig.has(s)) return list;
        scratch.length = 0;
        for (const m of big) scratch.push(m);
        const gx = Math.floor(s.x / cell), gy = Math.floor(s.y / cell);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const bucket = grid.get((gx + a + OFF) * 100000 + gy + b + OFF); if (bucket) for (const m of bucket) scratch.push(m); }
        return scratch;
    };
    let active = new Set(extra);
    for (let it = 0; it < iterations && active.size; it++) {
        const next = new Set();
        for (const s of active) {
            for (const m of near(s)) {
                if (m === s) continue;
                let sFixed = Boolean(fixed?.has(s)), mFixed = Boolean(fixed?.has(m));
                if (sFixed && mFixed) continue;
                if (ranks && it < rankRounds && !sFixed && !mFixed) {
                    const rs = ranks.get(s) || 0, rm = ranks.get(m) || 0;
                    if (rs > rm) sFixed = true; else if (rm > rs) mFixed = true;
                }
                let dx = m.x - s.x, dy = m.y - s.y, d = Math.hypot(dx, dy);
                const o = s.r + m.r - d;
                const sl = s.i < 0 || m.i < 0 ? 0 : slack; // obstacles (i < 0) keep their whole room
                if (o <= sl) continue;
                if (d < 1e-9) { dx = Math.cos(s.i); dy = Math.sin(s.i); d = 1; }
                const ux = dx / d, uy = dy / d, ks = mFixed ? 1 : sFixed ? 0 : 0.5, push = o - sl + hair;
                s.x -= ux * push * ks; s.y -= uy * push * ks; m.x += ux * push * (1 - ks); m.y += uy * push * (1 - ks);
                if (!sFixed) { next.add(s); moved(s); }
                if (!mFixed) { next.add(m); moved(m); }
            }
        }
        active = next;
    }
}

/** Every node's grow-in scale and position, and the one ease after + and −. */
export class Settle {
    constructor(n) {
        this.n = n;
        this.want = new Uint8Array(n);
        this.live = new Uint8Array(n);
        // lx, ly: the settled spot; bx, by: the layout's own spot, before making room (makeRoom).
        for (const k of ['scale', 'from', 'to', 't0', 'x', 'y', 'lx', 'ly', 'bx', 'by', 'ax', 'ay', 'm0']) this[k] = new Float64Array(n);
        this.dur = new Float64Array(n).fill(1);
        this.movers = new Set();
        this._calmAt = null; // when a frame last found every scale settled (frame)
    }

    scaleAt(i, now) {
        return this.from[i] + (this.to[i] - this.from[i]) * easeOut(clamp01((now - this.t0[i]) / this.dur[i]));
    }

    /** The spot a node settles at: dragging pulls around it, letting go returns here. */
    settled(i) { return [this.lx[i], this.ly[i]]; }

    /**
     * Show what `want` picks at `layout` (the layout's [x, y] by node index, NaN outside it). New
     * nodes grow in where they belong, leaving ones fade, and any node whose spot changes takes
     * one ease from `now + delay(i)`. With `animate` false all of it snaps. `slack` as pushApart.
     * `glide` ({ ms, ease }): the nodes that move take the camera's own ease instead, all at once,
     * so a node the camera follows crosses the screen in one line.
     */
    retarget({ want, layout, home, radius, now, delay = () => 0, animate = true, slack = 0, glide = null }) {
        this._calmAt = null;
        this.glide = glide;
        for (let i = 0; i < this.n; i++) {
            const w = want(i) ? 1 : 0;
            if (w === this.want[i]) continue;
            this.want[i] = w;
            if (!animate) {
                this.from[i] = this.to[i] = this.scale[i] = w; this.live[i] = w; this.t0[i] = -Infinity; this.dur[i] = 1;
                continue;
            }
            this.from[i] = this.live[i] ? this.scaleAt(i, now) : 0;
            this.to[i] = w;
            this.t0[i] = now + (w ? delay(i) : 0);
            this.dur[i] = w ? ATLAS.inMs : ATLAS.outMs;
            if (w && !this.live[i]) {
                this.live[i] = 1; this.scale[i] = 0;
                [this.x[i], this.y[i]] = home(i);
            }
        }
        const list = [], extra = [];
        for (let i = 0; i < this.n; i++) {
            if (!this.live[i] || !this.want[i]) continue;
            const inStep = layout && !Number.isNaN(layout[2 * i]);
            const [hx, hy] = inStep ? [layout[2 * i], layout[2 * i + 1]] : home(i);
            const s = { i, x: hx, y: hy, r: radius(i) };
            list.push(s);
            if (!inStep) extra.push(s);
        }
        if (extra.length) pushApart(list, extra, { slack });
        this.movers.clear();
        for (const { i, x, y, r } of list) {
            this.lx[i] = this.bx[i] = x; this.ly[i] = this.by[i] = y;
            const fresh = this.scale[i] < 0.05 && this.to[i] === 1;
            if (!animate || fresh) { this.x[i] = x; this.y[i] = y; continue; }
            if (Math.hypot(x - this.x[i], y - this.y[i]) < 0.01 * r) { this.x[i] = x; this.y[i] = y; continue; }
            this.ax[i] = this.x[i]; this.ay[i] = this.y[i]; this.m0[i] = glide ? now : now + delay(i);
            this.movers.add(i);
        }
    }

    /**
     * Make room round what a selection draws beside the nodes (`obstacles`, { x, y, r } in map
     * units, which never move): every shown node starts from its layout spot, is pushed
     * clear of them and of each other, and those whose settled spot changes ease there. `pinned`
     * nodes (the focus) never move; `ring` nodes (a selection's) give way only to the obstacles
     * and the pinned. With nothing to make room for, everything goes back to its layout spot. `slack` as pushApart.
     */
    makeRoom(obstacles, radius, now, { animate = true, pinned = null, ring = null, iterations = 200, slack = 0 } = {}) {
        const walls = (obstacles || []).map((o, k) => ({ i: -1 - k, x: o.x, y: o.y, r: o.r }));
        const list = [...walls], fixed = new Set(walls), ranks = new Map();
        for (let i = 0; i < this.n; i++) {
            if (!this.live[i] || !this.want[i]) continue;
            const s = { i, x: this.bx[i], y: this.by[i], r: radius(i) };
            list.push(s);
            if (pinned?.has(i)) fixed.add(s);
            else if (ring?.has(i)) ranks.set(s, 1);
        }
        if (walls.length) pushApart(list, walls, { iterations, fixed, ranks, slack });
        for (const { i, x, y } of list) {
            if (i < 0 || (x === this.lx[i] && y === this.ly[i])) continue;
            this.lx[i] = x; this.ly[i] = y;
            if (!animate || (this.scale[i] < 0.05 && this.to[i] === 1)) { this.x[i] = x; this.y[i] = y; this.movers.delete(i); continue; }
            if (!this.movers.has(i)) { this.ax[i] = this.x[i]; this.ay[i] = this.y[i]; this.m0[i] = now; this.movers.add(i); }
        }
    }

    /** Advance to `now`; true while anything still grows, fades or moves. */
    frame(now) {
        let busy = false;
        // Once nothing grows or fades, another pass would give the same scales: none until the next retarget.
        if (this._calmAt === null || now < this._calmAt) {
            for (let i = 0; i < this.n; i++) {
                if (!this.live[i]) continue;
                this.scale[i] = this.scaleAt(i, now);
                if (now < this.t0[i] + this.dur[i]) busy = true;
                else if (this.to[i] === 0) { this.live[i] = 0; this.scale[i] = 0; }
            }
            this._calmAt = busy ? null : now;
        }
        for (const i of this.movers) {
            const t = clamp01((now - this.m0[i]) / (this.glide?.ms ?? ATLAS.moveMs)), e = (this.glide?.ease ?? easeOut)(t);
            this.x[i] = this.ax[i] + (this.lx[i] - this.ax[i]) * e;
            this.y[i] = this.ay[i] + (this.ly[i] - this.ay[i]) * e;
            if (t >= 1) this.movers.delete(i);
            else busy = true;
        }
        return busy;
    }

    /** Ease the given nodes from where they are now back to their settled spots (after a drag). */
    easeHome(ids, now) {
        for (const i of ids) {
            if (!this.live[i]) continue;
            this.ax[i] = this.x[i]; this.ay[i] = this.y[i]; this.m0[i] = now;
            this.movers.add(i);
        }
    }
}
