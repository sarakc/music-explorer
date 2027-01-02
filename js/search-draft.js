// A search being typed (docs/guide/collection.md): what it would match, without touching the filter,
// the address or what the page shows. Enter on the text commits it (go-list.js). Also what hides a
// thing picked in the list, and the fewest filters to let go of so it shows. Pure.
import { trackNodeIds } from './graph/atlas-lit.js';
import { favoriteTrackFilter } from './favorites-filter.js';

/** `tracks` through the engine's filter with `change` in place of its own values, the filter left as it was. */
export function filteredWith(engine, tracks, change) {
    const was = engine.state;
    engine.state = { ...was, ...change };
    try { return engine.applyFilters(tracks); } finally { engine.state = was; }
}

/** The conditions a filter state holds, each { key, label, clear } with `clear` the state without it. */
export function conditionsOf(state = {}) {
    const out = [];
    for (const [key, label] of [['genres', 'Genre'], ['subgenres', 'Subgenre'], ['tags', 'Tag'], ['artists', 'Artist'], ['albums', 'Album'], ['labels', 'Label'], ['years', 'Year'], ['keys', 'Key'], ['sources', 'Source']]) {
        if (state[key]?.length) out.push({ key, label, clear: { [key]: [] } });
    }
    // Genre and Subgenre widen one another: they go together.
    const g = out.find((c) => c.key === 'genres'), s = out.find((c) => c.key === 'subgenres');
    if (g && s) { g.label = 'Genre'; g.clear = { genres: [], subgenres: [] }; out.splice(out.indexOf(s), 1); }
    if (state.bpmRange) out.push({ key: 'bpmRange', label: 'BPM', clear: { bpmRange: null } });
    if (state.yearRange) out.push({ key: 'yearRange', label: 'Year', clear: { yearRange: null } });
    if (state.dateAddedRange) out.push({ key: 'dateAddedRange', label: 'Added', clear: { dateAddedRange: null } });
    if (state.camelotCompatible) out.push({ key: 'camelotCompatible', label: 'Camelot', clear: { camelotCompatible: false } });
    if (state.search) out.push({ key: 'search', label: `“${state.search}”`, clear: { search: '' } });
    // A compound rule is one expression: it goes whole, by name.
    if (state.rules || state.invalidFilter) out.push({ key: 'rules', label: 'Rules', clear: { rules: null, invalidFilter: false } });
    if (state.ids) out.push({ key: 'ids', label: 'Selected tracks', clear: { ids: null } });
    return out;
}

/**
 * What to let go of so one of `tracks` (a picked thing's) shows: { labels, change, fav } with `change`
 * the filter state's new values and `fav` whether ☆ goes too; null when nothing hides it. Only
 * conditions that alone hide all of them go; when it takes several together, those go in turn.
 */
export function unhide(engine, tracks, { marks = null } = {}) {
    if (!tracks.length) return null;
    const isFav = marks ? favoriteTrackFilter(marks) : null;
    const favHides = Boolean(isFav) && !tracks.some((t) => isFav(t));
    const seen = favHides || !isFav ? tracks : tracks.filter((t) => isFav(t));
    const passes = (change) => filteredWith(engine, seen, change).length > 0;
    const labels = favHides ? ['Favorites'] : [];
    let change = {};
    if (!passes(change)) {
        const all = conditionsOf(engine.state), none = Object.assign({}, ...all.map((c) => c.clear));
        // Alone, each condition with the others cleared: the ones that hide it by themselves.
        const guilty = all.filter((c) => { const rest = { ...none }; for (const k of Object.keys(c.clear)) delete rest[k]; return !passes(rest); });
        const go = [];
        for (const c of [...guilty, ...all.filter((x) => !guilty.includes(x))]) { if (passes(change)) break; change = { ...change, ...c.clear }; go.push(c); }
        labels.push(...go.map((c) => c.label));
    }
    return labels.length ? { labels, change, fav: favHides } : null;
}

/** The tracks a node stands for: its own, or everything it is credited on. */
export const tracksOfNode = (id, tracks) => (tracks || []).filter((t) => trackNodeIds(t).includes(id));
