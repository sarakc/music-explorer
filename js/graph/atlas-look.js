// The calm look: size, the reference fit, colour, the dissolving edge, names and arcs.
// Pure: no DOM.
import { ATLAS } from './atlas-config.js';

/** A node's radius in px at the reference whole-map view, by owned track count. */
export function sizePx(tracks) {
    return 1.2 + 0.9 * Math.max(0, tracks || 0) ** 0.35;
}

/** A label's triangle (half-side 0.9 r) reaches this × r from its centre at its corners. */
export const LABEL_REACH = 0.9 * Math.SQRT2;

/**
 * A node's mark radius at the reference view, px: its size, its ratio to a one-track mark raised
 * to markContrast, × markScale (screenRadius at the reference fit and the whole map, before its floor).
 */
export function markPx(tracks, cfg = ATLAS) {
    const one = sizePx(1);
    return (cfg.markContrast === 1 ? sizePx(tracks) : one * (sizePx(tracks) / one) ** cfg.markContrast) * cfg.markScale;
}

/**
 * How far each kind's mark is seen to reach from its centre at its widest, × its radius: a
 * tag's diamond, a label's triangle and an album's rounded square at their corners. An album's
 * soft edge is half seen at its shape's edge, so the shape is what counts.
 */
export const MARK_REACH = Object.freeze({ artist: 1, tag: 1.2, label: LABEL_REACH, album: 0.88 * (0.65 * Math.SQRT2 + 0.35) });

/**
 * A track's disc as it is seen, × its radius `r` (px on screen): out to where its light is half
 * what it is at the middle (the disc's radius less half its soft edge, depthOf). Out of focus a
 * small track's light fades from near its middle, so it is seen smaller than its disc; in
 * focus, nearly the whole disc.
 */
export function trackSeen(r) {
    const { R, soft } = depthOf('track', r);
    return (R - soft / 2) / r;
}

/**
 * A node's room in the step layouts and wherever nodes make room, px at the reference view:
 * how far its shape reaches (a label's corners) plus ATLAS.stepPad, so neighbours keep
 * 2 × stepPad between their edges.
 */
export function roomPx(tracks, type) {
    return sizePx(tracks) * (type === 'label' ? LABEL_REACH : 1) + ATLAS.stepPad;
}

