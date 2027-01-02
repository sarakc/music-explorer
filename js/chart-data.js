// What Charts' cards draw from the counts (charts.js), and the colours of the genre slices. Pure.

const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const linear = (hex) => rgbOf(hex).map((v) => v / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const mix = (a, b, t) => { const to = rgbOf(b); return `#${rgbOf(a).map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0')).join('')}`; };

/** WCAG contrast of two #rrggbb. */
export function contrast(a, b) {
    const [hi, lo] = [a, b].map((h) => linear(h).reduce((n, c, i) => n + c * [0.2126, 0.7152, 0.0722][i], 0)).sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

/** How far apart two #rrggbb look (OKLab). */
export function apart(a, b) {
    const [p, q] = [a, b].map((hex) => {
        const [r, g, u] = linear(hex);
        const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * u), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * u), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * u);
        return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
    });
    return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/** The least contrast a slice has on its card. */
export const SLICE_CONTRAST = 2.4;

/**
 * The slices' colours where the map has none: the theme's own (`palette`, #rrggbb), then shades of them toward its
 * text, up to `most`. One too near the card's ground is taken toward the text until it reads; none looks like another.
 */
export function themeShades({ palette, text, ground }, most = 8) {
    const out = [];
    for (const t of [0, 0.3, 0.55, 0.15, 0.75]) {
        for (const base of palette) {
            let c = mix(base, text, t);
            for (let k = 1; k <= 20 && contrast(c, ground) < SLICE_CONTRAST; k++) c = mix(base, text, Math.min(1, t + k / 20));
            if (out.length < most && out.every((o) => apart(o, c) >= 0.06)) out.push(c);
        }
    }
    return out;
}

const hueGap = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

/**
 * Each genre's hue on the map: that of its biggest subgenre standing `room` degrees or more from the hues of the genres
 * before it in `order`; one with no such subgenre has none. `subgenres` is the map's ("Genre: Part" → { hue, tracks }).
 */
export function genreHues(order, subgenres, room = 36) {
    const own = new Map(), out = new Map();
    for (const [name, s] of subgenres || []) {
        if (!Number.isFinite(s.hue)) continue;
        const genre = name.split(':')[0].trim();
        own.set(genre, [...(own.get(genre) || []), s]);
    }
    for (const genre of order) {
        const clear = (own.get(genre) || []).sort((a, b) => (b.tracks || 0) - (a.tracks || 0)).find((s) => [...out.values()].every((h) => hueGap(h, s.hue) >= room));
        if (clear) out.set(genre, clear.hue);
    }
    return out;
}

/**
 * Each name's slot, from 0. A name keeps the slot of its place in `order` (the whole library's genres, most tracks
 * first), so a filter does not repaint it; one whose slot is taken by a name before it takes the next free.
 */
export function sliceSlots(names, order = names, slots = 8) {
    const rank = new Map(order.map((n, i) => [n, i])), taken = new Set(), out = new Map();
    for (const name of [...names].sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity))) {
        let at = (rank.get(name) ?? out.size) % slots;
        for (let i = 0; i < slots && taken.has(at); i++) at = (at + 1) % slots;
        taken.add(at); out.set(name, at);
    }
    return names.map((n) => out.get(n));
}

/** Which of `colours` (#rrggbb, or null) look close to a bigger slice's (`sizes`): stripes back those up. */
export const nearColours = (colours, sizes, near = 0.055) => colours.map((c, i) => c != null && colours.some((x, j) => x != null
    && (sizes[j] > sizes[i] || (sizes[j] === sizes[i] && j < i)) && apart(x, c) < near));

const DECADE = /^(\d{3})0s$/;
/** Is a track's year in `value`, a year ("1995") or a decade ("1990s")? */
export const inYears = (year, value) => { const d = DECADE.exec(value); return d ? Math.floor(Number(year) / 10) === Number(d[1]) : String(year) === String(value); };
/** A year's or a decade's first and last year. */
export function yearsOf(value) {
    const d = DECADE.exec(value), from = d ? Number(d[1]) * 10 : Number(value);
    return { from, to: d ? from + 9 : from };
}

/** Released's bars: one per decade from the first with a track to the last; with a single decade, its years. */
export function releasedBars(yearKeys, yearCount) {
    if (!yearKeys.length) return [];
    const first = Math.min(...yearKeys), last = Math.max(...yearKeys), tens = (y) => Math.floor(y / 10) * 10;
    if (tens(first) === tens(last)) {
        return Array.from({ length: last - first + 1 }, (_, i) => ({ key: String(first + i), count: yearCount[first + i] || 0 }));
    }
    const out = [];
    for (let d = tens(first); d <= last; d += 10) {
        out.push({ key: `${d}s`, count: yearKeys.reduce((n, y) => n + (tens(y) === d ? yearCount[y] || 0 : 0), 0) });
    }
    return out;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** The names under Added's bars: every month in a year or less, with the year under the first of it; over that, the years alone. */
export function addedNames(months) {
    return months.map(({ month }, i) => {
        const [y, m] = month.split('-'), starts = i === 0 || months[i - 1].month.slice(0, 4) !== y;
        if (months.length > 12) return starts ? y : '';
        return starts ? [MONTHS[m - 1], y] : MONTHS[m - 1];
    });
}
