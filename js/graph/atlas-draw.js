// The atlas's canvas, in the calm look (docs/guide/map-and-discover.md): crisp
// circles for artists, diamonds for tags and triangles for labels, sized by owned tracks and coloured
// by main subgenre; thin arcs, each with its own curl, from a selection to its rings; names under their
// nodes; soft album and track dots round a selected artist or label while they are asked for; the edge of
// the map dissolving.
// A selection lifts: it and the marks round it come forward, larger and deeper, their lines
// solid where the connection is recorded and dotted where they are alike, while the rest goes quiet:
// smaller and near the ground's lightness, its hue kept.
// Nothing blurs, glows or casts a shadow. AtlasView extends AtlasCanvas and owns state,
// routing, the DOM layer and events; Discover's outlines are drawn by discover-layer.js.
// Every number is in atlas-config.js.
import { smooth } from './framing.js';
import { DENSITY, DENSITIES, STANDING, densityPx } from './density.js';
import { dashOf } from './connection-lines.js';
import { OWN, STEPS, drawnPlaces, layersOf } from '../explore/layers.js';
import { trackNodeIds } from './atlas-lit.js';
import { overviewLinks, WEB_GROUPS } from './overview-links.js';
import { ATLAS } from './atlas-config.js';
import { localRect } from '../phone.js';
import { toScreen, parseColour, rgba, labelText } from './atlas-geometry.js';
import { lookLineTargets } from './atlas-peek.js';
import { drawsLinks } from './atlas-options.js';
import { favoriteInks, favoriteNameInk, favoriteQuiet } from './favorite-emphasis.js';
import { isCollaboration } from './atlas-layers.js';
import { SPOTS } from './outline-room.js';
import { nodeHexes, nodeLooks, nodeOklch, quietOklch, oklchRgb, rimAlpha, screenRadius, nameBudget, arcSpan, subCurve, cubicAt, linkHashes, sizePx, markFloor, zoomGrow, roomPx, liftedRoom, ringLineShown, restNamed, strengthLine, lineGrowth, kindScale, kindInk, depthOf } from './atlas-look.js';
import { easeOut } from './atlas-settle.js';
import { SHAPE, STRIDE, HOLLOW, FADED, hollowWidth } from './atlas-gl.js';
import { thinGaps, thinShare } from './atlas-thin.js';
import { edgeSpot } from './playing-mark.js';
import { pickAreas, areaFade, areaFont, areaSpot, areaTarget } from './atlas-areas.js';

const NO_TRACKS = [];
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const lerp = (a, b, t) => a + (b - a) * t;
// A name's font by its tier (ATLAS.nameSizes): the selection, its first ring and the like, the rest.
const NAME_FONTS = ATLAS.nameSizes.map((px, t) => `${ATLAS.nameWeights[t]} ${px}px -apple-system, BlinkMacSystemFont, Inter, system-ui, sans-serif`);
/** A candidate's tier: given, else 1 for the always-named and 2 for the rest. */
const tierOf = (c) => c.tier ?? (c.strong ? 1 : 2);

/**
 * A selected artist's or label's albums and tracks as a close sunflower round its node at
 * (x, y): the k-th at angle k × 2.39996 + 0.4 and distance baseR + 7√k, each sized by its
 * owned tracks, at most `albumsMax`; a dot that would come within `albumGap` px of an
 * earlier one moves out along its angle until it doesn't. Each spot keeps its item (`album`).
 */
export function albumSpots(albums, x, y, baseR) {
    const out = [];
    for (const [k, album] of (albums || []).slice(0, ATLAS.albumsMax).entries()) {
        const a = k * 2.39996 + 0.4, r = 1.6 + 0.5 * Math.sqrt(Math.max(0, album.count || 0));
        let rr = baseR + 7 * Math.sqrt(k);
        const at = () => [x + Math.cos(a) * rr, y + Math.sin(a) * rr];
        for (let guard = 0; guard < 200 && out.some((o) => { const [px, py] = at(); return Math.hypot(px - o.x, py - o.y) < r + o.r + ATLAS.albumGap; }); guard++) rr += 0.5;
        const [px, py] = at();
        out.push({ album, x: px, y: py, r });
    }
    return out;
}

/** Does the box { x0, x1, y0, y1 } touch a drawn shape ({ x, y, r, label, ring }, as inShape)? */
export function boxHitsShape(b, sh) {
    const round = sh.ring ? sh.r + sh.ring : sh.label ? 0 : sh.r;
    if (round > 0) {
        const cx = Math.max(b.x0, Math.min(sh.x, b.x1)), cy = Math.max(b.y0, Math.min(sh.y, b.y1));
        if (Math.hypot(sh.x - cx, sh.y - cy) < round) return true;
    }
    if (!sh.label) return false;
    const s = sh.r * 0.9;
    if (b.x1 <= sh.x - s || b.x0 >= sh.x + s || b.y1 <= sh.y - s || b.y0 >= sh.y + s) return false;
    // The lower-left triangle lies where (px − x) − (py − y) < 0: clear when every corner of the box is past it.
    return b.x0 - b.y1 < sh.x - sh.y;
}

/** A coarse grid of boxes, for asking what is near a box. */
class BoxGrid {
    constructor(cell = 32) { this.cell = cell; this.cells = new Map(); this.stamp = 0; }
    add(item, x0, y0, x1, y1) {
        const c = this.cell, entry = { item, seen: 0 };
        for (let gx = Math.floor(x0 / c), gx1 = Math.floor(x1 / c); gx <= gx1; gx++) {
            for (let gy = Math.floor(y0 / c), gy1 = Math.floor(y1 / c); gy <= gy1; gy++) {
                const k = gx * 65536 + gy, cell = this.cells.get(k);
                if (cell) cell.push(entry); else this.cells.set(k, [entry]);
            }
        }
    }
    /** True when `test` holds for any item filed near the box (each item asked once). */
    some(x0, y0, x1, y1, test) {
        const c = this.cell, stamp = ++this.stamp;
        for (let gx = Math.floor(x0 / c), gx1 = Math.floor(x1 / c); gx <= gx1; gx++) {
            for (let gy = Math.floor(y0 / c), gy1 = Math.floor(y1 / c); gy <= gy1; gy++) {
                const cell = this.cells.get(gx * 65536 + gy);
                if (!cell) continue;
                for (const e of cell) {
                    if (e.seen === stamp) continue;
                    e.seen = stamp;
                    if (test(e.item)) return true;
                }
            }
        }
        return false;
    }
}

const overlapping = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

/**
 * The shapes names keep off (as inShape: { x, y, r, label, ring, hard }), filed in a grid of
 * `cell` px by the box their reach covers, as BoxGrid files them, but flat: a frame can hold
 * thousands, and placing names asks about them many times over. Only the cells in view are
 * kept, since every box asked about is in view; each cell keeps its shapes in the order given,
 * so a cover adds up in the same order. A shape is asked about when a cell it is filed in is
 * near the box, so the answers are BoxGrid's. The few `hard` ones are kept apart.
 */
class ShapeGrid {
    constructor(obstacles, W, H, cell = 32) {
        const nx = Math.floor(W / cell) + 1, ny = Math.floor(H / cell) + 1, n = obstacles.length;
        this.cell = cell; this.ny = ny;
        const x = this.x = new Float64Array(n), y = this.y = new Float64Array(n), r = this.r = new Float64Array(n);
        const ring = this.ring = new Float64Array(n), label = this.label = new Uint8Array(n);
        // Each shape's cells, clipped to the view: gx0, gx1, gy0, gy1 (gx1 < gx0 when none).
        const span = new Int32Array(4 * n), count = new Int32Array(nx * ny + 1);
        this.hard = [];
        let m = 0;
        for (const sh of obstacles) {
            const reach = sh.r * (sh.label ? 0.9 : 1) + (sh.ring || 0);
            if (sh.x + reach < 0 || sh.y + reach < 0 || sh.x - reach > W || sh.y - reach > H) continue;
            const gx0 = Math.floor((sh.x - reach) / cell), gx1 = Math.floor((sh.x + reach) / cell);
            const gy0 = Math.floor((sh.y - reach) / cell), gy1 = Math.floor((sh.y + reach) / cell);
            if (sh.hard) this.hard.push({ sh, gx0, gx1, gy0, gy1 });
            x[m] = sh.x; y[m] = sh.y; r[m] = sh.r; ring[m] = sh.ring || 0; label[m] = sh.label ? 1 : 0;
            const o = 4 * m;
            span[o] = Math.max(0, gx0); span[o + 1] = Math.min(nx - 1, gx1); span[o + 2] = Math.max(0, gy0); span[o + 3] = Math.min(ny - 1, gy1);
            for (let gx = span[o]; gx <= span[o + 1]; gx++) for (let gy = span[o + 2]; gy <= span[o + 3]; gy++) count[gx * ny + gy + 1]++;
            m++;
        }
        for (let k = 1; k < count.length; k++) count[k] += count[k - 1];
        // count[k] is now where cell k's shapes start in `items`.
        const fill = count.slice(0, -1), items = this.items = new Int32Array(count[count.length - 1]);
        for (let s = 0; s < m; s++) {
            const o = 4 * s;
            for (let gx = span[o]; gx <= span[o + 1]; gx++) for (let gy = span[o + 2]; gy <= span[o + 3]; gy++) items[fill[gx * ny + gy]++] = s;
        }
        this.start = count;
        this.seen = new Int32Array(m); this.stamp = 0;
    }

    /** Does the box touch shape `s` (boxHitsShape)? */
    _hits(b, s) {
        const sx = this.x[s], sy = this.y[s], r = this.r[s], ring = this.ring[s], label = this.label[s];
        const round = ring ? r + ring : label ? 0 : r;
        if (round > 0) {
            const cx = Math.max(b.x0, Math.min(sx, b.x1)), cy = Math.max(b.y0, Math.min(sy, b.y1));
            if (Math.hypot(sx - cx, sy - cy) < round) return true;
        }
        if (!label) return false;
        const q = r * 0.9;
        if (b.x1 <= sx - q || b.x0 >= sx + q || b.y1 <= sy - q || b.y0 >= sy + q) return false;
        return b.x0 - b.y1 < sx - sy;
    }

    /**
     * How much of the shapes near the box `b` (in view) it covers: the sum of r² (at least 1)
     * over those it touches, or with `any` 1 as soon as it touches one.
     */
    cover(b, any = false) {
        const c = this.cell, ny = this.ny, start = this.start, items = this.items, seen = this.seen, stamp = ++this.stamp;
        let total = 0;
        for (let gx = Math.floor(b.x0 / c), gx1 = Math.floor(b.x1 / c); gx <= gx1; gx++) {
            for (let gy = Math.floor(b.y0 / c), gy1 = Math.floor(b.y1 / c); gy <= gy1; gy++) {
                const k = gx * ny + gy;
                for (let e = start[k], end = start[k + 1]; e < end; e++) {
                    const s = items[e];
                    if (seen[s] === stamp) continue;
                    seen[s] = stamp;
                    if (!this._hits(b, s)) continue;
                    if (any) return 1;
                    const r = this.r[s];
                    total += Math.max(1, r * r);
                }
            }
        }
        return total;
    }

    /** Does the box `b` (in view) touch a hard shape? */
    hitsHard(b) {
        if (!this.hard.length) return false;
        const c = this.cell, gx0 = Math.floor(b.x0 / c), gx1 = Math.floor(b.x1 / c), gy0 = Math.floor(b.y0 / c), gy1 = Math.floor(b.y1 / c);
        for (const h of this.hard) if (h.gx0 <= gx1 && h.gx1 >= gx0 && h.gy0 <= gy1 && h.gy1 >= gy0 && boxHitsShape(b, h.sh)) return true;
        return false;
    }
}

/** Does the segment (x0, y0) → (x1, y1) cross the box { x0, x1, y0, y1 }? (Liang–Barsky, no allocation) */
export function segHitsBox(x0, y0, x1, y1, b) {
    if (Math.max(x0, x1) < b.x0 || Math.min(x0, x1) > b.x1 || Math.max(y0, y1) < b.y0 || Math.min(y0, y1) > b.y1) return false;
    let a0 = 0, a1 = 1;
    const dx = x1 - x0, dy = y1 - y0;
    const clip = (p, q) => {
        if (p === 0) return q >= 0;
        const r = q / p;
        if (p < 0) { if (r > a1) return false; if (r > a0) a0 = r; } else { if (r < a0) return false; if (r < a1) a1 = r; }
        return true;
    };
    return clip(-dx, x0 - b.x0) && clip(dx, b.x1 - x0) && clip(-dy, y0 - b.y0) && clip(dy, b.y1 - y0);
}

/** Segments a drawn curve is checked as: enough that a name box off the curve is off its segments. */
const CURVE_SEGMENTS = 10;