/** px per map unit at the whole-map view of the reference window. */
export function refScale({ minX, maxX, minY, maxY }) {
    const width = Math.max(1e-9, maxX - minX), height = Math.max(1e-9, maxY - minY);
    return Math.min(ATLAS.refW / width, ATLAS.refH / height) * ATLAS.refFit;
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const num = (v) => String(+v.toFixed(3));

/** A node's oklch lightness, chroma and hue (nodeLooks), never a neutral; Night sky is more vivid. */
export function nodeOklch({ hue, share }, night) {
    const l = night ? ATLAS.markLNight : ATLAS.markL;
    const c = 0.16 * ATLAS.chroma * (night ? ATLAS.chromaNight : 1) * (0.55 + 0.45 * (share ?? 0));
    return fitChroma({ l, c, h: hue ?? ATLAS.plainHue });
}

const looks = new WeakMap(); // an atlas's nodes → { subgenres, list }

/**
 * Each node's { hue, share } by atlas index: its main subgenre's; with none, its strongest connection's
 * that has one; with no such connection, the commonest subgenre's among the nearest nodes that have one
 * (ATLAS.hueArea). Worked out once per map.
 */
export function nodeLooks(atlas) {
    if (atlas.saved) return nodeLooks(atlas.saved); // a tuner's preview keeps the saved map's colours
    const { nodes, subgenres, linksAll } = atlas, kept = looks.get(nodes);
    if (kept && kept.subgenres === subgenres) return kept.list;
    const hueOf = (n) => { const h = n.subgenre ? subgenres?.get(n.subgenre)?.hue : null; return Number.isFinite(h) ? h : null; };
    const own = nodes.map((n) => { const hue = hueOf(n); return hue == null ? null : { hue, share: n.share ?? 1 }; });
    const hued = nodes.filter((n, i) => own[i]), near = hued.length ? nearestOf(hued) : null;
    const list = own.map((look, i) => {
        if (look) return look;
        let best = null, top = -Infinity;
        for (const [j, score] of linksAll?.get(i) || []) if (own[j] && (score > top || (score === top && j < best))) { best = j; top = score; }
        if (best != null) return own[best];
        if (!near) return { hue: ATLAS.plainHue, share: 1 };
        const counts = new Map(), around = near(nodes[i], ATLAS.hueArea);
        for (const n of around) counts.set(n.subgenre, (counts.get(n.subgenre) || 0) + 1);
        // Nearest first, so a tie goes to the nearer.
        const area = around.reduce((a, n) => (counts.get(n.subgenre) > counts.get(a.subgenre) ? n : a));
        return { hue: hueOf(area), share: 1 };
    });
    looks.set(nodes, { subgenres, list });
    return list;
}

/** The `k` nodes of `list` nearest a spot, nearest first, looked for outward on a coarse grid. */
function nearestOf(list) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of list) { minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x); minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y); }
    const side = Math.max(1, Math.min(64, Math.ceil(Math.sqrt(list.length / 4)))), cell = Math.max(maxX - minX, maxY - minY) / side || 1;
    const cells = Array.from({ length: (side + 1) ** 2 }, () => []);
    const col = (v, lo) => Math.max(0, Math.min(side, Math.floor((v - lo) / cell)));
    for (const n of list) cells[col(n.x, minX) * (side + 1) + col(n.y, minY)].push(n);
    return ({ x, y }, k) => {
        const cx = col(x, minX), cy = col(y, minY), far = (n) => (n.x - x) ** 2 + (n.y - y) ** 2;
        let found = [], last = side;
        for (let ring = 0; ring <= Math.min(side, last); ring++) {
            for (let a = cx - ring; a <= cx + ring; a++) for (let b = cy - ring; b <= cy + ring; b++) {
                if (Math.max(Math.abs(a - cx), Math.abs(b - cy)) === ring && a >= 0 && b >= 0 && a <= side && b <= side) found = found.concat(cells[a * (side + 1) + b]);
            }
            // One ring more than it takes: a corner's node may be farther than the next ring's.
            if (found.length >= k && last === side) last = ring + 1;
        }
        return found.sort((p, q) => far(p) - far(q) || p.i - q.i).slice(0, k);
    };
}

/** A mark outside the pick: its own hue at the quiet lightness, its chroma kept up, so it recedes without going grey. */
export function quietOklch({ c, h }, night) {
    return fitChroma({ l: night ? ATLAS.quietLNight : ATLAS.quietL, c: Math.max(ATLAS.quietCMin, Math.min(0.12, c * ATLAS.quietC)), h });
}

/** oklch as linear sRGB ([r, g, b], unclamped). */
function oklchLinear({ l, c, h }) {
    const a = c * Math.cos((h * Math.PI) / 180), b = c * Math.sin((h * Math.PI) / 180);
    const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [
        4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
        -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
        -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
    ];
}

const inSrgb = (o) => oklchLinear(o).every((u) => u >= -1e-4 && u <= 1 + 1e-4);

/** The colour with its chroma lowered just enough to fit sRGB: L and hue stay, so no hue shifts. */
export function fitChroma({ l, c, h }) {
    if (inSrgb({ l, c, h })) return { l, c, h };
    let lo = 0, hi = c;
    for (let k = 0; k < 16; k++) { const m = (lo + hi) / 2; if (inSrgb({ l, c: m, h })) lo = m; else hi = m; }
    return { l, c: lo, h };
}

