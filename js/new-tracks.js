// New: tracks whose Comments hold the install's word (setting `exploreme_tag`, stash.js). A
// public snapshot's rows carry `is_new` instead, since Comments never publish. With no word,
// nothing is New and Show has no New row. Show › New is All (the default), Hide or Only, kept
// with Show's kinds (atlas-options.js); it narrows Collection's table, its map and every play
// drawn from them (a node's ▶, the walk, Random, Info's ▶, the queue's Collection). The
// pinned Stashed filter lists every stashed track, New or not.
import { isExploremeTrack, collectionTracks } from './stash.js';
import { readShow, writeShow, NEW_CHOICES } from './graph/atlas-options.js';
import { supports } from './capabilities.js';

export { NEW_CHOICES };
export const NEW_LABELS = Object.freeze({ all: 'All tracks', hide: 'Hide New', only: 'Only New' });
// Each choice drawn as the map marks tracks: a New one a ring, any other a dot.
const DOT = (x) => `<circle cx="${x}" cy="8" r="3.4" fill="currentColor"/>`, RING = (x) => `<circle cx="${x}" cy="8" r="3" fill="none" stroke="currentColor" stroke-width="1.6"/>`;
const NEW_MARKS = { all: [22, DOT(6) + RING(16)], only: [16, RING(8)], hide: [16, DOT(8)] };
const NEW_ORDER = ['all', 'only', 'hide'];

export const isNewTrack = (t) => t?.is_new === true || isExploremeTrack(t);

/** Whether New shows: the install has its word (the viewer: its rows carry `is_new`). */
export const hasNew = () => supports('exploreme');

/** Show › New now: 'all' where New doesn't show. */
export const newChoice = (show = readShow()) => (hasNew() && NEW_CHOICES.includes(show?.new) ? show.new : 'all');

/** The rows a choice keeps, as a predicate; null for All. */
export function newFilter(choice = newChoice()) {
    if (choice === 'hide') return (t) => !isNewTrack(t);
    if (choice === 'only') return isNewTrack;
    return null;
}

/** `tracks` narrowed by Show › New. */
export function byNew(tracks, choice = newChoice()) {
    const keep = newFilter(choice);
    return keep ? (tracks || []).filter(keep) : tracks || [];
}

/** Collection's rows as Show › New has them: stashed rows out (only them under Stashed, New or not). */
export function shownTracks(rawTracks, { includeStashed = false, choice = newChoice() } = {}) {
    const rows = collectionTracks(rawTracks, { includeStashed });
    return includeStashed ? rows : byNew(rows, choice);
}

/** The map's New marks, each drawn as a ring: the node ids of the New tracks among `tracks`. */
export function newNodeIds(tracks) {
    const out = new Set();
    for (const t of tracks || []) if (t?.id != null && isNewTrack(t)) out.add(`track:${t.id}`);
    return out;
}

/** The New row in Show's menu: its three choices as radios (`data-show-new`), each its marks, named on hover. */
export function newRowHtml(choice = newChoice()) {
    const pick = (value) => { const [w, marks] = NEW_MARKS[value]; return `<label class="show-new-pick${value === choice ? ' is-on' : ''}" title="${NEW_LABELS[value]}"><input type="radio" name="showNew" value="${value}" aria-label="${NEW_LABELS[value]}" data-show-new${value === choice ? ' checked' : ''}><svg width="${w}" height="16" viewBox="0 0 ${w} 16" aria-hidden="true">${marks}</svg></label>`; };
    return `<div class="show-row show-new" role="radiogroup" aria-label="New"><span class="show-name">New</span><span class="show-new-picks">${NEW_ORDER.map(pick).join('')}</span></div>`;
}

/**
 * A pick in Show's New row: stored with Show's kinds, the map's own Show follows, the menus
 * are drawn again and the view on screen reloads in place (`app._reloadHeaderView`).
 */
export function installNewChoice(app, { doc = globalThis.document } = {}) {
    doc?.addEventListener('change', (e) => {
        const input = e.target;
        if (!input?.matches?.('[data-show-new]') || !input.checked) return;
        const value = input.value;
        if (!NEW_CHOICES.includes(value) || value === newChoice()) return;
        writeShow({ ...readShow(), new: value });
        const atlas = app._atlasView;
        if (atlas?.show) atlas.show = { ...atlas.show, new: value };
        app._kindMenu?.sync();
        app._phoneCard?.kind?.sync();
        atlas?._showMenu?.sync();
        app._reloadHeaderView?.();
    });
}