// The always-named also try the four corners round their node.
const CORNERS = [
    (x, y, R, w, h, g) => [x + (R + g) * Math.SQRT1_2, y + (R + g) * Math.SQRT1_2],
    (x, y, R, w, h, g) => [x - (R + g) * Math.SQRT1_2 - w, y + (R + g) * Math.SQRT1_2],
    (x, y, R, w, h, g) => [x + (R + g) * Math.SQRT1_2, y - (R + g) * Math.SQRT1_2 - h],
    (x, y, R, w, h, g) => [x - (R + g) * Math.SQRT1_2 - w, y - (R + g) * Math.SQRT1_2 - h],
];

/**
 * Names round their nodes, the always-named (`strong`) first, then in order. Names never
 * overlap one another: each box, `namePad` px round the text, stays in view and clear of
 * the names already placed and of the controls (`chrome`). A name may sit over nodes, dots
 * and rings (`obstacles`, as inShape), never over a `hard` one (a ringed node), and keeps off
 * the drawn lines (`lines`, [x0, y0, x1, y1] segments) where it can. Of its spots (under its
 * node, else right, left or above; a strong one also the corners) it takes the first clear of
 * lines that covers nothing. Only a strong one may cover a node: it takes the spot clear of
 * lines that covers least (area, r²), else, with every free spot on a line, the lined one
 * that covers least; any other name with no spot clear of nodes and lines is left out, as is
 * one with no spot clear of the other names. A non-strong candidate is also left out at the
 * dissolving edge (rim > 0.5) below `rimNames` zoom, as a collaboration, or past `budget`.
 * Those that `claim` (a selection, its first ring and its shared nodes) place first, by tier,
 * then the rest by tier (0 first). Each box is its tier's `nameSizes` px tall. Candidates:
 * { i, id, x, y, r, name, strong, tier?, claim?, rim?, collab? } with r the node's reach (its ring's,
 * if it has one); `measure(name, tier)`. Returns { i, id, x, y, strong, tier, box, name,
 * covers, onLine }, (x, y) the text's middle on a whole pixel, `covers` true when it sits
 * over a shape and `onLine` when over a line.
 */
export function placeNames(candidates, { W, H, measure, chrome = [], obstacles = [], lines = [], zoom = 1, budget = Infinity, all = false }) {
    const pad = ATLAS.namePad, gap = ATLAS.nameGap;
    const shapes = new ShapeGrid(obstacles, W, H), names = new BoxGrid(), segs = new BoxGrid(48), out = [];
    for (const g of lines) {
        const x0 = Math.min(g[0], g[2]), x1 = Math.max(g[0], g[2]), y0 = Math.min(g[1], g[3]), y1 = Math.max(g[1], g[3]);
        if (x1 < 0 || y1 < 0 || x0 > W || y0 > H) continue;
        segs.add(g, x0, y0, x1, y1);
    }
    const onLine = (b) => segs.cells.size > 0 && segs.some(b.x0, b.y0, b.x1, b.y1, (g) => segHitsBox(g[0], g[1], g[2], g[3], b));
    for (const c of chrome) names.add({ box: c }, c.x0, c.y0, c.x1, c.y1);
    const ordered = [true, false].flatMap((claim) => [0, 1, 2].flatMap((t) => candidates.filter((c) => Boolean(c.claim) === claim && Math.min(2, tierOf(c)) === t)));
    let weak = 0;
    for (const c of ordered) {
        if (!c.strong) {
            if (weak >= budget) continue;
            if (!all && (c.collab || ((c.rim ?? 0) > 0.5 && zoom < ATLAS.rimNames))) continue;
        }
        if (c.x < -200 || c.y < -40 || c.x > W + 200 || c.y > H + 40) continue;
        const tier = tierOf(c), h = ATLAS.nameSizes[Math.min(2, tier)], w = measure(c.name, tier);
        // The best spot off the lines; a strong name keeps its lined spots in case none is.
        let box = null, least = Infinity;
        const lined = [];
        for (const spot of c.strong ? [...SPOTS, ...CORNERS] : SPOTS) {
            const [x0, y0] = spot(c.x, c.y, c.r, w, h, gap);
            const b = { x0: x0 - pad, x1: x0 + w + pad, y0: y0 - pad, y1: y0 + h + pad };
            if (b.x0 < 0 || b.y0 < 0 || b.x1 > W || b.y1 > H) continue;
            if (names.some(b.x0, b.y0, b.x1, b.y1, (it) => overlapping(b, it.box))) continue;
            if (shapes.hitsHard(b)) continue;
            if (onLine(b)) { if (c.strong) lined.push(b); continue; }
            // Only the always-named weigh what they cover; any other name wants a spot that covers nothing.
            const cover = shapes.cover(b, !c.strong);
            if (cover && !c.strong) continue;
            if (cover < least) { box = b; least = cover; }
            if (!cover) break;
        }
        // `clear` (a gathered subgraph's names): crossing a line beats covering a node.
        const over = lined.length > 0 && (!box || (c.clear && least > 0));
        if (over) for (const b of lined) { const cover = shapes.cover(b); if (cover < least) { box = b; least = cover; } }
        if (!box) continue;
        names.add({ box }, box.x0, box.y0, box.x1, box.y1);
        if (!c.strong) weak++;
        out.push({ i: c.i, id: c.id, x: Math.round((box.x0 + box.x1) / 2), y: Math.round((box.y0 + box.y1) / 2), strong: Boolean(c.strong), tier, box, name: c.name, covers: least > 0, onLine: Boolean(over) });
    }
    return out;
}

/** A rounded rectangle's path (no beginPath), for canvases without ctx.roundRect. */
function roundRect(ctx, x, y, w, h, r) {
    const q = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + q, y);
    ctx.arcTo(x + w, y, x + w, y + h, q); ctx.arcTo(x + w, y + h, x, y + h, q);
    ctx.arcTo(x, y + h, x, y, q); ctx.arcTo(x, y, x + w, y, q);
    ctx.closePath();
}

/**
 * What a selected artist's or label's sunflower holds, at most `albumsMax`: its owned albums
 * by owned track count, then its tracks as the
 * payload orders them (most played first), each the size of one track. `show` is Show's
 * choice: Albums off leaves out the albums, Tracks off the tracks.
 */
export function sunflowerAlbums(satellites, show = {}) {
    const albums = show?.album !== false, tracks = show?.track !== false;
    const owned = albums ? (satellites || []).filter((s) => s.type === 'album')
        .sort((a, b) => (b.count || 0) - (a.count || 0) || String(a.name).localeCompare(String(b.name))) : [];
    const own = tracks ? (satellites || []).filter((s) => s.type === 'track').map((s) => ({ ...s, count: 1 })) : [];
    return [...owned, ...own].slice(0, ATLAS.albumsMax);
}

/**
 * How far a selection's sunflower has grown in: a zoom part (from `albumZoom` × 0.8) times a
 * time part (600 ms from the selection). Only the time part asks for more frames; the zoom
 * part follows the camera, which asks for its own.
 */
export function albumGrow({ zoom, now, startedAt, reduced, from = ATLAS.albumZoom * 0.8 }) {
    const byZoom = clamp01((zoom - from) / (from * 0.5));
    const byTime = reduced ? 1 : clamp01((now - startedAt) / 600);
    return { g: byZoom * byTime, growing: byTime < 1 };
}

/** A frame's drawn nodes by id and by atlas index, read through the node array (no map built per frame). */
class ViewIndex {
    constructor(items, ids) { this.items = items; this.ids = ids; this.byIndex = { get: (i) => items[i], has: (i) => Boolean(items[i]) }; }
    get(id) { const n = this.ids.get(id); return n ? this.items[n.i] : undefined; }
    has(id) { return Boolean(this.get(id)); }
}

export class AtlasCanvas {
    // ---- colour ----

    _readColours() {
        const probe = document.createElement('span');
        probe.style.display = 'none';
        this.el('atlas').appendChild(probe);
        const read = (v) => { probe.style.color = `var(${v})`; return parseColour(getComputedStyle(probe).color) || [128, 128, 128]; };
        this.ink = { text: read('--text'), dim: read('--text-dim'), faint: read('--text-faint'), bg: read('--bg-raised'), ground: read('--bg') };
        probe.remove();
        // The nodes' colours follow Night sky (the skin sets it), the nodes and their subgenres alone.
        if (this.atlas && !this._coloursKept()) this._colourNodes();
        this.layer.recolour();
        this._dirty();
    }

    /** Are the nodes' colours already those of this atlas under this sky? */
    _coloursKept() {
        const c = this._colouredFor, atlas = this.atlas;
        return Boolean(c && this.fills && c.nodes === atlas.nodes && c.subgenres === atlas.subgenres && c.night === Boolean(this.night));
    }

    /** Each node's fill, soft and deep colour (CSS hex, nodeHexes), its fill as rgb for what mixes colours, and its quiet colour as rgb. */
    _colourNodes() {
        const night = Boolean(this.night), subs = this.atlas.subgenres;
        this._colouredFor = { nodes: this.atlas.nodes, subgenres: subs, night };
        const looks = nodeLooks(this.atlas);
        this.fills = []; this.softs = []; this.deeps = []; this.colours = []; this.quiets = [];
        // Nodes of one subgenre and share look alike: each look is worked out once.
        const made = new Map();
        for (const n of this.atlas.nodes) {
            const c = looks[n.i], key = `${c.hue}|${c.share}`;
            let done = made.get(key);
            if (!done) made.set(key, done = { css: nodeHexes(c, night), rgb: oklchRgb(nodeOklch(c, night)), quiet: oklchRgb(quietOklch(nodeOklch(c, night), night)) });
            this.fills.push(done.css.fill); this.softs.push(done.css.soft); this.deeps.push(done.css.deep);
            this.colours.push(done.rgb.slice()); this.quiets.push(done.quiet);
        }
        // The fills as 0–1 floats, for the WebGL layer (atlas-gl.js).
        this.fillRgb = new Float32Array(3 * this.fills.length);
        this.fills.forEach((hex, i) => { const c = parseColour(hex) || [128, 128, 128]; this.fillRgb.set([c[0] / 255, c[1] / 255, c[2] / 255], 3 * i); });
        this._inkFavorites();
    }

    /** The favorites' stronger shades by node index, or null while they are not emphasized (favorite-emphasis.js). */
    _inkFavorites() {
        this._favoriteInks = this.atlas && this._favorites ? favoriteInks({ favorites: this._favorites, tracks: this._tracks || [], atlas: this.atlas, looks: nodeLooks(this.atlas), night: Boolean(this.night) }) : null;
    }

    /** The order the rest of the map is named in: heaviest first, the favorites before the others while they are emphasized. */
    _nameOrder() {
        const inks = this._favoriteInks, by = this._byWeight, was = this._nameOrderFor;
        if (!inks || this.focus) return by;
        if (was?.inks !== inks || was.by !== by) this._nameOrderFor = { inks, by, list: [...by.filter((i) => inks.has(i)), ...by.filter((i) => !inks.has(i))] };
        return this._nameOrderFor.list;
    }

    /** How far a pick leads over ☆, 0 to 1: a selection, rows picked in the table, a gig's own or Near a playlist. */
    _pickLeads() { return this.discover && !this.focus && this.layer.playlist ? 1 : this._dimPick ? easeOut(this._dimLevel || 0) : 0; }

    /** Node `i`'s colour `q` of the way (0 to 1) to its quiet one, [r, g, b] 0–255. */
    _quietRgb(i, q) {
        const own = this._favoriteInks?.get(i), a = own?.rgb || this.colours[i], b = own?.quiet || this.quiets[i];
        return [lerp(a[0], b[0], q), lerp(a[1], b[1], q), lerp(a[2], b[2], q)];
    }

    /** What a drawn mark is filled with: its fill, or as quiet as it stands. */
    _paint(it) { return it.quiet > 0 && this.quiets ? rgba(this._quietRgb(it.i, it.quiet)) : this._favoriteInks?.get(it.i)?.css || this.fills[it.i]; }

    /** What a lifted mark deepens to: a favorite keeps its own stronger shade. */
    _deep(i) { return this._favoriteInks?.get(i)?.css || this.deeps[i]; }

    /**
     * The colour a mark not owned takes, [r, g, b]: the owned node's it names (`hueId`), else the first
     * owned node's it is `near`, else the one's nearest its spot. Never a neutral.
     */
    colourNear({ x, y, near = [], hueId = null } = {}) {
        const atlas = this.atlas, fallback = oklchRgb(nodeOklch({ hue: null, share: 1 }, Boolean(this.night)));
        if (!atlas || !this.colours) return fallback;
        const named = hueId ? atlas.byId.get(hueId) : null;
        if (named) return this.colours[named.i];
        for (const id of near || []) { const n = atlas.byId.get(id); if (n && n.type !== 'tag') return this.colours[n.i]; }
        if (!Number.isFinite(x) || !Number.isFinite(y)) return fallback;
        let best = null, bestD = Infinity;
        for (const n of atlas.nodes) {
            if (n.type === 'tag') continue;
            const d = (n.x - x) ** 2 + (n.y - y) ** 2;
            if (d < bestD) { best = n; bestD = d; }
        }
        return best ? this.colours[best.i] : fallback;
    }