/** The lighter shade albums take and the deeper one a lifted selection takes, each fitted. */
const softOf = ({ l, c, h }) => fitChroma({ l: Math.min(0.9, l + 0.14), c: c * 0.8, h });
const deepOf = ({ l, c, h }) => fitChroma({ l: l - ATLAS.liftDeepL, c: c * ATLAS.liftDeepC, h });

/** A node's colour as CSS; `soft` is the lighter shade albums take, `deep` the deeper one a lifted selection takes. */
export function nodeColours(node, night) {
    const o = nodeOklch(node, night), css = ({ l, c, h }) => `oklch(${num(l)} ${c.toFixed(3)} ${h})`;
    return { fill: css(o), soft: css(softOf(o)), deep: css(deepOf(o)) };
}

const hex = ([r, g, b]) => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;

/**
 * nodeColours as sRGB hex, for the canvas: a canvas parses an oklch() string on every
 * fillStyle, about 0.8 µs a node, while hex is nearly free (the same colours to a level).
 */
export function nodeHexes(node, night) {
    const o = nodeOklch(node, night);
    return { fill: hex(oklchRgb(o)), soft: hex(oklchRgb(softOf(o))), deep: hex(oklchRgb(deepOf(o))) };
}

/**
 * A lifted node's room in map units (as roomPx / refK): its shape at ATLAS.liftScale × its
 * radius, with its ground hairline, plus ATLAS.stepPad.
 */
export function liftedRoom(tracks, type, refK) {
    return (sizePx(tracks) * (type === 'label' ? LABEL_REACH : 1) * ATLAS.liftScale + ATLAS.stepPad) / refK;
}

/** An oklch colour as sRGB ([r, g, b], 0–255, clamped), for what mixes colours (Discover's outlines). */
export function oklchRgb({ l, c, h }) {
    return oklchLinear({ l, c, h }).map((u) => { const v = u <= 0.0031308 ? 12.92 * u : 1.055 * Math.pow(Math.max(0, u), 1 / 2.4) - 0.055; return Math.round(Math.min(1, Math.max(0, v)) * 255); });
}

/**
 * The Filter's subgenre swatches: lower-case facet value (the part after `: `) → CSS colour
 * of a node wholly in it. When two families share a part name, the larger subgenre wins.
 */
export function subgenreSwatches(atlas) {
    const out = new Map(), size = new Map();
    for (const [name, sub] of atlas?.subgenres || []) {
        const at = name.indexOf(': ');
        if (at < 0) continue;
        const key = name.slice(at + 2).trim().toLowerCase();
        if (!key || (size.get(key) ?? -1) >= (sub.tracks || 0)) continue;
        size.set(key, sub.tracks || 0);
        out.set(key, nodeColours({ hue: sub.hue, share: 1 }, false).fill);
    }
    return out;
}

/** How far out each node sits, 0 in the middle to 1 at the edge: a smoothstep over ATLAS.rim. */
export function rimOf(nodes, { minX, maxX, minY, maxY }) {
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const rx = Math.max(1e-9, (maxX - minX) / 2), ry = Math.max(1e-9, (maxY - minY) / 2);
    const [from, to] = ATLAS.rim;
    const out = new Float32Array(nodes.length);
    nodes.forEach((n, i) => {
        const t = clamp01((Math.hypot((n.x - cx) / rx, (n.y - cy) / ry) - from) / (to - from));
        out[i] = t * t * (3 - 2 * t);
    });
    return out;
}

/** The alpha the dissolving edge leaves a node: faded at the whole map, none by ATLAS.rimGone. */
export function rimAlpha(rim, zoom) {
    return 1 - ATLAS.rimFade * rim * clamp01((ATLAS.rimGone - zoom) / (ATLAS.rimGone - 1));
}

/**
 * Below the whole map a node shrinks with zoom; above it, it grows by √zoom up to ATLAS.growMax.
 * Past `clear`, the zoom from which the layout's nodes no longer touch, it grows by zoom to
 * ATLAS.closePower instead, up to ATLAS.closeMax: spots spread by zoom, so the gaps stay about in
 * proportion to the marks, and nothing that was clear touches again.
 */
