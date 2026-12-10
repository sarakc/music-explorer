// Entity links — one markup contract + one click router for every navigable
// object in the app: artist, album, label, tag, BPM, track.
//
// Any surface that shows one of these renders it with `entityLinkHtml` and
// wires its container once with `wireEntityLinks`. Clicking then lands on
// the same destination no matter where the name appeared (Collection table,
// gig playlist, review queue, entity pages, …).
//
//   artist / album / label / tag  → that entity's page
//   bpm                           → Collection filtered to the BPM bucket
//   year / key                    → Collection filtered to that year / key
//   genre / subgenre              → Collection with that value toggled in its facet
//   track                         → the track page

import { VIEW_LABELS } from './router.js';
import { escapeHtml } from './html.js';
export { VIEW_LABELS } from './router.js';


export const ENTITY_TYPES = new Set(['artist', 'album', 'label', 'tag', 'bpm', 'year', 'key', 'genre', 'subgenre', 'track']);

/** A genre or subgenre link's facet in the filter. */
const FACET_OF = { genre: 'genres', subgenre: 'subgenres' };

/** A year a link can filter by: four digits, as `year:` in the hash holds (router.js). */
export const isFilterYear = (y) => /^\d{4}$/.test(String(y ?? '').trim()) && Number(y) >= 1000;

/** Whole-number BPM bucket: 124.6 → 124.00–124.99. Null when not a positive number. */
export function bpmBucket(bpm) {
    const n = Number(bpm);
    if (!Number.isFinite(n) || n <= 0) return null;
    const lo = Math.floor(n);
    return { min: lo, max: lo + 0.99 };
}

/**
 * Render a navigable entity as an anchor. Returns plain escaped `text` when
 * there is no name so callers never emit a dead link.
 *
 * @param {Object} o
 * @param {'artist'|'album'|'label'|'tag'|'bpm'|'year'|'key'|'genre'|'subgenre'|'track'} o.type
 * @param {string|number} o.name   Routing key: the name, or the id for tracks, or the numeric BPM.
 * @param {string} [o.artist]      Album links carry their artist for page resolution.
 * @param {string[]} [o.subgenres] A genre link that also sets these subgenres ("Genre: Subgenre" as one link).
 * @param {string} [o.text]        Display text. Defaults to the name (rounded for BPM).
 * @param {string} [o.extraClass]
 * @param {string} [o.title]
 */
export function entityLinkHtml({ type, name, artist = '', subgenres = [], text, extraClass = '', title } = {}) {
    const key = name == null ? '' : String(name).trim();
    const display = text != null ? String(text) : (type === 'bpm' ? String(Math.round(Number(key))) : key);
    if (!key || !ENTITY_TYPES.has(type) || (type === 'year' && !isFilterYear(key))) return escapeHtml(display);
    const cls = `entity-link entity-link--${type}${extraClass ? ` ${extraClass}` : ''}`;
    const artistAttr = type === 'album' && artist ? ` data-entity-artist="${escapeHtml(artist)}"` : '';
    const subs = type === 'genre' ? subgenres.map((v) => String(v).trim()).filter(Boolean) : [];
    const subAttr = subs.length ? ` data-entity-subgenres="${escapeHtml(subs.join('|'))}"` : '';
    const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
    return `<a href="#" class="${cls}" data-entity-type="${type}" data-entity-name="${escapeHtml(key)}"${artistAttr}${subAttr}${titleAttr}>${escapeHtml(display)}</a>`;
}

/** Resolve the entity link at or above `el`, or null. */
export function readEntityLink(el) {
    const link = el && typeof el.closest === 'function' ? el.closest('[data-entity-type]') : null;
    if (!link) return null;
    const { entityType: type, entityName: name = '', entityArtist: artist = '', entitySubgenres } = link.dataset || {};
    return entitySubgenres ? { type, name, artist, subgenres: entitySubgenres } : { type, name, artist };
}

/**
 * `filter` with a genre or subgenre link's value toggled in its facet (a copy; `filter` is left alone).
 * A facet adds the value, or removes it when it is there. A "Genre: Subgenre" link (`subgenres`)
 * sets the genre and its subgenres in place of the ones there, or removes them when all are there.
 */
export function withFacetToggled(filter, cat, value, { subgenres = [] } = {}) {
    const next = { ...filter };
    const list = (k) => (Array.isArray(next[k]) ? [...next[k]] : []);
    if (cat === 'genres' && subgenres.length) {
        const genres = list('genres'), subs = list('subgenres');
        const on = genres.includes(value) && subgenres.every((s) => subs.includes(s));
        next.genres = on ? genres.filter((g) => g !== value) : [value];
        next.subgenres = on ? subs.filter((s) => !subgenres.includes(s)) : [...subgenres];
        return next;
    }
    const values = list(cat);
    next[cat] = values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
    return next;
}

/** A link's subgenres: a list, or pipe-joined as `data-entity-subgenres` and `data-subgenres` hold them. */
const subgenreList = (v) => (Array.isArray(v) ? v : String(v ?? '').split('|')).map((s) => String(s).trim()).filter(Boolean);

/** Route a resolved link to the app. Returns true when something was opened. */
export function openEntity(app, link) {
    if (!app || !link || !link.name) return false;
    const { type, name, artist } = link;
    switch (type) {
        case 'artist': case 'label': case 'tag': app.navigate({ view: type, name }); return true;
        case 'album': app.navigate({ view: 'album', name, artist: artist || '' }); return true;
        case 'track': app.navigate({ view: 'track', id: name }); return true;
        case 'bpm': {
            const bpm = Number(name);
            if (!Number.isFinite(bpm) || bpm <= 0) return false;
            app.filterCollectionByBpm(bpm);
            return true;
        }
        case 'year': {
            if (!isFilterYear(name)) return false;
            app.filterCollectionByYear(Number(name));
            return true;
        }
        case 'key': app.filterCollectionByKey(String(name).trim()); return true;
        case 'genre': case 'subgenre': {
            const value = String(name).trim();
            if (!value) return false;
            const subgenres = type === 'genre' ? subgenreList(link.subgenres) : [];
            app.filterCollectionByFacet(FACET_OF[type], value, subgenres.length ? { subgenres } : undefined);
            return true;
        }
        default: return false;
    }
}

/**
 * Install one delegated click handler on `root`. Clicks on entity links are
 * routed through `openEntity` and swallowed so row-level handlers (drag,
 * select, expand) don't also fire. Returns an unsubscribe function.
 */
export function wireEntityLinks(root, app) {
    if (!root || typeof root.addEventListener !== 'function') return () => {};
    const onClick = (e) => {
        const link = readEntityLink(e.target);
        if (!link) return;
        e.preventDefault();
        e.stopPropagation();
        openEntity(app, link);
    };
    root.addEventListener('click', onClick);
    return () => root.removeEventListener('click', onClick);
}