    // ---- frame ----

    _frame(now) {
        if (!this.atlas || !this.cam || !this.settle) { this.ctx?.clearRect(0, 0, this.canvas.width, this.canvas.height); this.glLayer?.clear(); return; }
        // The visualizer draws its own frames, through the passes below (atlas-visualizer.js).
        if (this.viz?.on) { this.glLayer?.clear(); this.playingEdge?.place(null); return this.viz.frame(now); }
        // Only the playing ring pulses: redraw the last full frame from its copy, then the ring.
        if (!this._full && this._still && this._lastView) {
            const ctx = this.ctx;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
            ctx.drawImage(this._still, 0, 0);
            ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
            if (this._drawPlaying(ctx, this._lastView, now) && !this.reduced) this._pulse();
            return;
        }
        this._full = false;
        let animating = this._stepMotion(now);
        if (this.settle.frame(now)) animating = true;
        // Marks easing apart (or home) on screen; once there, names and targets are placed again.
        if (this.apart?.step(now, { reduced: this.reduced })) { animating = true; this._apartMoving = true; }
        else if (this._apartMoving) { this._apartMoving = false; this._labels = null; this._domPending = true; }
        if (this._stepDim(now)) animating = true;
        const f = this.focus;
        if (f && !this.reduced && now - f.startedAt < Math.max(ATLAS.selectMs, 600)) animating = true;
        const pulled = this.tug?.pulled;
        if (pulled?.i != null && !pulled.on && now - pulled.at < ATLAS.tugOutMs) animating = true;
        if (this._liftOut) animating = true;
        // A look's lines still growing out from it.
        if (this._lookAt != null && !this.reduced && now - this._lookAt < ATLAS.lineGrowMs + this._lookPlaces() * ATLAS.lineStaggerMs) animating = true;
        const ctx = this.ctx, { W, H } = this;
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        this._ringId = this._ring?.()?.id ?? null;
        this._anchorIds = this._anchorsDrawn() ? new Set((this.homeGraph.anchors || []).map((a) => a.id)) : null;
        let view = this._lastView = this._visible(now); // also the hit-test source between frames
        this._lineSegs = []; // every line drawn this frame, as segments (names keep off them)
        this._linkCurves = []; // the pick's lines, as they are drawn: what a pointer can be on (link-hit.js)
        this._curlCentre = this._ringCentre(view);
        // Past the zoom where the album sunflower shows, the nodes round it make room; back out, they return.
        const albumRoom = view.zoom >= this._albumFrom().room;
        if (albumRoom !== Boolean(this._albumRoom)) {
            this._albumRoom = albumRoom;
            if (this.focus) { this._makeRoom(); animating = true; view = this._lastView = this._visible(now); this._curlCentre = this._ringCentre(view); }
        }
        // Lifted (a selection): the rest of the map (in WebGL below, where there is WebGL), then its lines, then it and its rings on top.
        if (this.glLayer?.ok) this._drawNodesGl(view); else this._drawNodes(ctx, view, false);
        this._drawWeb(ctx, view);
        this._drawRings(ctx, view, now);
        this._drawLookLines(ctx, view, now);
        this._drawHoverLines(ctx, view);
        this._drawPulled(ctx, view, now);
        this._drawNodes(ctx, view, true);
        this._drawHome(ctx, view);
        this._drawSelection(ctx, view, now);
        this._drawLinkEnds(ctx, view);
        if (this.discover) this.layer.draw(ctx, view);
        this._areasNow(view);
        this._drawNames(ctx, view);
        this._drawAreas(ctx, view);
        this._keepStill();
        const ringing = this._drawPlaying(ctx, view, now);
        this._placeEdge(view);
        this._placeLinkCard?.();
        // At rest, marks in view still overlapping get their space at this zoom (atlas-room.js).
        if (this._apartDue && !animating && !this._busy?.()) { this._apartDue = false; if (this._aimApart(view)) animating = true; }
        // The keyboard layer is read from a still frame: mid-fade, new ring nodes may not be in it yet.
        if (this._domPending && !animating && !this._busy()) { this._domPending = false; this._buildDom(view); }
        if (animating) this._dirty();
        else if (ringing && !this.reduced) this._pulse();
    }

    /** While the ring pulses, a copy of the frame under it, so a pulse redraws the ring alone. */
    _keepStill() {
        if (this.reduced || !this._ring()) { this._still = null; return; }
        const { width, height } = this.canvas;
        if (!this._still || this._still.width !== width || this._still.height !== height) {
            this._still = document.createElement('canvas');
            this._still.width = width; this._still.height = height;
        }
        const s = this._still.getContext('2d');
        s.setTransform(1, 0, 0, 1, 0, 0);
        s.clearRect(0, 0, width, height);
        s.drawImage(this.canvas, 0, 0);
    }

    /** The playing artist's quiet ring: 1 px in its colour, pulsing (still under reduced motion). True when drawn. */
    _drawPlaying(ctx, view, now) {
        const ring = this._ring(), it = ring && view.byId.get(ring.id);
        if (!it) return false;
        const C = ATLAS, t = ((now % C.playingPulseMs) / C.playingPulseMs) * Math.PI * 2;
        const alpha = this.reduced ? C.playingAlphaStill : C.playingAlphaMin + (C.playingAlphaMax - C.playingAlphaMin) * (0.5 - 0.5 * Math.cos(t));
        ctx.globalAlpha = 1;
        ctx.strokeStyle = rgba(this.colours[it.i], alpha); ctx.lineWidth = C.playingRingWidth;
        ctx.beginPath(); ctx.arc(it.sx, it.sy, it.r + C.playingRingGap, 0, Math.PI * 2); ctx.stroke();
        return true;
    }

    /** The playing track's arrow at the map's edge while its node is off screen (playing-mark.js). */
    _placeEdge(view) {
        const edge = this.playingEdge;
        if (!edge) return;
        const ring = this._ring?.(), n = ring && !view.byId.get(ring.id) ? this.atlas.byId.get(ring.id) : null;
        const on = Boolean(n && this.shows(n.type) && this.settle.live[n.i]);
        const inset = this._panelInset?.() || {};
        const spot = on ? edgeSpot({ p: view.at(n), W: this.W, H: this.H, inset: { top: ATLAS.fitInsetTop, right: inset.right, bottom: inset.bottom } }) : null;
        edge.place(spot, spot ? this.fills?.[n.i] || null : null);
    }

    /** The dim eases in over `selectMs` when a selection or lit set picks nodes out, and back out when it clears. True while easing. */
    _stepDim(now) {
        // The scope dims nothing: what it leaves out is not drawn at all.
        const keep = this._keep?.scope ? null : this._keep;
        const target = keep ? 1 : 0, level = this._dimLevel || 0;
        // A selection fades the rest a little (liftFade); rows picked in the table and Discover's home dim it (dim).
        if (keep) { this._dimKeep = keep; this._dimTo = this.focus ? ATLAS.liftFade : ATLAS.dim; this._dimLift = Boolean(this.focus); this._dimPick = Boolean(this.focus || this.rowsLit || this.gig); }
        if (level === target) { this._dimAt = null; if (!level) this._dimKeep = null; return false; }
        const dt = this._dimAt == null ? 16 : Math.max(0, now - this._dimAt);
        this._dimAt = now;
        const step = this.reduced ? 1 : dt / ATLAS.selectMs;
        this._dimLevel = target > level ? Math.min(target, level + step) : Math.max(target, level - step);
        if (!this._dimLevel) this._dimKeep = null;
        return this._dimLevel !== target;
    }

    /** How far the map has gone quiet round a pick, 0 to 1: eases in with it, and back out once it is cleared. */
    _pickedT() { return this._dimLift ? easeOut(this._dimLevel || 0) : 0; }

    /**
     * How far the lift has come: the selection's rings (`set`) over `selectMs` from the
     * selection, and what a cleared or replaced selection lifted (`out`) easing back down.
     */
    _lift(now) {
        const f = this.focus, rows = !f && this.rowsLit ? this._rowsLifted() : null;
        // What the centre holds lifts with its members.
        const set = f && this.ring ? this._near?.set || this.ring.set : rows;
        const t = rows ? 1 : set ? easeOut(this._selT(now)) : 0, o = this._liftOut;
        let outT = 0;
        if (o) {
            outT = this.reduced ? 0 : o.from * (1 - easeOut(clamp01((now - o.at) / ATLAS.selectMs)));
            if (outT <= 0) this._liftOut = null;
        }
        return { set, shared: set && !rows ? this.ring.shared : null, t, out: outT > 0 ? o.set : null, outShared: outT > 0 ? o.shared : null, outT };
    }

    /** Rows picked in the table (several): their nodes lift as a selection's do, with no neighbours. */
    _rowsLifted() {
        if (this._rowsLiftFor !== this.rowsLit || this._rowsLiftAtlas !== this.atlas) {
            this._rowsLiftFor = this.rowsLit; this._rowsLiftAtlas = this.atlas;
            const out = new Set();
            for (const id of this.rowsLit || []) { const n = this.atlas?.byId.get(id); if (n) out.add(n.i); }
            this._rowsLiftSet = out;
        }
        return this._rowsLiftSet;
    }

    /** A selection is cleared or replaced: what it lifted eases back down. */
    _lowerLift(now = performance.now()) {
        if (!this.focus || !this.ring) return;
        const set = this._near?.set || this.ring.set, from = Math.max(easeOut(this._selT(now)), this._liftOut?.set === set ? this._liftOut.from : 0);
        this._liftOut = from > 0 ? { set, shared: this.ring.shared, from, at: now } : null;
    }

    /** A node's room while it makes room (map units): lifted in a selection's rings (a shared node one step larger), else its step room. */
    _roomR(i) {
        if (this.focus && this.ring?.set.has(i)) { const n = this.atlas.nodes[i]; return liftedRoom(n.weight, n.type, this._refK()) * (this.ring.shared?.has(i) ? ATLAS.sharedScale : 1); }
        return this._mapR(i);
    }

    /** A node's on-screen radius at this zoom, before its grow-in scale (as `_visible` draws it). */
    _radiusOf(i, zoom = this.cam.k / this.mapK) {
        const n = this.atlas.nodes[i];
        return Math.max(this._markSizes()[i] * (this.mapK / this._refK()) * ATLAS.markScale * zoomGrow(zoom, ATLAS, this._clearZoom()), markFloor(zoom, ATLAS, this._spaced())) * kindScale(n.type, zoom);
    }

    /** Each node's mark size at the reference view (sizePx, its ratio to one track raised to markContrast), once per atlas. */
    _markSizes() {
        if (this._marksOf !== this.atlas) {
            this._marksOf = this.atlas;
            const one = sizePx(1), c = ATLAS.markContrast;
            this._marks = Float64Array.from(this.atlas.nodes, (n) => (c === 1 ? sizePx(n.weight) : one * (sizePx(n.weight) / one) ** c));
        }
        return this._marks;
    }

    /** The largest mark size (`_markSizes`), once per atlas. */
    _markMax() {
        const marks = this._markSizes();
        if (this._markMaxOf !== marks) {
            this._markMaxOf = marks;
            this._markMaxV = marks.reduce((m, x) => Math.max(m, x), 0);
        }
        return this._markMaxV;
    }

    /** px per map unit at the reference view: what node sizes and rooms are measured against. */
    _refK() { return this.atlas?.refK || this.mapK || 1; }

    /** The zoom from which the layout's nodes are clear of one another (at least closeFrom); none while it is being worked out. */
    _clearZoom() {
        return this._layoutZoom > 0 && !this._spreading ? Math.max(ATLAS.closeFrom, this._layoutZoom) : Infinity;
    }

    /**
     * Each node's gap (thinGaps) between their map spots, kept until the map, what is in scope or New
     * changes (the layout for the kinds shown moves a node little beside a gap). Kinds
     * hidden by Show keep their place in line, but tracks, there being so many, only while shown.
     */
    _thinGaps() {
        const fresh = this._newIds || null, scope = this.scope?.() || null, tracks = this.shows('track'), w = this._thinWas;
        if (!this._thin || w.fresh !== fresh || w.atlas !== this.atlas || w.scope !== scope || w.tracks !== tracks) {
            const nodes = this.atlas.nodes;
            this._thin = thinGaps(nodes, (i) => [nodes[i].x, nodes[i].y],
                { fresh, within: (n) => (tracks || n.type !== 'track') && (!scope || scope.has(n.id)) });
            this._thinWas = { fresh, atlas: this.atlas, scope, tracks };
        }
        return this._thin;
    }