export function zoomGrow(zoom, cfg = ATLAS, clear = Infinity) {
    if (zoom <= clear) return zoom < 1 ? zoom : Math.min(cfg.growMax, Math.sqrt(zoom));
    return Math.max(zoomGrow(clear, cfg), Math.min(cfg.closeMax, zoomGrow(clear, cfg) * (zoom / clear) ** cfg.closePower));
}

/**
 * Zoomed out the map is a sky, not a carpet: a track is a small faint speck and an album a little
 * smaller than its size, each easing to its full size and ink by ATLAS.speckZoom (× the whole map).
 */
export function kindScale(type, zoom) {
    const s = type === 'track' ? ATLAS.trackSpeck : type === 'album' ? ATLAS.albumSpeck : 1;
    return s === 1 ? 1 : s + (1 - s) * clamp01((zoom - 1) / (ATLAS.speckZoom - 1));
}

export function kindInk(type, zoom) {
    return type === 'track' ? ATLAS.trackInk + (1 - ATLAS.trackInk) * clamp01((zoom - 1) / (ATLAS.speckZoom - 1)) : 1;
}

/** Distance haze: a mark small on screen is fainter (its ink × this, ATLAS.haze). */
export function hazeInk(r) {
    const [lo, from, span] = ATLAS.haze;
    return Math.min(1, Math.max(lo, lo + (r - from) / span));
}

/** How far a track's disc is in focus, 0 to 1, by its radius on screen. */
export function trackFocus(r) {
    const [a, b] = ATLAS.trackFocus;
    return clamp01((r - a) / (b - a));
}

/**
 * A mark's depth, as atlas-gl.js draws it: its ink (× its alpha) by kind and size on screen, and
 * a track's disc radius and soft edge (px). A New track is its ring at full ink.
 */
export function depthOf(type, r, { night = false, hollow = false } = {}) {
    if (type === 'track') {
        if (hollow) return { ink: 1 };
        const focus = trackFocus(r), far = night ? ATLAS.trackInkFarNight : ATLAS.trackInkFar;
        const R = Math.max(ATLAS.trackDiscMin, ATLAS.trackDisc * r), [s0, s1] = ATLAS.trackSoft;
        return { ink: far + (ATLAS.trackInkNear - far) * focus * focus, R, soft: (s0 + (s1 - s0) * focus) * R };
    }
    const k = type === 'album' ? ATLAS.albumInk : type === 'label' || type === 'tag' ? ATLAS.edgeKindInk : 1;
    return { ink: k * hazeInk(r) };
}

/**
 * A node's radius on screen, px: the reference size × this window's fit against the reference,
 * × markScale; its ratio to a one-track mark is raised to markContrast, and it is never under
 * markMinPx (× `scale`, so a node growing in still starts from nothing). Off a phone the last two
 * change nothing.
 */
export function screenRadius(tracks, { fitK, refK, zoom, scale = 1, cfg = ATLAS, clear = Infinity }) {
    const r = markPx(tracks, cfg) * (fitK / refK) * scale * zoomGrow(zoom, cfg, clear);
    return Math.max(r, markFloor(zoom, cfg) * scale);
}

/**
 * The least a mark is drawn, px: markMinPx, growing by √zoom from the opening map to 2.4 × it, so small marks don't stay
 * specks as the gaps open. `spaced`: the density keeps marks apart, and each is markMinSpacedPx at least (a phone's thumb-sized marks).
 */
export function markFloor(zoom, cfg = ATLAS, spaced = false) {
    return (spaced ? cfg.markMinSpacedPx ?? cfg.markMinPx : cfg.markMinPx) * Math.min(2.4, Math.max(1, Math.sqrt(zoom / cfg.mapZoom)));
}

