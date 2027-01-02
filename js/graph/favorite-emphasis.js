// Emphasize favorites (☆ among the map's tools, Map settings): what is not a favorite steps back, its mark, name and
// faint lines (ATLAS.favorites…), and a favorite keeps full strength in a stronger shade of its own hue. Ink alone: no mark
// is hidden, moved, resized or ringed. With a pick the pick's rules lead, and a favorite outside it fades a step less. It is
// apart from the ☆ filter, which leaves the rest out: either can be on, off or both. Display alone: it never reaches a
// score, a result, a count or what plays. Pure but for the stored choice.
import { ATLAS } from './atlas-config.js';
import { fitChroma, nodeOklch, oklchRgb, quietOklch } from './atlas-look.js';
import { litSet } from './atlas-lit.js';

/** How much stronger: first tries, to be settled by hand. Lightness moves away from the ground, down on Light and up on Night sky. */
export const FAVORITE_INK = Object.freeze({
    l: 0.1,          // oklch lightness, in the clear
    lNight: 0.08,
    c: 1.25,         // chroma × this, fitted to sRGB
    quietL: 0.08,    // the same, faded round a pick
    quietLNight: 0.06,
});

const KEY = 'umm.atlasFavorites';
const local = (storage) => (storage === undefined ? globalThis.localStorage : storage);

/** Are favorites emphasized? This browser's choice, off to start. */
export function readFavoritesOut(storage) { try { return local(storage)?.getItem(KEY) === '1'; } catch (_) { return false; } }
export function writeFavoritesOut(on, storage) {
    try { if (on) local(storage)?.setItem(KEY, '1'); else local(storage)?.removeItem(KEY); } catch (_) { /* a preference only */ }
    return Boolean(on);
}

/** A mark's emphasized shade and what it fades to round a pick (oklch): its own hue, a step farther from the ground. */
export function favoriteOklch(look, night = false) {
    const own = nodeOklch(look, night), quiet = quietOklch(own, night), F = FAVORITE_INK, up = night ? 1 : -1;
    const step = (o, d) => fitChroma({ l: o.l + up * d, c: Math.max(ATLAS.hueFloor, o.c * F.c), h: o.h });
    return { fill: step(own, night ? F.lNight : F.l), quiet: step(quiet, night ? F.quietLNight : F.quietL) };
}

/**
 * How quiet a mark's ink stands while favorites are emphasized, 0 to 1. `back`: what the map alone asks of it (a pick,
 * Discover at rest). `picked`: how far a pick leads, 0 to 1. `lift`: how far the mark is brought forward.
 */
export function favoriteQuiet(back, { favorite, picked = 0, lift = 0, night = false }) {
    if (favorite) return back * ATLAS.favoritesPicked * picked;
    return Math.max(back, (night ? ATLAS.favoritesRestNight : ATLAS.favoritesRest) * (1 - picked) * (1 - lift));
}

/** The same for a name's ink: × `fade`, what the map alone leaves it. */
export function favoriteNameInk(fade, { favorite, picked = 0 }) {
    if (favorite) return 1 - (1 - fade) * ATLAS.favoritesPicked * picked;
    return Math.min(fade, 1 - (1 - ATLAS.favoritesRestNames) * (1 - picked));
}

/**
 * The favorites' inks by atlas index ({ css, rgb, quiet }), or null when none is on the map: what is a favorite, and the
 * artist of a favorite album or track, as the map counts favorites everywhere (litSet). `looks`: nodeLooks(atlas).
 */
export function favoriteInks({ favorites = null, tracks = [], atlas = null, looks = [], night = false } = {}) {
    if (!favorites?.length || !atlas) return null;
    const out = new Map(), made = new Map();
    for (const id of litSet({ tracks, favorites })) {
        const n = atlas.byId.get(id), look = n && looks[n.i];
        if (!look) continue;
        const key = `${look.hue}|${look.share}`;
        if (!made.has(key)) { const o = favoriteOklch(look, night), rgb = oklchRgb(o.fill); made.set(key, { css: `rgb(${rgb.join(',')})`, rgb, quiet: oklchRgb(o.quiet) }); }
        out.set(n.i, made.get(key));
    }
    return out.size ? out : null;
}