    /** Does the density keep marks apart? Then a phone's stand at their larger floor (markFloor). */
    _spaced() { return (this.density || DENSITY) < DENSITIES; }

    /** How far apart marks stand at this zoom, px: the chosen gap from far out, easing off to nothing close in. */
    _thinPx(zoom, step = this.density || DENSITY) { return densityPx(ATLAS.thinPx, step, smooth((ATLAS.thinTo - zoom) / (ATLAS.thinTo - ATLAS.thinFrom))); }

    /** What is drawn however far out: the lit set, the look and the hovered node with their lines' ends, the playing node and anchors. */
    _thinKeeps(keep) {
        const out = new Set(keep || []), look = this._lookIndex(), add = (id) => { const n = id == null ? null : this.atlas.byId.get(id); if (n) out.add(n.i); };
        for (const i of this.ring?.set || []) out.add(i);
        if (this.discover) for (const i of this.layer.hosts || []) out.add(i);
        if (look != null) { out.add(look); for (const [j] of this._lookNeighbours()) out.add(j); }
        if (this.hover?.kind === 'node' && this.hover.n) { out.add(this.hover.n.i); for (const [j] of this._linksShown(this.hover.n.i)) out.add(j); }
        add(this._ringId); add(this.focus?.id); add(this._holder());
        for (const id of this._anchorIds || []) add(id);
        return out;
    }

    /** Zoomed out, the map is a sky: tracks small faint specks, albums a little smaller (atlas-look.js). */
    _kindScale(type, zoom) { return kindScale(type, zoom); }
    _kindInk(type, zoom) { return kindInk(type, zoom); }

    /**
     * Aim the marks in view apart where they still overlap; the selection and its lifted rings stay
     * put. Past ATLAS.apartInViewMax marks in view (a whole map of every node) none move. True when
     * any target moved.
     */
    _aimApart(view) {
        if (!this.apart) return false;
        const f = this.focus?.id, items = [];
        if (view.list.length <= ATLAS.apartInViewMax) {
            for (const it of view.list) if (it.scale > 0.5 && Number.isFinite(it.bx) && Number.isFinite(it.by)) items.push({ i: it.i, sx: it.bx, sy: it.by, r: it.r, pinned: it.lift > 0 || it.id === f });
        }
        return this.apart.aim(items);
    }

    /**
     * Every shown node in view with its screen position, radius and alpha (grow-in, the dissolving
     * edge), how quiet it is (`quiet`, 0 to 1: what a selection or a lit set leaves out, and
     * Discover's collection, smaller, fainter and in its quiet colour), and how lifted it is (`lift`, 0 to 1: larger, full strength, deeper; a
     * shared node one step larger again).
     */
    _visible(now = performance.now()) {
        const { cam, W, H, atlas, settle } = this;
        const zoom = cam.k / this.mapK, nodes = atlas.nodes;
        const keep = this._dimKeep, dimLevel = easeOut(this._dimLevel || 0), dimBy = keep ? lerp(1, this._dimTo ?? ATLAS.dim, dimLevel) : 1;
        const lift = this._lift(now), grow = ATLAS.liftScale - 1, shared = ATLAS.sharedScale - 1;
        const marks = this._markSizes(), apart = this.apart;
        // Every node is gone through each frame: each kind's size and ink are worked out once, not per node.
        const kindS = {}, kindI = {};
        // The phone's floor (markMinPx), then a track or album's speck share, so zoomed out it is still a sky; lifted, it takes its full size.
        const base = (this.mapK / this._refK()) * ATLAS.markScale * zoomGrow(zoom, ATLAS, this._clearZoom()), minPx = markFloor(zoom, ATLAS, this._spaced());
        let most = 1;
        for (const t of ['artist', 'album', 'label', 'tag', 'track']) { kindS[t] = this._kindScale(t, zoom); kindI[t] = this._kindInk(t, zoom); most = Math.max(most, kindS[t]); }
        // No node is drawn larger than rMax: one farther off screen than it is left out before anything else is worked out.
        const rMax = Math.max(this._markMax() * base, minPx) * most * Math.max(1, 1 + grow) * Math.max(1, 1 + shared) + 1;
        const ox = W / 2 - cam.cx * cam.k, oy = H / 2 - cam.cy * cam.k;
        const showKind = new Map(), rim = atlas.rim, newIds = this._newIds, lostIds = this._lostNodes?.() || null;
        const xs = settle.x, ys = settle.y, live = settle.live, scales = settle.scale, lifting = Boolean(lift.set || lift.out), discover = this.discover;
        const list = [], byIndex = new Array(nodes.length);
        // Only marks standing far enough apart are drawn (atlas-thin.js); a small map is whole.
        const thin = this._thinGaps(), px = this._thinPx(zoom);
        const thinned = px > 0 && (thin.n > ATLAS.thinWhole || (this.density || DENSITY) < STANDING), kept = thinned ? this._thinKeeps(keep) : null;
        // Extra marks above step five don't add background lines.
        const standPx = this._thinPx(zoom, STANDING), standing = standPx > px && thin.n > ATLAS.thinWhole;
        const dimmed = clamp01((1 - dimBy) / (1 - ATLAS.liftFade));
        // ☆ on: what is not a favorite steps back in ink alone, until a pick leads.
        const stars = this._favoriteInks, picked = this._pickLeads(), night = Boolean(this.night);
        for (const i of this._drawOrder) {
            if (!live[i]) continue;
            const scale = scales[i];
            if (scale <= 0.01) continue;
            const sx = xs[i] * cam.k + ox, sy = ys[i] * cam.k + oy;
            if (sx < -rMax - 40 || sy < -rMax - 40 || sx > W + rMax + 40 || sy > H + rMax + 40) continue;
            const some = !thinned || kept.has(i) || lift.out?.has(i) ? 1 : thinShare(thin.gap[i], cam.k, px);
            if (some <= 0) continue;
            const n = nodes[i];
            let on = showKind.get(n.type);
            if (on === undefined) showKind.set(n.type, on = this.shows(n.type));
            if (!on) continue;
            const L = lifting ? Math.max(lift.set?.has(i) ? lift.t : 0, lift.out?.has(i) ? lift.outT : 0) : 0;
            const Ls = L ? Math.max(lift.shared?.has(i) ? lift.t : 0, lift.outShared?.has(i) ? lift.outT : 0) : 0;
            const ks = kindS[n.type] ?? this._kindScale(n.type, zoom);
            let r = Math.max(marks[i] * base, minPx) * (L ? lerp(ks, 1, L) : ks) * (1 + grow * L) * (1 + shared * Ls);
            if (n.type === 'tag') r = Math.min(r, ATLAS.tagMax);
            const faded = Boolean(keep && !keep.has(i));
            // Out of the pick: quieter by size, lightness and alpha, its hue kept. Lifted, not at all.
            const back = (discover ? clamp01((1 - this.layer.alphaFor(n.id)) / (1 - ATLAS.discoverDim)) : faded ? dimmed : 0) * (1 - L), dull = stars ? favoriteQuiet(back, { favorite: stars.has(i), picked, lift: L, night }) : back;
            r *= scale * lerp(1, ATLAS.quietScale, back);
            if (sx < -r - 40 || sy < -r - 40 || sx > W + r + 40 || sy > H + r + 40) continue;
            let alpha = ATLAS.markAlpha * Math.min(1, scale * 1.3) * (zoom < ATLAS.rimGone ? rimAlpha(rim[i], Math.max(1, zoom)) : 1) * (kindI[n.type] ?? this._kindInk(n.type, zoom)) * some * lerp(1, ATLAS.quietAlpha, dull);
            // Lifted: full strength, the dissolving edge gone.
            if (L > 0) alpha = lerp(alpha, Math.min(1, scale * 1.3), L);
            // Nothing of it can be played here: quieter, as in the table.
            const quiet = lostIds?.has(n.id) ? Math.max(dull, ATLAS.lostQuiet) : dull;
            // sx, sy: where it is drawn, its offset on screen added (atlas-room.js); bx, by: its own spot. `some`: how much of it shows.
            const item = { n, i, id: n.id, type: n.type, name: n.name, weight: n.weight, sx: sx + (apart ? apart.ox[i] : 0), sy: sy + (apart ? apart.oy[i] : 0), bx: sx, by: sy, r, alpha, quiet, scale, some, stand: standing ? thinShare(thin.gap[i], cam.k, standPx) : some, lift: L, shared: Ls > 0, faded, hollow: n.type === 'track' && Boolean(newIds?.has(n.id)) };
            list.push(item); byIndex[i] = item;
        }
        const byId = new ViewIndex(byIndex, atlas.byId);
        const at = (n) => { const on = settle.live[n.i]; return toScreen(cam, W, H, on ? xs[n.i] : n.x, on ? ys[n.i] : n.y); };
        const focusScreen = this._focusScreen(byId, at, zoom, lift.t);
        return { list, byId, byIndex: byId.byIndex, zoom, at, focusScreen, parentScreen: focusScreen, dimBy, lift, picked };
    }

    /**
     * Where the selection is drawn: its node; an album or track with no node here as a soft dot beside
     * what holds it (wherever that is, in view or not); anything else not on the atlas at its placed
     * spot. Null for a pick of a kind Show has off: what holds it stands out instead (_holder).
     */
    _focusScreen(byId, at, zoom, lift = 0) {
        const f = this.focus;
        if (!f?.pos || !this.shows(f.type)) return null;
        const own = byId.get(f.id);
        if (own) return { x: own.sx, y: own.sy, r: own.r, item: own };
        const spot = this._softSpot('now');
        if (spot) {
            // Up and right of the artist, a map distance away (_softDistance), so the room made for it holds at any zoom; lifted like its rings.
            const r = screenRadius(1, { fitK: this.mapK, refK: this._refK(), zoom, clear: this._clearZoom() }) * (1 + (ATLAS.liftScale - 1) * lift);
            const p = at({ i: -1, x: spot.x, y: spot.y });
            return { x: p.x, y: p.y, r, soft: true, host: { i: spot.host }, lift };
        }
        const p = at({ i: -1, x: f.pos.x, y: f.pos.y });
        return { x: p.x, y: p.y, r: 4, soft: !f.outside };
    }

    /**
     * The middle of the shown subgraph on screen (the selection and its shown ring nodes, in view
     * or not), which every arc bends away from; null with no selection.
     */
    _ringCentre(view) {
        const f = this.focus, s = this.settle, fs = view.focusScreen;
        if (!f || !this.ring || !s) return null;
        let x = 0, y = 0, k = 0;
        for (const i of this.ring.set) {
            if (!s.live[i]) continue;
            const p = view.at(this.atlas.nodes[i]);
            x += p.x; y += p.y; k++;
        }
        if (fs && !fs.item) { x += fs.x; y += fs.y; k++; }
        return k ? [x / k, y / k] : null;
    }

    /**
     * Where an arc meets a node: its id, screen spot and drawn shape ({ id, x, y, r, label, ring },
     * inShape), the selection with its ring; not drawn, where it would be, with no shape.
     * Index -1 is an off-atlas selection.
     */
    _endOf(view, i) {
        const f = this.focus, ring = ATLAS.selectRing + 0.5;
        if (i === -1) {
            const fs = view.focusScreen;
            if (!fs) return null;
            // An outside focus in Discover is drawn by the layer, as a larger outline with its ring.
            const outline = f?.outside && this.discover ? this.layer.screen.find((s) => s.focus) : null;
            if (outline) return { id: f.id, x: fs.x, y: fs.y, r: outline.r + 0.5, ring: ATLAS.selectRing };
            return { id: f?.id, x: fs.x, y: fs.y, r: fs.r, ring };
        }
        const it = view.byIndex.get(i), n = this.atlas.nodes[i];
        if (!it) return { id: n.id, ...view.at(n), r: 0 };
        return { id: it.id, x: it.sx, y: it.sy, r: it.r, label: it.type === 'label', ring: this._ringOf(it) };
    }

    /**
     * How far past a drawn node's edge a ring round it reaches, px (its outer edge), or 0:
     * the selection's, the peeked node's, the playing artist's, a Favorites home anchor's.
     */
    _ringOf(it) { return this._ringsOf()(it); }

    /** `_ringOf` with what it reads looked up once, for a pass over every drawn node. */
    _ringsOf() {
        const focus = this.focus, look = this.peek ? this._lookIndex() : undefined, playing = this._ringId, anchors = this._anchorIds;
        return (it) => {
            if (focus && it.id === focus.id) return ATLAS.selectRing + 0.5;
            if (look !== undefined && it.i === look) return ATLAS.selectRing + ATLAS.peekRingWidth / 2;
            if (it.id === playing) return ATLAS.playingRingGap + ATLAS.playingRingWidth / 2;
            if (anchors?.has(it.id)) return ATLAS.anchorRing + 0.5;
            return 0;
        };
    }