/** How many names show at this zoom (× the whole map). */
export function nameBudget(zoom) {
    return Math.round(ATLAS.namesAtFit * Math.max(1, Math.min(ATLAS.namesZoomMax, zoom)));
}

// FNV-1a with a final avalanche (murmur3's fmix32), folded to [0, 1).
function hashText(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}

/**
 * A link's curve key from its ends' ids, the same on every load: `h` in [0, 1), the same both
 * ways round, and `flip` when a → b runs against the ids' order, so its curve is drawn the
 * same whichever end it starts from.
 */
export function linkHashes(idA, idB) {
    const a = String(idA ?? ''), b = String(idB ?? ''), [lo, hi] = a < b ? [a, b] : [b, a];
    return { h: hashText(`${lo}|${hi}`), flip: a > b };
}

/** Is a selection's line to a node of ring `depth` (0 the first) drawn? The first ring's; deeper ones in the visualizer alone. */
export const ringLineShown = (depth, viz = false) => depth === 0 || Boolean(viz);

/**
 * A relation line's width (px) and alpha from its score against `top`, the strongest score
 * among the lines drawn with it: the strongest clear, the weakest a faint hairline. Scores sit
 * close together, so the share is raised to ATLAS.strengthCurve to tell them apart; the order
 * is always the scores'. `k` scales both ends.
 */
export function strengthLine(score, top = 1, k = 1) {
    const s = Math.pow(Math.min(1, Math.max(0, Number(score) || 0) / (top > 0 ? top : 1)), ATLAS.strengthCurve);
    const [w0, w1] = ATLAS.strengthWidth, [a0, a1] = ATLAS.strengthAlpha;
    return { width: k * (w0 + (w1 - w0) * s), alpha: Math.min(1, k * (a0 + (a1 - a0) * s)), s };
}

/** How far the `rank`-th line (strongest first) has grown, `since` ms after its node was picked: 0 to 1. */
export function lineGrowth(since, rank, reduced = false) {
    if (reduced) return 1;
    return Math.min(1, Math.max(0, (since - rank * ATLAS.lineStaggerMs) / ATLAS.lineGrowMs));
}

/**
 * Is a node of the rest of the map (neither the subgraph's nor hovered) a candidate for a
 * name at this zoom (× the whole map)? The same beside a subgraph as at rest: from far out only
 * tags, while tags are what the map shows (`tags`); from ATLAS.namesAllZoom, any kind.
 */
export function restNamed(type, { zoom, tags = true }) {
    return !tags || zoom >= ATLAS.namesAllZoom || type === 'tag';
}

/**
 * A link's curve from (x1, y1) to (x2, y2): a cubic's two control points [c1x, c1y, c2x, c2y].
 * It bends away from `centre` (the middle of the shown subgraph), or with none always to the
 * same side; `h` sets its depth, curlMin + curlSpan × h of its length (the control points of
 * the quadratic with that curl, p + (q − p) × 2/3). With `flip` the curve is worked out from
 * the other end, then run back. Similar under any move or zoom, so it is the same curve in
 * map units and on screen.
 */
export function curveOf(x1, y1, x2, y2, { centre = null, h = 0.5, flip = false } = {}) {
    if (flip) { const [c2x, c2y, c1x, c1y] = curveOf(x2, y2, x1, y1, { centre, h }); return [c1x, c1y, c2x, c2y]; }
    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1e-9, nx = -dy / L, ny = dx / L, mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    let side = 1;
    if (centre) {
        const probe = ATLAS.curlProbe * L;
        if (Math.hypot(mx + nx * probe - centre[0], my + ny * probe - centre[1]) < Math.hypot(mx - nx * probe - centre[0], my - ny * probe - centre[1])) side = -1;
    }
    const k = (ATLAS.curlMin + ATLAS.curlSpan * h) * side * L, qx = mx + nx * k, qy = my + ny * k;
    return [x1 + (qx - x1) * 2 / 3, y1 + (qy - y1) * 2 / 3, x2 + (qx - x2) * 2 / 3, y2 + (qy - y2) * 2 / 3];
}

