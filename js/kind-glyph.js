// One set of kind shapes (artist, label, tag, album, track, and the gig's mark) as SVG, for the map and the lists.

import { nodeHexes, nodeLooks } from './graph/atlas-look.js';
import { leadArtistId } from './credits-graph.js';

// The kinds in the order Collection's tabs have them, tracks last.
export const KIND_ORDER = ['artist', 'album', 'label', 'tag', 'track'];

const NEUTRAL = 'var(--text-faint)';
const n = (v) => +Number(v).toFixed(2);

const DASH = 'stroke-dasharray="1.9 1.3"';

/** A diamond's path centred on (x, y), `d` from the centre to each point. */
const diamond = (x, y, d) => `M${n(x)} ${n(y - d)} L${n(x + d)} ${n(y)} L${n(x)} ${n(y + d)} L${n(x - d)} ${n(y)} Z`;

/** A track: a small soft disc (its map's far disc), a fainter rim round a stronger core, no outline; not owned, fainter still. */
export const trackDisc = (x, y, r, c, owned = true) => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(0.85 * r)}" fill="${c}" opacity="${owned ? '.4' : '.2'}"/><circle cx="${n(x)}" cy="${n(y)}" r="${n(0.55 * r)}" fill="${c}" opacity="${owned ? '.6' : '.3'}"/>`;

/** A New track: a ring, the only mark drawn as an outline round an empty centre. */
export const newRing = (x, y, r, c) => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(0.62 * r)}" fill="none" stroke="${c}" stroke-width="1.3"/>`;

/**
 * One shape centred on (x, y), about r in radius (a tag is a diamond), filled, no outline. No
 * colour: neutral. `fresh`: a New track's ring. Not owned: an outline (a track: its disc, fainter).
 * Proposed: a dashed outline (a tag or label offered, not yet on the track).
 */
export function markSvg(type, x, y, r, { fill = null, soft = null, owned = true, proposed = false, fresh = false } = {}) {
    const c = fill || NEUTRAL;
    if (type === 'track') return fresh ? newRing(x, y, r, c) : trackDisc(x, y, r, c, owned);
    if (proposed && type === 'tag') return `<path d="${diamond(x, y, r * 1.15)}" fill="none" stroke="${c}" stroke-width="1.3" stroke-linejoin="round" ${DASH}/>`;
    if (proposed && type === 'label') {
        const k = r * 1.25;
        return `<path d="M${n(x - k)} ${n(y + k)} L${n(x - k)} ${n(y - k)} L${n(x + k)} ${n(y + k)} Z" fill="none" stroke="${c}" stroke-width="1.3" stroke-linejoin="round" ${DASH}/>`;
    }
    const paint = owned ? `fill="${c}"` : `fill="var(--bg)" stroke="${c}" stroke-width="1.4"`;
    if (type === 'label') {
        const k = r * 1.25;
        return `<path d="M${n(x - k)} ${n(y + k)} L${n(x - k)} ${n(y - k)} L${n(x + k)} ${n(y + k)} Z" ${paint}/>`;
    }
    if (type === 'tag') return `<path d="${diamond(x, y, r * 1.15)}" ${paint} stroke-linejoin="round"/>`;
    if (type === 'album') {
        const paintAlbum = owned ? `fill="${soft || c}"` : paint;
        return `<rect x="${n(x - r)}" y="${n(y - r)}" width="${n(2 * r)}" height="${n(2 * r)}" rx="1.5" ${paintAlbum}/>`;
    }
    if (type === 'gig') return gigMark(x, y, r, c);
    return `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" ${paint}/>`;
}

/** A gig: a crate of playlists, three rows of a dot and a line, the middle dot an outline. Never on the map. */
function gigMark(x, y, r, c) {
    const k = r / 6, dot = n(1.5 * k), cx = n(x - 5 * k), from = n(x - 1.5 * k), to = n(x + 6 * k);
    const ys = [y - 4 * k, y, y + 4 * k].map(n);
    return `<circle cx="${cx}" cy="${ys[0]}" r="${dot}" fill="${c}"/>`
        + `<circle cx="${cx}" cy="${ys[1]}" r="${dot}" fill="none" stroke="${c}" stroke-width="${n(1.1 * k)}"/>`
        + `<circle cx="${cx}" cy="${ys[2]}" r="${dot}" fill="${c}"/>`
        + `<path d="${ys.map((yy) => `M${from} ${yy}h${n(to - from)}`).join('')}" stroke="${c}" stroke-width="${n(1.4 * k)}" stroke-linecap="round"/>`;
}

/** The 12px list glyph for a kind. */
export function glyphSvg(type, { fill = null, soft = null, owned = true, proposed = false, fresh = false } = {}) {
    return `<svg class="kg" viewBox="0 0 12 12" aria-hidden="true">${markSvg(type, 6, 6, type === 'label' ? 3.6 : 4, { fill, soft, owned, proposed, fresh })}</svg>`;
}

/** The item's colour on the map ({ fill, soft, deep } as hex, by day; nodeLooks), or null with no node. */
export function itemColour(atlas, id) {
    const node = atlas?.byId?.get(id);
    if (!node) return null;
    return nodeHexes(nodeLooks(atlas)[node.i], false);
}

/**
 * A compilation's subgenre (it has no artist to take one from): the commonest among its
 * tracks' lead artists on the atlas, each track counted once; ties to the name first in
 * order. Null when none of its artists is on the atlas.
 */
export function albumSubgenre(atlas, tracks) {
    const counts = new Map(), isOnAtlas = (id) => Boolean(atlas?.byId?.has(id));
    for (const t of tracks || []) {
        const sub = atlas?.byId?.get(leadArtistId(t?.artist, isOnAtlas))?.subgenre;
        if (sub && atlas.subgenres?.has(sub)) counts.set(sub, (counts.get(sub) || 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null;
}

/** A compilation's colour ({ fill, soft, deep }, by day) from albumSubgenre, or null. */
export function albumColour(atlas, tracks) {
    const hue = atlas?.subgenres?.get(albumSubgenre(atlas, tracks))?.hue;
    return hue == null ? null : nodeHexes({ hue, share: 1 }, false);
}