    /**
     * A link's cubic arc, with its own curl (curveOf: its ends' ids, bending away from the
     * subgraph's middle), from edge to edge (arcSpan), drawn out from `a` to `t` of its length
     * (eased; `even`: as given). Returns where the drawn piece ends, [x, y], or null when none is drawn.
     * Without `trace` names may sit over it. `link` ({ id, strength }): a line a pointer can be on.
     */
    _curl(ctx, a, b, t, { width, alpha, css, dashed = false, even = false, trace = true, link = null }) {
        if (t <= 0.01 || !a || !b) return null;
        const span = arcSpan(a, b, { curve: { centre: this._curlCentre, ...linkHashes(a.id, b.id) } });
        if (!span) return null;
        const Q = subCurve(a, span, b, span.t0, span.t0 + (span.t1 - span.t0) * (even ? Math.min(1, t) : easeOut(Math.min(1, t))));
        if (link) this._linkCurves?.push({ ...link, q: Q });
        const fade = Math.min(1, t * 1.5);
        ctx.setLineDash(Array.isArray(dashed) ? dashed : dashed ? [3, 4] : []);
        ctx.beginPath(); ctx.moveTo(Q[0], Q[1]);
        ctx.bezierCurveTo(Q[2], Q[3], Q[4], Q[5], Q[6], Q[7]);
        ctx.globalAlpha = alpha * fade;
        ctx.strokeStyle = css; ctx.lineWidth = width;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
        // The drawn piece, as short segments, so names can keep off it (`trace`).
        if (this._lineSegs && trace) {
            let px = Q[0], py = Q[1];
            for (let k = 1; k <= CURVE_SEGMENTS; k++) {
                const s = k / CURVE_SEGMENTS, x = cubicAt(Q[0], Q[2], Q[4], Q[6], s), y = cubicAt(Q[1], Q[3], Q[5], Q[7], s);
                this._lineSegs.push([px, py, x, y]); px = x; py = y;
            }
        }
        return [Q[6], Q[7]];
    }

    /** An arc between two screen points in rgb colours (Discover's outlines draw theirs with it). */
    _arc(ctx, a, b, _key, { t = 1, width = 1, alpha = 0.5, cb, dashed = false } = {}) {
        this._curl(ctx, a, b, t, { width, alpha, css: rgba(cb || this.ink.dim, 1), dashed });
    }

    /** How far the selection's arcs and dim have come, 0 to 1. */
    _selT(now) {
        const f = this.focus;
        return !f ? 0 : this.reduced ? 1 : clamp01((now - f.startedAt) / ATLAS.selectMs);
    }

    /** The whole map's faint lines for the kinds, scope and connections shown (overview-links.js): worked out once per choice, never on the way. */
    _webNow() {
        const atlas = this.atlas, scope = this.scope?.() || null, kinds = [...this._shownKinds()].sort().join('+'), layers = this._webLayers(), on = layers ? [...layers].join() : '', w = this._webFor;
        if (w && w.atlas === atlas && w.scope === scope && w.kinds === kinds && w.on === on && w.recorded === this._recordedLinks) return this._web;
        this._webFor = { atlas, scope, kinds, on, recorded: this._recordedLinks };
        return (this._web = overviewLinks(atlas, { recorded: this._recordedLinks || [], layers, drawn: (n) => this.shows(n.type) && (!scope || scope.has(n.id)) }));
    }

    /**
     * The faint lines under everything: one stroke for all whose two ends are drawn. A pick's own lines are the only ones: these ease out.
     * A connection pointed at in map settings brings its own forward, as its own line.
     * `_webDrawn` is how many the last frame drew (read by scripts/perf).
     */
    _drawWeb(ctx, view) {
        this._webDrawn = 0;
        if ((this.discover && this.focus) || this.viz?.on || !this._shownKinds || !drawsLinks(this.show)) return;
        const alpha = ATLAS.webAlpha * (1 - this._pickedT()) * (this.webInk ?? 1) * Math.min(this.discover ? ATLAS.discoverRestWeb : 1, this._favoriteInks ? ATLAS.favoritesRestWeb : 1);
        if (alpha <= 0.005) return;
        const web = this._webNow(), at = view.byIndex, point = this.focus ? null : this._previewLayer, g = point ? WEB_GROUPS.indexOf(point) : -1;
        this._webDrawn = this._strokeWeb(ctx, web, at, -1, { alpha: g >= 0 ? alpha * 0.5 : alpha, width: ATLAS.webWidth });
        if (g >= 0) this._strokeWeb(ctx, web, at, g, { alpha: 0.6, width: 1.1, dash: dashOf(point, 1.1) });
        ctx.globalAlpha = 1;
    }

    _strokeWeb(ctx, { a, b, group }, at, only, { alpha, width, dash = [] }) {
        ctx.globalAlpha = alpha; ctx.lineWidth = width; ctx.strokeStyle = rgba(this.ink.text, 1);
        ctx.lineCap = 'round';
        ctx.setLineDash(dash);
        ctx.beginPath();
        let drawn = 0;
        for (let n = 0; n < a.length; n++) {
            if (only >= 0 && group[n] !== only) continue;
            const p = at.get(a[n]), q = p && at.get(b[n]);
            if (!q || (p.stand ?? p.some) < 0.5 || (q.stand ?? q.some) < 0.5) continue;
            ctx.moveTo(p.sx, p.sy); ctx.lineTo(q.sx, q.sy); drawn++;
        }
        ctx.stroke();
        ctx.setLineDash([]);
        return drawn;
    }

    /**
     * The selection's lines, over the rest of the map and under its lifted marks: one from the selection to each
     * member, in the member's deep colour, as its connection's own line (connection-lines.js),
     * thicker the stronger it is; none among the members, but while one is hovered or looked at, its links to them. Names keep off the lines from the centre only.
     * The visualizer draws those alone.
     */
    _drawRings(ctx, view, now) {
        const ring = this.ring;
        // Show › Links off: the marks alone. The visualizer rides the lines whatever it says.
        if (!this.focus || !ring || (!this.viz?.on && !drawsLinks(this.show))) return;
        const t = this._selT(now), [w0, w1] = ATLAS.ringLineWidth, [a0, a1] = ATLAS.ringLineAlpha, viz = Boolean(this.viz?.on);
        const on = (i) => i === -1 || (this.settle.live[i] && this.shows(this.atlas.nodes[i].type));
        const grown = (i) => (i === -1 ? 1 : Math.min(1, this.settle.scale[i] * 1.5));
        const since = now - this.focus.startedAt, hovered = this.hover?.kind === 'node' ? this.hover.n?.i : null;
        ctx.lineCap = 'round';
        // The lines grow out from the centre strongest first.
        const ranks = this._firstRingRanks(ring);
        for (const [from, to, d] of ring.edges) {
            if (!(ringLineShown(d, viz)) || !this.settle.live[to]) continue;
            // In the visualizer a line fades back off the branch in view, and light runs along the ones on it.
            const look = viz ? this.viz.lineLook(from, to) : null;
            const a = this._endOf(view, from), b = this._endOf(view, to);
            if (!a || !b) continue;
            if (look) {
                const width = d === 0 ? w0 : w1;
                this._curl(ctx, a, b, t * grown(to), { width, alpha: (d === 0 ? a0 : a1) * look.fade, css: this.deeps[to] });
                if (look.glow > 0) this.viz.drawGlow(ctx, look, a, b, { width, css: this.fills[to] });
                continue;
            }
            const record = ring.of?.get(to), line = this._memberLine(record), id = this.atlas.nodes[to].id;
            const lit = hovered === to || this._isLit(id);
            this._curl(ctx, a, b, lineGrowth(since, ranks.get(to) ?? 0, this.reduced) * grown(to),
                { width: line.width + (lit ? 0.8 : 0), alpha: lit ? 1 : line.alpha, css: this.deeps[to], dashed: line.dash, link: { id, strength: record?.strength || 0 } });
        }
        if (viz) return;
        const own = this.atlas.byId.get(this.focus.id)?.i;
        const forward = new Set([hovered, this._lookIndex()]);
        for (const h of forward) {
            if (h == null || h === own || !on(h)) continue;
            const links = (this.atlas.linksAll?.get(h) || []).filter(([j]) => j !== h && j !== own && ring.set.has(j) && on(j));
            const top = Math.max(0, ...links.map(([, score]) => score));
            for (const [j, score] of links) {
                const line = strengthLine(score, top);
                this._curl(ctx, this._endOf(view, h), this._endOf(view, j), grown(j),
                    { width: line.width, alpha: line.alpha, css: this.deeps[j], even: true, trace: false });
            }
        }
    }

    /** Is the pick's line to `id` the one pointed at, or the one whose summary is up? */
    _isLit(id) { return id === this._litLink || Boolean(this.linkCard?.open && this.linkCard.id === id); }

    /** The far end of a lit line: a thin ring, as the pick has. */
    _drawLinkEnds(ctx, view) {
        if (!this.focus || !drawsLinks(this.show)) return;
        ctx.globalAlpha = 1; ctx.strokeStyle = rgba(this.ink.dim, 1); ctx.lineWidth = 1;
        for (const id of new Set([this._litLink, this.linkCard?.open ? this.linkCard.id : null])) {
            const it = id && this._linkCurves.some((c) => c.id === id) ? view.byId.get(id) : null;
            if (it) { ctx.beginPath(); ctx.arc(it.sx, it.sy, it.r + ATLAS.selectRing, 0, Math.PI * 2); ctx.stroke(); }
        }
    }

    /** A member's line from its record (explore/results.js): as heavy as its connection is strong, in that connection's dashes. */
    _memberLine(record) {
        const s = clamp01(record?.strength ?? 0.5), [w0, w1] = ATLAS.memberWidth, [a0, a1] = ATLAS.memberAlpha, width = lerp(w0, w1, s);
        return { width, alpha: lerp(a0, a1, s), dash: dashOf(record?.group, width) };
    }

    /** Pulling a node: faint arcs to the links it tugs, fading in, then out after letting go (deep over a lifted map). */
    _drawPulled(ctx, view, now) {
        const p = this.tug?.pulled;
        if (p?.i == null || (this.focus && this.atlas.byId.get(this.focus.id)?.i === p.i)) return;
        const g = p.on ? clamp01((now - p.at) / ATLAS.tugInMs) : 1 - clamp01((now - p.at) / ATLAS.tugOutMs);
        if (g <= 0) return;
        const lifted = Boolean(this.focus);
        ctx.lineCap = 'round';
        for (const [j] of p.links) this._curl(ctx, this._endOf(view, p.i), this._endOf(view, j), 1, { width: 1, alpha: 0.6 * g, css: lifted ? this.deeps[j] : this.fills[j] });
    }

    /**
     * Artists are circles, tags diamonds (about a circle's area), labels lower-left right
     * triangles, albums rounded squares and tracks small discs, the core of their far disc
     * (Show's shapes): the path alone.
     */
    _path(ctx, type, x, y, r) {
        ctx.beginPath();
        if (type === 'label') { const s = r * 0.9; ctx.moveTo(x - s, y - s); ctx.lineTo(x - s, y + s); ctx.lineTo(x + s, y + s); ctx.closePath(); }
        else if (type === 'tag') { const d = r * 1.2; ctx.moveTo(x, y - d); ctx.lineTo(x + d, y); ctx.lineTo(x, y + d); ctx.lineTo(x - d, y); ctx.closePath(); }
        else if (type === 'album') { const s = r * 0.88; roundRect(ctx, x - s, y - s, 2 * s, 2 * s, s * 0.35); }
        else if (type === 'track') ctx.arc(x, y, Math.max(ATLAS.trackCoreMin, ATLAS.trackCore * r), 0, Math.PI * 2);
        else ctx.arc(x, y, r, 0, Math.PI * 2);
    }

    _shape(ctx, type, x, y, r) { this._path(ctx, type, x, y, r); ctx.fill(); }