/** The point at s on the cubic p0 → p1 → p2 → p3, one coordinate. */
export const cubicAt = (p0, p1, p2, p3, s) => { const u = 1 - s; return u * u * u * p0 + 3 * u * u * s * p1 + 3 * u * s * s * p2 + s * s * s * p3; };

/** De Casteljau: the cubic [x0, y0, x1, y1, x2, y2, x3, y3] split at s into [left, right]. */
export function splitCubic(Q, s) {
    const l = (a, b) => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
    const p0 = [Q[0], Q[1]], p1 = [Q[2], Q[3]], p2 = [Q[4], Q[5]], p3 = [Q[6], Q[7]];
    const a = l(p0, p1), b = l(p1, p2), c = l(p2, p3), d = l(a, b), e = l(b, c), f = l(d, e);
    return [[...p0, ...a, ...d, ...f], [...f, ...e, ...c, ...p3]];
}

/**
 * Is (px, py) inside a drawn shape grown by `pad` px? A shape is { x, y, r, label, ring }:
 * a circle of radius r, or for a label its lower-left right triangle (half-side 0.9 r); with
 * `ring` (a selection's ring, px from the centre past r) the ring's circle counts too.
 */
export function inShape(sh, px, py, pad = 0) {
    const dx = px - sh.x, dy = py - sh.y;
    if (sh.ring && Math.hypot(dx, dy) < sh.r + sh.ring + pad) return true;
    if (!sh.label) return Math.hypot(dx, dy) < sh.r + pad;
    const s = sh.r * 0.9;
    return Math.max(-s - dx, dy - s, (dx - dy) / Math.SQRT2) < pad;
}

const ARC_HALVINGS = 14;

/**
 * Where a link's curve (curveOf; `curve` is its { centre, h, h2, flip }) from shape `a` to shape `b`
 * leaves the first and enters the second, `gap` px clear of each: { c1x, c1y, c2x, c2y, t0, t1 },
 * found by halving. Null when what is left is under `minPx` long.
 */
export function arcSpan(a, b, { gap = ATLAS.arcEndGap, minPx = ATLAS.arcMinPx, curve = {} } = {}) {
    const [c1x, c1y, c2x, c2y] = curveOf(a.x, a.y, b.x, b.y, curve);
    const bx = (s) => cubicAt(a.x, c1x, c2x, b.x, s), by = (s) => cubicAt(a.y, c1y, c2y, b.y, s);
    let t0 = 0, t1 = 1;
    if (a.r > 0 || a.ring) {
        let lo = 0, hi = 0.5;
        for (let k = 0; k < ARC_HALVINGS; k++) { const m = (lo + hi) / 2; if (inShape(a, bx(m), by(m), gap)) lo = m; else hi = m; }
        t0 = hi;
    }
    if (b.r > 0 || b.ring) {
        let lo = 0.5, hi = 1;
        for (let k = 0; k < ARC_HALVINGS; k++) { const m = (lo + hi) / 2; if (inShape(b, bx(m), by(m), gap)) hi = m; else lo = m; }
        t1 = lo;
    }
    if (t1 <= t0 || Math.hypot(bx(t1) - bx(t0), by(t1) - by(t0)) < minPx) return null;
    return { c1x, c1y, c2x, c2y, t0, t1 };
}

/** The piece of the cubic a → (c1, c2) → b from u to v, as a cubic of its own: [x0, y0, c1x, c1y, c2x, c2y, x1, y1]. */
export function subCurve(a, { c1x, c1y, c2x, c2y }, b, u, v) {
    const right = splitCubic([a.x, a.y, c1x, c1y, c2x, c2y, b.x, b.y], u)[1];
    return splitCubic(right, u >= 1 ? 0 : (v - u) / (1 - u))[0];
}
