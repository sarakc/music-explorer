import { leadArtistId } from './credits-graph.js';
import { itemColour } from './kind-glyph.js';
import { nodeHexes } from './graph/atlas-look.js';
import { AtlasData } from './graph/atlas-data.js';

const WIDTH = 72, LEAST = 3; // px: the bar at its longest (playlists.css), and a genre with its gap at its narrowest

/** A playlist's genres, in the order of their colours: [{ name, hue, fill, count }], the ones with no colour last. */
export function barGenres(tracks) {
    const by = new Map();
    for (const { name, hue, fill } of tracks) {
        const g = by.get(name);
        if (g) g.count++; else by.set(name, { name, hue, fill, count: 1 });
    }
    return [...by.values()].sort((a, b) => (a.hue ?? Infinity) - (b.hue ?? Infinity));
}

/** Where each genre starts and ends (0–1) on a bar `px` long. None is dropped: a small one keeps a sliver, and the others give way. */
export function barStops(genres, px = WIDTH) {
    const all = genres.reduce((n, g) => n + g.count, 0), least = Math.min(LEAST / px, 1 / (genres.length || 1));
    let at = 0;
    return genres.map((g, i) => {
        const from = at;
        at = i === genres.length - 1 ? 1 : at + least + (1 - genres.length * least) * (g.count / all);
        return { fill: g.fill, from, to: at };
    });
}

/** What the hint says: "Techno 24 · House 9 · Electro 4", most tracks first. */
export const barWords = (genres) => [...genres].sort((a, b) => b.count - a.count).map((g) => `${g.name} ${g.count.toLocaleString()}`).join(' · ');

/** The bar's paint, with 1px of the list's ground between two genres. */
function barFill(stops) {
    const pc = (n) => `${+(100 * n).toFixed(2)}%`;
    return `linear-gradient(to right, ${stops.map(({ fill, from, to }, i) => (i === stops.length - 1 ? `${fill} ${pc(from)} 100%`
        : `${fill} ${pc(from)} calc(${pc(to)} - 1px), transparent calc(${pc(to)} - 1px) ${pc(to)}`)).join(', ')})`;
}

/** The map's data, for its colours: loaded already, or read now; null when it can't be. */
export async function mapAtlas(app) {
    const loaded = app._atlasView?.atlas || new AtlasData({ fetchJson: async () => null }).atlas;
    if (loaded) return loaded;
    try { return (await app.panel?.atlasForNear?.()) || null; } catch { return null; }
}

export async function paintPlaylistBars(list, { records, app, stale }) {
    if (!list) return;
    const atlas = await mapAtlas(app);
    if (!atlas || stale() || !list.isConnected) return;
    const lanes = new Map(), largest = new Map();
    for (const gig of records) {
        const group = gig.standalone ? null : gig.id;
        for (const lane of gig.playlists || []) {
            if (lane.isBpmRoll || !lane.trackIds?.length) continue;
            largest.set(group, Math.max(largest.get(group) || 0, lane.trackIds.length));
            lanes.set(`${gig.id}|${lane.id}`, { group, ids: lane.trackIds });
        }
    }
    const onAtlas = key => atlas.byId.has(key);
    const known = new Map();
    /** A track's genre as the map colours it: its own, or its artist's; off the map, its tag, in grey. */
    function genreOf(id) {
        if (!known.has(id)) {
            const track = app._trackById?.(String(id));
            let key = 'track:' + id;
            if (!onAtlas(key)) key = leadArtistId(track?.artist, onAtlas);
            const sub = atlas.byId.get(key)?.subgenre, hue = atlas.subgenres?.get(sub)?.hue, own = Number.isFinite(hue);
            // A node with no subgenre still has a colour; without a hue of its own it sorts last.
            const fill = own ? nodeHexes({ hue, share: 1 }, false).fill : itemColour(atlas, key)?.fill;
            const name = ((own && sub) || track?.genre || '').split(':').pop().trim();
            known.set(id, { name: name || 'No genre', hue: own ? hue : null, fill: fill ?? 'var(--text-faint)' });
        }
        return known.get(id);
    }
    for (const row of list.querySelectorAll('[data-drop]')) {
        const lane = lanes.get(row.dataset.drop);
        if (!lane) continue;
        const genres = barGenres(lane.ids.map(genreOf)), share = lane.ids.length / largest.get(lane.group);
        const stops = barStops(genres, Math.max(WIDTH * share, LEAST * genres.length));
        const bar = list.ownerDocument.createElement('span');
        bar.className = 'pl-bar';
        bar.setAttribute('role', 'img');
        bar.setAttribute('aria-label', barWords(genres));
        bar.style.setProperty('--bar-length', 100 * share + '%');
        bar.style.setProperty('--bar-least', `${Math.min(WIDTH, LEAST * genres.length)}px`);
        bar.style.setProperty('--bar-fill', barFill(stops));
        row.querySelector('.pl-count').before(bar);
    }
}