    /**
     * The nodes, the lifted ones (`lifted`) or the rest. A lifted node is in focus: crisp, at full
     * ink, its colour easing to the deep one. The rest are in depth
     * (`depthOf`, as atlas-gl.js draws them, cheaply: a track a faint flat disc as wide as the
     * middle of its soft edge). A New track (`hollow`) is its ring alone, in its colour,
     * `hollowWidth(r)` px wide inside its edge.
     */
    _drawNodes(ctx, view, lifted = false) {
        const night = Boolean(this.night);
        ctx.lineJoin = 'round';
        for (const it of view.list) {
            if ((it.lift > 0) !== lifted) continue;
            ctx.globalAlpha = it.alpha;
            if (it.hollow) {
                const w = hollowWidth(it.r);
                this._path(ctx, it.type, it.sx, it.sy, Math.max(0.5, it.r - w / 2));
                ctx.lineWidth = w;
                ctx.strokeStyle = this._paint(it);
                ctx.stroke();
                if (lifted) { ctx.globalAlpha = it.alpha * it.lift * (1 - it.quiet); ctx.strokeStyle = this._deep(it.i); ctx.stroke(); }
                continue;
            }
            if (!lifted) {
                const depth = depthOf(it.type, it.r, { night });
                ctx.globalAlpha = it.alpha * depth.ink;
                ctx.fillStyle = this._paint(it);
                if (depth.R) { ctx.beginPath(); ctx.arc(it.sx, it.sy, depth.R - depth.soft / 2, 0, Math.PI * 2); }
                else this._path(ctx, it.type, it.sx, it.sy, it.r);
                ctx.fill();
                continue;
            }
            this._path(ctx, it.type, it.sx, it.sy, it.r);
            ctx.fillStyle = this._paint(it);
            ctx.fill();
            ctx.globalAlpha = it.alpha * it.lift * (1 - it.quiet); ctx.fillStyle = this._deep(it.i); ctx.fill();
        }
        ctx.globalAlpha = 1;
    }

    /**
     * The nodes not lifted, in one WebGL batch under the 2D canvas, in the order `_drawNodes`
     * draws them; with a selection, what it leaves out loses its soft edges as the lift eases in.
     */
    _drawNodesGl(view) {
        const layer = this.glLayer, data = layer.reserve(view.list.length), rgb = this.fillRgb;
        let n = 0;
        for (const it of view.list) {
            if (it.lift > 0) continue;
            const o = n * STRIDE, c = 3 * it.i;
            data[o] = it.sx; data[o + 1] = it.sy; data[o + 2] = it.r; data[o + 3] = (SHAPE[it.type] ?? 0) + (it.hollow ? HOLLOW : 0) + (it.faded ? FADED : 0);
            if (it.quiet > 0 && this.quiets) { const own = this._favoriteInks?.get(it.i), from = own?.rgb || this.colours[it.i], to = own?.quiet || this.quiets[it.i]; for (let k = 0; k < 3; k++) data[o + 4 + k] = lerp(from[k], to[k], it.quiet) / 255; }
            else if (this._favoriteInks?.has(it.i)) { const own = this._favoriteInks.get(it.i).rgb; for (let k = 0; k < 3; k++) data[o + 4 + k] = own[k] / 255; }
            else { data[o + 4] = rgb[c]; data[o + 5] = rgb[c + 1]; data[o + 6] = rgb[c + 2]; }
            data[o + 7] = it.alpha;
            n++;
        }
        layer.night = Boolean(this.night);
        layer.crisp = this._pickedT();
        layer.draw(n);
    }

    /** The Favorites home: a quiet ring round each anchor. */
    _anchorsDrawn() { return Boolean(!this.focus && this.homeGraph && !(this.lit && !this._litIsDefault && !this.discover)); }

    _drawHome(ctx, view) {
        const home = this.homeGraph;
        if (!this._anchorsDrawn()) return;
        ctx.strokeStyle = rgba(this.ink.dim, 0.9); ctx.lineWidth = 1;
        for (const anchor of home.anchors || []) {
            const it = view.byId.get(anchor.id);
            if (!it) continue;
            ctx.beginPath(); ctx.arc(it.sx, it.sy, it.r + ATLAS.anchorRing, 0, Math.PI * 2); ctx.stroke();
        }
    }

    /** Are the pick's own albums and tracks asked for (`on=own`)? Else they are in Info alone. */
    _ownAsked() { return layersOf(this.route).includes(OWN); }

    /**
     * What stands for a pick with no mark of its own here (not on this map, or of a kind Show has off): the first
     * shown thing that holds it, its artist before its album, label and tags. It keeps full strength and its name.
     * A pick with its own mark stands alone.
     */
    _holder() {
        const f = this.focus, atlas = this.atlas;
        if (!f || !atlas) return null;
        if (this._holderFor === f && this._holderShow === this.show && this._holderHost === f.host && this._holderLinks === f.linkedIds) return this._holderId;
        this._holderFor = f; this._holderShow = this.show; this._holderHost = f.host; this._holderLinks = f.linkedIds;
        return (this._holderId = this._ownMark() ? null : [f.host, ...(f.linkedIds || [])].find((id) => { const n = id && atlas.byId.get(id); return n && this.shows(n.type); }) || null);
    }

    /** The pick's own node, while this map has one and Show draws its kind; else null. */
    _ownMark() { const f = this.focus, n = f && this.atlas?.byId.get(f.id); return n && this.shows(n.type) ? n : null; }

    /** Which marks the density draws at a zoom (_visible), by index. */
    _standsAt(zoom) {
        const thin = this._thinGaps(), px = this._thinPx(zoom), k = zoom * this.mapK;
        return !(px > 0 && (thin.n > ATLAS.thinWhole || (this.density || DENSITY) < STANDING)) ? () => true : (i) => thinShare(thin.gap[i], k, px) > 0;
    }

    /** The dots a selected artist or label shows (sunflowerAlbums): its albums and tracks while they are asked for. */
    _albumList() {
        const f = this.focus;
        if (!f || (f.type !== 'artist' && f.type !== 'label') || !this.atlas.byId.has(f.id)) return [];
        const own = this._ownAsked();
        if (this._albumsFor === f && this._albumsShow === this.show && this._albumsOwn === own) return this._albums;
        this._albumsFor = f; this._albumsShow = this.show; this._albumsOwn = own;
        // An album or track that is a node of its own on this map is drawn there, not as a dot.
        const satellites = own ? (f.payload.satellites || []).filter((s) => !this.atlas.byId.has(s.id)) : [];
        return (this._albums = sunflowerAlbums(satellites, this.show));
    }

    /** The zoom a selection's dots show from, and the one their room is made for. */
    _albumFrom() { return { show: ATLAS.albumZoom * 0.8, room: ATLAS.albumZoom * 0.8 }; }

    /** The selection's ring, its albums from `albumZoom` × 0.8, and an off-atlas selection's soft dot. */
    /** The soft dot's room in map units: an owned node with one track, lifted with the selection it is. */
    _softR() { return liftedRoom(1, 'album', this._refK()); }

    /** From an album or track's artist to its soft dot, in map units: touching, with 6 px between. */
    _softDistance(hostIndex) { return this._roomR(hostIndex) + this._softR() + 6 / this._refK(); }

    /**
     * An album or track selection's soft dot in map units ({ x, y, host }), up and right of the
     * artist it hangs off: where that artist is now (`now`), where it settles (`settled`) or its
     * step spot before making room (`step`). Null for any other selection, or while its artist
     * is not on the map.
     */
    _softSpot(at = 'settled') {
        const f = this.focus, s = this.settle, atlas = this.atlas;
        // Only a pick of a kind Show draws has a dot, and only beside something shown.
        if (!f || !s || !atlas || atlas.byId.has(f.id) || !this.shows(f.type)) return null;
        const host = atlas.byId.get(this._holder())?.i;
        if (host == null || !s.live[host]) return null;
        const [xs, ys] = at === 'now' ? [s.x, s.y] : at === 'step' ? [s.bx, s.by] : [s.lx, s.ly];
        const d = this._softDistance(host);
        return { x: xs[host] + d * Math.SQRT1_2, y: ys[host] - d * Math.SQRT1_2, host };
    }

    /**
     * The album sunflower's reach round its node, in map units, at the zoom it starts to show
     * (`_albumFrom`). Past it the sunflower only gets smaller in map units, so the room holds.
     */
    _sunflowerReach(i) {
        const from = this._albumFrom().room, base = this._radiusOf(i, from) + 14;
        let px = 0;
        for (const s of albumSpots(this._albumList(), 0, 0, base)) px = Math.max(px, Math.hypot(s.x, s.y) + s.r);
        return (px + ATLAS.stepPad) / (this.mapK * from);
    }

    /** Map units of padding a pair may share and still count as clear: half the pad round each node (ATLAS.stepPad). */
    _slack() { return 0.5 * ATLAS.stepPad / this._refK(); }

    /** What never moves to make room: the focus, its artist and Discover's anchors (atlas indices). */
    _pinned() {
        const atlas = this.atlas, out = new Set();
        for (const id of [this.focus?.id, this.focus?.host, ...(this.discover ? this.layer.anchors.map((a) => a.id) : [])]) {
            const n = id && atlas.byId.get(id);
            if (n) out.add(n.i);
        }
        return out;
    }

    /**
     * What the selection draws beside the shown nodes, as circles in map units at their settled
     * spots: an album or track's soft dot, a focus with no node of its own, and (zoomed past
     * where it shows) the album sunflower.
     */
    _obstacles() {
        const f = this.focus, atlas = this.atlas, s = this.settle;
        if (!f?.pos || !atlas || !s) return [];
        const own = this._ownMark(), host = atlas.byId.get(this._holder()) || null;
        if (own) {
            const room = this._albumRoom && this._albumList().length && s.live[own.i];
            return room ? [{ x: s.lx[own.i], y: s.ly[own.i], r: this._sunflowerReach(own.i) }] : [];
        }
        // A kind that is off, or a node Show hides, draws nothing to make room for.
        if (!this.shows(f.type) || atlas.byId.has(f.id)) return [];
        if (host && s.live[host.i] && s.want[host.i]) {
            const d = this._softDistance(host.i);
            return [{ x: s.lx[host.i] + d * Math.SQRT1_2, y: s.ly[host.i] - d * Math.SQRT1_2, r: this._softR() }];
        }
        // Drawn 4 px across at its placed spot (an outside focus as an outline its size).
        return [{ x: f.pos.x, y: f.pos.y, r: Math.max(4 / this.mapK, this._softR()) + ATLAS.stepPad / this._refK() }];
    }

    /**
     * The shown nodes make room round the selection's extras (Settle.makeRoom). Discover's outlines move none of
     * them: they take the room left (DiscoverLayer.settleAmong, placeRecents).
     */
    _makeRoom(animate = !this.reduced) {
        if (!this.settle || !this.atlas || !this.mapK) return;
        // On Collection the marks round a selection have stepped apart already (atlas-view.js _withNear).
        if (this._near && !this.discover) return;
        const pinned = this._pinned(), obstacles = this._obstacles();
        if (this.discover) this.layer.settleAmong(obstacles);
        // The layout is still being worked out: its marks overlap everywhere, and room is made once it lands.
        if (this._spreading) { this._dirty(); return; }
        // A selection's marks are lifted: they take their lifted room, and only the obstacles and the pinned move them.
        const ring = this.focus ? this.ring?.set || null : null;
        this.settle.makeRoom(obstacles, (i) => this._roomR(i), performance.now(), { animate, pinned, ring, slack: this._slack() });
        if (this.discover) this.layer.placeRecents();
        this._dirty();
    }

    _drawSelection(ctx, view, now) {
        this._albumSpots = []; this._drawnSpots = [];
        this._drawCentre(ctx, view, now);
        this._drawPeek(ctx, view);
    }

