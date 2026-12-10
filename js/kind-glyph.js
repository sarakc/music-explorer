// One set of kind shapes (artist, label, tag, album, track) as SVG, for the map and the lists.

import { nodeHexes } from './graph/atlas-look.js';
import { leadArtistId } from './credits-graph.js';

// The kinds in the order Collection's tabs have them, tracks last.
export const KIND_ORDER = ['artist', 'album', 'label', 'tag', 'track'];

const NEUTRAL = 'var(--text-faint)';
const n = (v) => +Number(v).toFixed(2);

const DASH = 'stroke-dasharray="1.9 1.3"';

/** One shape centred on (x, y), about r in radius. No colour: neutral. Not owned: an outline. Proposed: a dashed outline (a tag or label offered, not yet on the track). */
export function markSvg(type, x, y, r, { fill = null, soft = null, owned = true, proposed = false } = {}) {
    const c = fill || NEUTRAL;
    if (proposed && type === 'tag') return `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="none" stroke="${c}" stroke-width="1.3" ${DASH}/>`;
    if (proposed && type === 'label') {
        const k = r * 1.25;
        return `<path d="M${n(x - k)} ${n(y + k)} L${n(x - k)} ${n(y - k)} L${n(x + k)} ${n(y + k)} Z" fill="none" stroke="${c}" stroke-width="1.3" stroke-linejoin="round" ${DASH}/>`;
    }
    const paint = owned ? `fill="${c}"` : `fill="var(--bg)" stroke="${c}" stroke-width="${type === 'track' ? 1 : 1.4}"`;
    if (type === 'label') {
        const k = r * 1.25;
        return `<path d="M${n(x - k)} ${n(y + k)} L${n(x - k)} ${n(y - k)} L${n(x + k)} ${n(y + k)} Z" ${paint}/>`;
    }
    if (type === 'tag') {
        return `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${owned ? (soft || 'var(--bg)') : 'var(--bg)'}" stroke="${c}" stroke-width="1.2"/>`
            + `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r * 0.38)}" fill="${c}"/>`;
    }
    if (type === 'album') {
        const paintAlbum = owned ? `fill="${soft || c}"` : paint;
        return `<rect x="${n(x - r)}" y="${n(y - r)}" width="${n(2 * r)}" height="${n(2 * r)}" rx="1.5" ${paintAlbum}/>`;
    }
    if (type === 'track') {
        return `<rect x="${n(x - 1.2 * r)}" y="${n(y - 1.4)}" width="${n(2.4 * r)}" height="2.8" rx="1.4" ${paint}/>`;
    }
    return `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" ${paint}/>`;
}

/** The 12px list glyph for a kind. */
export function glyphSvg(type, { fill = null, soft = null, owned = true, proposed = false } = {}) {
    return `<svg class="kg" viewBox="0 0 12 12" aria-hidden="true">${markSvg(type, 6, 6, type === 'label' ? 3.6 : 4, { fill, soft, owned, proposed })}</svg>`;
}

/** The item's atlas colour ({ fill, soft, deep } as hex, by day), or null with no node or no hue. */
export function itemColour(atlas, id) {
    const node = atlas?.byId?.get(id);
    if (!node) return null;
    const hue = atlas.subgenres?.get(node.subgenre)?.hue;
    if (hue == null) return null;
    return nodeHexes({ hue, share: node.share ?? 1 }, false);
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