    /** The subgraph's centre: its ring, an off-atlas one's soft dot, and an artist's or label's album dots. */
    _drawCentre(ctx, view, now) {
        const f = this.focus, fs = view.focusScreen;
        if (!f || !fs) return;
        const t = this._selT(now);
        if (fs.soft) {
            // Lifted like a selected node: full strength, its colour easing to its artist's deep one.
            // A compilation has no artist: it takes its own subgenre's colour (f.subgenre, albumSubgenre), else that of
            // its strongest connection on the map, else of the area.
            const host = fs.host ? fs.host.i : null, L = fs.lift || 0;
            const sub = host == null && f.subgenre ? this.atlas.subgenres?.get(f.subgenre) : null;
            const alike = host == null && !sub ? (f.payload?.neighbours || []).map((n) => this.atlas.byId.get(n.id)).find(Boolean) : null;
            const own = host != null ? null : sub ? nodeHexes({ hue: sub.hue, share: 1 }, Boolean(this.night))
                : alike ? { soft: this.softs[alike.i], deep: this.deeps[alike.i] } : { soft: rgba(this.colourNear(f.pos)), deep: rgba(this.colourNear(f.pos)) };
            ctx.globalAlpha = lerp(0.9, 1, L);
            ctx.beginPath(); ctx.arc(fs.x, fs.y, fs.r, 0, Math.PI * 2);
            ctx.fillStyle = host != null ? this.softs[host] : own.soft;
            ctx.fill();
            if (L) { ctx.globalAlpha = L; ctx.fillStyle = host != null ? this.deeps[host] : own.deep; ctx.fill(); }
        }
        if (!(f.outside && this.discover)) {
            ctx.globalAlpha = t; ctx.strokeStyle = rgba(this.ink.dim, 1); ctx.lineWidth = 1;
            ctx.beginPath(); ctx.arc(fs.x, fs.y, fs.r + ATLAS.selectRing, 0, Math.PI * 2); ctx.stroke();
        }
        const list = this._albumList(), from = this._albumFrom().show;
        if (!list.length || view.zoom < from || !fs.item) { ctx.globalAlpha = 1; return; }
        const { g, growing } = albumGrow({ zoom: view.zoom, now, startedAt: f.startedAt, reduced: this.reduced, from });
        if (growing) this._dirty();
        const spots = albumSpots(list, fs.x, fs.y, fs.r + 14), i = fs.item.i;
        for (const s of spots) {
            ctx.globalAlpha = 0.85 * g; ctx.fillStyle = this.softs[i];
            ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(0.5, s.r), 0, Math.PI * 2); ctx.fill();
        }
        if (g > 0.3) this._albumSpots = spots;
        if (g > 0) this._drawnSpots = spots;
        ctx.globalAlpha = 1;
    }

    /**
     * The atlas index the look is drawn at: its own node, else the node that holds it (an album or
     * track with no mark of its own: its artist), each only while Show draws its kind; else null.
     */
    _lookIndex() {
        const p = this.peek, byId = this.atlas?.byId;
        if (!p || !byId) return null;
        const shown = (id) => { const n = id ? byId.get(id) : null; return n && this.shows(n.type) ? n.i : null; };
        return shown(p.id) ?? shown(p.host);
    }

    /**
     * The look (atlas-peek.js): a thin ring in its own colour, `selectRing` out. An album or track
     * drawn as a dot is ringed itself; one with no mark rings the node that holds it.
     */
    _drawPeek(ctx, view) {
        const p = this.peek;
        if (!p) return;
        const dot = (this._drawnSpots || []).find((s) => s.album?.id === p.id);
        const it = dot ? null : view.byIndex.get(this._lookIndex());
        const at = dot ? { x: dot.x, y: dot.y, r: dot.r, css: this.fills[view.focusScreen?.item?.i] } : it ? { x: it.sx, y: it.sy, r: it.r, css: this.fills[it.i] } : null;
        if (!at) return;
        ctx.globalAlpha = 1; ctx.strokeStyle = at.css || rgba(this.ink.dim, 1); ctx.lineWidth = ATLAS.peekRingWidth;
        ctx.beginPath(); ctx.arc(at.x, at.y, at.r + ATLAS.selectRing, 0, Math.PI * 2); ctx.stroke();
    }

    /** How many lines a look or a hovered node draws: as many as a pick at this Density step. */
    _lookPlaces() { return drawnPlaces(STEPS[0], this.density || DENSITY); }

    /** With no subgraph, the look's links to its strongest shown neighbours, as a subgraph's first ring draws them. */
    _lookNeighbours() {
        return this._linksShown(this._lookIndex());
    }

    /** What shares a track with `id` (its artists, albums, label, tags and tracks), by id: those tie to it by more than likeness. */
    _tiedTo(id) {
        const tracks = this._tracks || NO_TRACKS;
        if (this._tiedFor !== tracks) { this._tiedFor = tracks; this._tied = new Map(); }
        let out = this._tied.get(id);
        if (!out) {
            out = new Set();
            for (const t of tracks) { const ids = trackNodeIds(t); if (ids.includes(id)) for (const x of ids) out.add(x); }
            this._tied.set(id, out);
        }
        return out;
    }

    /** With no subgraph, the shown nodes most like node `i`, as Similar picks them (never what shares a track with it, nor a tag round anything but a tag), [index, score]. */
    _linksShown(i) {
        if (i == null || this.focus || this.viz?.on || !this.settle?.live[i]) return [];
        const nodes = this.atlas.nodes, s = this.settle, links = this.atlas.linksAll?.get(i);
        if (!links?.length) return [];
        const tied = this._tiedTo(nodes[i].id), tags = nodes[i].type === 'tag';
        return lookLineTargets(links, (j) => j !== i && s.live[j] && s.want[j] && (tags || nodes[j].type !== 'tag') && !tied.has(nodes[j].id) && this.shows(nodes[j].type), this._lookPlaces());
    }

    /**
     * The look's lines: to the shown nodes most like it (_linksShown), each as
     * heavy as its score, growing out from it strongest first; drawn weakest first, so the
     * strongest sit on top.
     */
    _drawLookLines(ctx, view, now = performance.now()) {
        const i = drawsLinks(this.show) ? this._lookIndex() : null;
        if (i == null) { this._lookAtFor = null; this._lookAt = null; return; }
        if (this._lookAtFor !== i) { this._lookAtFor = i; this._lookAt = now; }
        const since = now - this._lookAt, list = this._lookNeighbours(), top = list[0]?.[1] || 1;
        ctx.lineCap = 'round';
        for (let r = list.length - 1; r >= 0; r--) {
            const [j, score] = list[r], line = strengthLine(score, top);
            this._curl(ctx, this._endOf(view, i), this._endOf(view, j), lineGrowth(since, r, this.reduced) * Math.min(1, this.settle.scale[j] * 1.5),
                { width: line.width, alpha: line.alpha, css: this.fills[j] });
        }
    }

    /**
     * With no subgraph, the hovered node's lines (the Mac): to its strongest shown neighbours, as the
     * look's, at once and without selecting it. Beside a subgraph `_drawRings` brings them forward.
     */
    _drawHoverLines(ctx, view) {
        const h = this.hover?.kind === 'node' ? this.hover.n?.i : null;
        if (h == null || h === this._lookIndex() || !drawsLinks(this.show)) return;
        const list = this._linksShown(h), top = list[0]?.[1] || 1;
        ctx.lineCap = 'round';
        for (let r = list.length - 1; r >= 0; r--) {
            const [j, score] = list[r], line = strengthLine(score, top);
            this._curl(ctx, this._endOf(view, h), this._endOf(view, j), 1, { width: line.width, alpha: line.alpha, css: this.fills[j], even: true, trace: false });
        }
    }

    /** The score of the link between atlas nodes `a` and `b` (either way round; -1 is an off-atlas focus, read from its payload), 0 when none is known. */
    _scoreOf(a, b) {
        if (a === -1 || b === -1) {
            const other = this.atlas.nodes[a === -1 ? b : a]?.id;
            return (this.focus?.payload?.neighbours || []).find((n) => n.id === other)?.score || 0;
        }
        let best = 0;
        for (const [j, score] of this.atlas.linksAll?.get(a) || []) if (j === b && score > best) best = score;
        if (!best) for (const [j, score] of this.atlas.linksAll?.get(b) || []) if (j === a && score > best) best = score;
        return best;
    }

    /** The first ring's nodes by the strength of their line to the centre, strongest first: index → rank. Kept per ring. */
    _firstRingRanks(ring) {
        if (this._ranksFor === ring) return this._ranks;
        const first = ring.edges.filter(([, , d]) => d === 0).map(([, to]) => [to, ring.of?.get(to)?.strength ?? 0]).sort((x, y) => y[1] - x[1] || x[0] - y[0]);
        this._ranksFor = ring;
        this._ranks = new Map(first.map(([to], r) => [to, r]));
        return this._ranks;
    }

    /**
     * The always-named, by node index, with their tier: the selection 0; what holds it (_holder), its
     * first ring, its shared nodes, the playing node, the hovered node, a pulled node and what it pulls, and the
     * home's anchors 1. `claims` (the selection, its first ring and its shared nodes) place first.
     */
    _strongIndices() {
        const strong = new Map(), f = this.focus, nodes = this.atlas.byId;
        const claims = this._claims = new Set();
        const put = (i, t) => { if (i != null && !(strong.get(i) <= t)) strong.set(i, t); };
        if (f) {
            const own = this._ownMark()?.i;
            put(own, 0); if (own != null) claims.add(own);
            if (this._holder()) put(nodes.get(this._holder())?.i, 1);
            for (const [, to, d] of this.ring?.edges || []) if (d === 0) { put(to, 1); claims.add(to); }
            for (const i of this.ring?.shared || []) { put(i, 1); claims.add(i); }
            if (this._ringId) put(nodes.get(this._ringId)?.i, 1);
            if (this.discover) for (const i of this.layer.hosts || []) put(i, 1);
        } else for (const a of this.homeGraph?.anchors || []) put(nodes.get(a.id)?.i, 1);
        if (this.hover?.kind === 'node' && this.hover.n) put(this.hover.n.i, 1);
        put(this._lookIndex(), 1);
        for (const [j] of this._lookNeighbours()) put(j, 1);
        if (this.hover?.kind === 'node' && this.hover.n) for (const [j] of this._linksShown(this.hover.n.i)) put(j, 1);
        const p = this.tug?.pulled;
        if (p?.on && p.i != null) { put(p.i, 1); for (const [j] of p.links) put(j, 1); }
        // The visualizer names the branch in view, and nothing of the rest of the map.
        if (this.viz?.on) return this.viz.named();
        return strong;
    }

    /** Are tags what orients this map from far out? While Show draws them and no lit set leaves them out. */
    _tagsLead() {
        if (!this.shows('tag')) return false;
        if (!this.lit?.size) return true;
        if (this._tagsLit?.lit !== this.lit) this._tagsLit = { lit: this.lit, any: this.atlas.nodes.some((n) => n.type === 'tag' && this.lit.has(n.id)) };
        return this._tagsLit.any;
    }

    /** A name's width in its tier's type, px. Kept: measuring text is most of what placing names costs. */
    _measureName(ctx, name, tier) {
        const widths = this._nameWidths || (this._nameWidths = new Map()), key = `${tier}\u0001${name}`;
        let w = widths.get(key);
        if (w === undefined) { ctx.font = NAME_FONTS[tier]; w = ctx.measureText(name).width; widths.set(key, w); }
        return w;
    }

    _drawNames(ctx, view) {
        const strong = this._strongIndices(), f = this.focus;
        const drawnArtist = (id) => view.byId.get(id)?.type === 'artist';
        const candidates = [], seen = new Set(), hovered = this.hover?.id;
        // The hovered node's name shows whole; the rest are cut as labelText cuts them, each worked out once.
        const cut = this._cutNames?.max === ATLAS.labelMaxChars ? this._cutNames : (this._cutNames = { max: ATLAS.labelMaxChars, names: new Map() });
        const nameOf = (id, name) => {
            if (id === hovered) return labelText(name, Infinity);
            let text = cut.names.get(name);
            if (text === undefined) cut.names.set(name, text = labelText(name));
            return text;
        };
        const add = (it, tier) => {
            // Under half revealed it is not named yet; what is deliberately kept is whole (_thinKeeps).
            if (!it || seen.has(it.id) || it.some < 0.5 || it.scale < 0.6) return;
            seen.add(it.id);
            const collab = it.type === 'artist' && isCollaboration(it.name, it.id, drawnArtist);
            candidates.push({ i: it.i, id: it.id, x: it.sx, y: it.sy, r: it.r + this._ringOf(it), name: nameOf(it.id, it.name), strong: tier < 2, tier, claim: Boolean(this._claims?.has(it.i)), clear: Boolean(f), rim: this.atlas.rim[it.i], collab });
        };
        // An off-atlas selection still shows its name.
        if (f && view.focusScreen && !view.focusScreen.item && !(f.outside && this.discover)) {
            candidates.push({ i: -1, id: f.id, x: view.focusScreen.x, y: view.focusScreen.y, r: view.focusScreen.r + ATLAS.selectRing + 0.5, name: nameOf(f.id, f.name), strong: true, tier: 0, claim: true });
            seen.add(f.id);
        }
        for (const [i, tier] of strong) add(view.byIndex.get(i), tier);
        // An outline's name comes with its mark (DiscoverLayer.draw): the rest find room round it.
        const theirs = (this.discover && this.layer.names) || [];
        for (const n of theirs) seen.add(n.id);
        if (this.discover) for (const c of this.layer.labelCandidates()) {
            if (seen.has(c.id)) continue;
            seen.add(c.id);
            candidates.push({ i: -1, id: c.id, x: c.sx, y: c.sy, r: c.r + 0.5 + ATLAS.selectRing, name: nameOf(c.id, c.name), strong: true, tier: 0, outside: true });
        }
        // Round a pick only what it shows is named, its own music among it while that is asked for, until a hand
        // zooms in past where it is framed (pickNamesZoom). With nothing picked, the rest of the map: from far out, tags alone (restNamed).
        const held = f && this._heldIndices?.() || [];
        for (const i of held) add(view.byIndex.get(i), 2);
        const rest = { zoom: view.zoom, tags: this._tagsLead() };
        // Tune › Display's Names: sparse keeps a third of the optional names, full every one that finds room.
        const full = this.nameLevel === 'full', budget = this.viz?.on ? 0 : full ? Infinity : Math.round(nameBudget(view.zoom) * (this.nameLevel === 'sparse' ? ATLAS.namesSparse : 1));
        const most = f && !full ? Math.min(budget, (held.size || 0) + ATLAS.pickNamesMax) : budget;
        let k = 0;
        // While the named areas show, they are the map's one layer of words: the rest are not named.
        for (const i of (f ? view.zoom < ATLAS.pickNamesZoom : this._areasShown) ? [] : this._nameOrder()) {
            if (k >= most * 4) break;
            const it = view.byIndex.get(i);
            if (!it || it.some < 0.5 || !this.settle.want[i] || !(full || restNamed(it.type, rest))) continue;
            add(it, 2); k++;
        }
        const placed = [...theirs, ...placeNames(candidates, { W: this.W, H: this.H, measure: (name, tier) => this._measureName(ctx, name, tier), chrome: theirs.length ? [...this._chrome(), ...theirs.map((n) => n.box)] : this._chrome(), obstacles: this._nameObstacles(view), lines: this._lineSegs || [], zoom: view.zoom, budget: most, all: full })];
        this._placedNames = placed;
        // Names fade in as they find room and out as they lose it (never over a placed one).
        const fades = this._nameFades();
        this._labels = new Map();
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const textCss = rgba(this.ink.text, 1), dimCss = rgba(this.ink.dim, 1);
        const scaleOf = (p) => { const it = p.i >= 0 ? view.byIndex.get(p.i) : null; return (it ? it.scale : p.alpha ?? 1) * (fades.get(p.id) ?? 1); };
        for (const p of placed) this._labels.set(p.id, p.box);
        // A thin outline in the ground's colour first, so a name reads over nodes and arcs; on bare ground it is invisible.
        ctx.lineJoin = 'round'; ctx.lineWidth = ATLAS.nameHalo; ctx.strokeStyle = rgba(this.ink.ground, 1);
        for (const p of placed) {
            ctx.font = NAME_FONTS[p.tier];
            ctx.globalAlpha = scaleOf(p);
            ctx.strokeText(p.name, p.x, p.y);
        }
        // The always-named and a subgraph's ring nodes in --text; what a lit set leaves out fades with its node, and so do Discover's collection at rest and, with ☆ on, what is not a favorite.
        const resting = this.discover && !f;
        for (const p of placed) {
            const it = p.i >= 0 ? view.byIndex.get(p.i) : null, lifted = (it?.lift || 0) >= 0.5;
            const own = p.strong || lifted ? 1 : resting && it?.quiet > 0 ? ATLAS.discoverRestNames : it ? (!it.faded ? 1 : f ? Math.max(view.dimBy, ATLAS.restNameInk) : view.dimBy) : f ? Math.max(view.dimBy, ATLAS.restNameInk) : 1;
            const fade = this._favoriteInks && it && !p.strong && !lifted ? favoriteNameInk(own, { favorite: this._favoriteInks.has(it.i), picked: view.picked }) : own;
            ctx.font = NAME_FONTS[p.tier];
            ctx.globalAlpha = scaleOf(p) * ATLAS.nameAlpha * fade;
            ctx.fillStyle = p.strong || lifted ? textCss : dimCss;
            ctx.fillText(p.name, p.x, p.y);
        }
        // Names that lost their room fade out where they were, unless a placed name now sits there.
        for (const g of this._namesGoing || []) {
            const a = g.alpha();
            if (a <= 0) continue;
            ctx.font = NAME_FONTS[g.tier]; ctx.globalAlpha = a * ATLAS.nameAlpha;
            ctx.strokeText(g.name, g.x, g.y);
            ctx.fillStyle = g.strong ? textCss : dimCss;
            ctx.fillText(g.name, g.x, g.y);
        }
        ctx.globalAlpha = 1; ctx.textAlign = 'left';
    }

    /**
     * The areas to name (pickAreas): the shown nodes of the layout at their layout spots, in
     * scope, grouped by subgenre. Worked out once per layout (a Show), scope, map and window
     * size, in map units; a frame only projects them.
     */
    _namedAreas() {
        const atlas = this.atlas, xy = this._layoutXY, k = this.mapK, ctx = this.ctx;
        if (!atlas || !xy || !k || !ctx) return [];
        const scope = this.scope?.() || null, kept = this._areasFor;
        if (kept && kept.atlas === atlas && kept.xy === xy && kept.scope === scope && kept.k === k) return this._areas;
        this._areasFor = { atlas, xy, scope, k };
        const points = [];
        for (const n of atlas.nodes) {
            const x = xy[2 * n.i];
            if (Number.isNaN(x) || !n.subgenre || (scope && !scope.has(n.id))) continue;
            points.push({ g: n.subgenre, x, y: xy[2 * n.i + 1] });
        }
        const measure = (name, px) => { ctx.font = areaFont(px); return ctx.measureText(name).width; };
        this._areas = pickAreas(points, { cell: ATLAS.areaCellPx / this._refK(), k, measure });
        for (const a of this._areas) a.font = areaFont(a.px);
        return this._areas;
    }

    /**
     * How much of the named areas shows this frame (areaFade; none in the visualizer, round a pick
     * or with no area to name). While any does they are the map's one layer of words: `_areasShown` keeps
     * the rest's names back (`_drawNames`).
     */
    _areasNow(view) {
        const fade = this.viz?.on ? 0 : areaFade(view.zoom) * (1 - this._pickedT());
        this._areasShown = fade > 0 && this._namedAreas().length > 0;
        return this._areasShown ? fade : 0;
    }

    /**
     * The named areas, from far out: each its short name at its densest spot, in --text at low
     * ink, with nothing round it; a lit set fades them with the rest, and a pick puts them away. Drawn after
     * the names, each where it stands clear of the marks, the controls, the names placed and the window's
     * edges (areaSpot), or not at all. One mostly shown with nothing selected is a tap target (`_areaHits`).
     */
    _drawAreas(ctx, view) {
        this._areaHits = null; this._placedAreas = [];
        const fade = this._areasNow(view);
        if (!fade) return;
        const { W, H, cam } = this, pad = ATLAS.namePad, hits = fade >= 0.5 && !this.focus ? [] : null;
        const taken = [...(this.el ? this._chrome() : []), ...(this._placedNames || []).map(({ box: b }) => b)];
        if (this.focus) for (const it of view.list) if (it.lift > 0) taken.push({ x0: it.sx - it.r - 12, x1: it.sx + it.r + 12, y0: it.sy - it.r - 12, y1: it.sy + it.r + 12 });
        const marks = this._nameObstacles(view, ATLAS.areaObstacleMinPx);
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round'; ctx.lineWidth = ATLAS.areaHalo; ctx.strokeStyle = rgba(this.ink.ground, 1);
        ctx.fillStyle = rgba(this.ink.text, 1);
        ctx.globalAlpha = fade * (view.dimBy ?? 1) * (this.night ? ATLAS.areaInkNight : ATLAS.areaInk);
        for (const a of this._namedAreas()) {
            const p = toScreen(cam, W, H, a.x, a.y), sx = Math.round(p.x), sy = Math.round(p.y);
            if (sx < -a.w || sy < -a.w || sx > W + a.w || sy > H + a.w) continue;
            const off = areaSpot(sx, sy, a.w, a.px, { W, H, taken, marks, was: a.off });
            a.off = off;
            if (!off) continue;
            const x = sx + off.dx, y = sy + off.dy;
            const ink = { x0: x - a.w / 2 - pad, x1: x + a.w / 2 + pad, y0: y - a.px / 2 - pad, y1: y + a.px / 2 + pad };
            taken.push(ink);
            ctx.font = a.font;
            ctx.strokeText(a.name, x, y);
            ctx.fillText(a.name, x, y);
            this._placedAreas.push({ name: a.name, box: ink }); // the last frame's, as `_placedNames` (read by scripts/perf)
            if (hits) hits.push({ area: a, box: areaTarget(x, y, a.w, a.px) });
        }
        ctx.globalAlpha = 1; ctx.textAlign = 'left';
        this._areaHits = hits;
    }

    /** The named area whose tap target holds a screen point, as a hit ({ kind: 'area', area }), or null. */
    _areaAt(sx, sy) {
        if (this.viz?.on) return null;
        for (const t of this._areaHits || []) {
            const b = t.box;
            if (sx >= b.x0 && sx <= b.x1 && sy >= b.y0 && sy <= b.y1) return { kind: 'area', area: t.area, sx, sy };
        }
        return null;
    }

    /**
     * How far each placed name has faded in (id → 0 to 1), and the names that left since the last
     * frame, fading out (`_namesGoing`). Keeps frames coming while any fade runs. Reduced motion: none.
     */
    _nameFades() {
        const now = performance.now(), ms = ATLAS.nameFadeMs, placed = this._placedNames || [];
        const since = this._nameSince || (this._nameSince = new Map()), out = new Map(), seen = new Set();
        let fading = false;
        for (const p of placed) {
            seen.add(p.id);
            if (!since.has(p.id)) since.set(p.id, this.reduced || !this._namesShown ? now - ms : now);
            const t = Math.min(1, (now - since.get(p.id)) / ms);
            if (t < 1) fading = true;
            out.set(p.id, t);
        }
        const boxes = placed.map((p) => p.box), going = [];
        for (const g of this._namesGoing || []) if (!seen.has(g.id) && now - g.at < ms) going.push(g);
        for (const [id, p] of this._lastPlaced || []) {
            if (seen.has(id) || this.reduced || going.some((g) => g.id === id)) continue;
            const at = now, from = Math.min(1, (now - (since.get(id) ?? now - ms)) / ms);
            going.push({ ...p, at, alpha: () => from * Math.max(0, 1 - (performance.now() - at) / ms) });
        }
        for (const id of [...since.keys()]) if (!seen.has(id)) since.delete(id);
        this._namesGoing = going.filter((g) => !boxes.some((b) => b.x0 < g.box.x1 && b.x1 > g.box.x0 && b.y0 < g.box.y1 && b.y1 > g.box.y0));
        if (this._namesGoing.length) fading = true;
        this._lastPlaced = new Map(placed.map((p) => [p.id, p]));
        this._namesShown = true;
        if (fading && !this.viz?.on) this._dirty();
        return out;
    }

    /**
     * Everything drawn that names rather keep clear of, as shapes (inShape): nodes and their
     * rings, the selection's dot, album dots, Discover's outlines. A ringed one (the
     * selection, the playing artist, a home anchor) is `hard`: no name covers it.
     */
    _nameObstacles(view, minPx = ATLAS.nameObstacleMinPx) {
        // Specks too small to read under a name (a sky of tracks) don't keep names off.
        const out = [], ringOf = this._ringsOf();
        for (const it of view.list) {
            const ring = ringOf(it);
            // Round a pick, its own names come before the faded marks behind them.
            if (this._near && !this.discover && !this._near.set.has(it.i) && !ring) continue;
            // Nor does a track out of focus: a name's outline reads over its soft light.
            if (!ring && !it.lift && (it.some < 0.5 || it.r < minPx || (it.type === 'track' && !it.hollow && !it.lift))) continue;
            out.push({ x: it.sx, y: it.sy, r: it.r, label: it.type === 'label', ring, hard: ring > 0 });
        }
        const fs = view.focusScreen;
        if (fs && !fs.item) out.push({ x: fs.x, y: fs.y, r: fs.r, ring: ATLAS.selectRing + 0.5, hard: true });
        for (const s of this._drawnSpots || []) out.push({ x: s.x, y: s.y, r: s.r });
        if (this.discover) for (const o of this.layer.screen) out.push({ x: o.sx, y: o.sy, r: o.r + 0.5, ring: o.focus || o.id === this.layer.selected ? ATLAS.selectRing : 0, hard: Boolean(o.focus || o.named || o.id === this.layer.selected) });
        return out;
    }

    /** What stands over the canvas, so names keep out of it; read again once per settle, and when what Info covers changes. */
    _chrome() {
        if (this._chromeBoxes && this._chromeInset === this._sheetInset) return this._chromeBoxes;
        const atlas = this.el('atlas'), base = atlas?.getBoundingClientRect();
        if (!base) return [];
        this._chromeInset = this._sheetInset;
        // The map's own controls, and what stands over it from outside them: a phone's tools row (fixed, so outside its
        // group's box), the header's cards and Info.
        const own = atlas.querySelectorAll('.atlas-top > :not([hidden]), .atlas-note:not([hidden]), .atlas-status:not([hidden])');
        const over = globalThis.document?.querySelectorAll('.atlas-top .bar-row, .place-card, .place-line > *, .right-slot, .working-strip') || [];
        return (this._chromeBoxes = [...own, ...over].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height).map((r) => {
            const b = localRect(r, base);
            return { x0: b.x0 - 6, x1: b.x1 + 6, y0: b.y0 - 6, y1: b.y1 + 6 };
        }));
    }
}
