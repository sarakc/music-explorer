// What Discover's Map and Table both show (docs/guide/map-and-discover.md): one payload of music you
// don't own, as rows of one kind that pass the filter. Nothing owned is ever a row: the server leaves
// it out, and what it couldn't tell for certain says so (`uncertain`). Pure.
//
//   snapshot  normalizeDiscover(payload): { seed, seededFrom, rows, anchors, sources, stale }
//   result    discoverResults(snapshot, { kind, filter, unknown }): the rows, what the filter had to
//             leave alone (`paused`), and how many rows it couldn't judge (`unknowns`)
export const DISCOVER_KINDS = ['release', 'artist', 'label'];
export const KIND_WORDS = { release: ['release', 'releases'], artist: ['artist', 'artists'], label: ['label', 'labels'] };
const SOURCE_NAMES = { discogs: 'Discogs', bandcamp: 'Bandcamp', musicbrainz: 'MusicBrainz' };

/** The kind of result for a Collection kind: artists and labels keep theirs, the rest find releases. */
export const kindForCollection = (kind) => (kind === 'artist' || kind === 'label' ? kind : 'release');
/** "Releases for Tracks" where Collection's own kind isn't one Discover has; else "Artists". */
export function kindLabel(kind, from = null) {
    const word = { release: 'Releases', artist: 'Artists', label: 'Labels' }[kind] || 'Releases';
    const was = { album: 'Albums', track: 'Tracks', tag: 'Tags' }[from];
    return kind === 'release' && was ? `${word} for ${was}` : word;
}

/** How strong a row's evidence is: its rank within its own source, else its score. */
export const strength = (n) => Number(n?.rank ?? n?.score) || 0;
const byStrength = (a, b) => strength(b) - strength(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const CREDITS = /\s*(?:,|&|\+|\/|\bvs\b\.?|\bfeat\b\.?|\bft\.)\s*/i;
const credits = (s) => [...new Set([norm(s), ...String(s || '').split(CREDITS).map(norm)].filter(Boolean))];

/** Where each source stands: unchecked, off, loading, ready, exhausted, deferred or failed. */
export function sourceStates({ discogs = null, sources = {}, rows = [] } = {}) {
    const held = (key) => rows.filter((r) => r.sources.some((s) => s.source === key)).length;
    const out = [];
    if (discogs) {
        const busy = (discogs.missing || []).length + (discogs.refreshing || []).length;
        out.push(['discogs', discogs.state === 'disconnected' ? 'off' : discogs.state === 'paused' ? 'deferred' : busy ? 'loading' : 'done']);
    }
    for (const key of ['bandcamp', 'musicbrainz']) if (sources?.[key]) out.push([key, { none: 'unchecked', off: 'off', loading: 'loading', paused: 'deferred', failed: 'failed', done: 'done' }[sources[key].state] || 'unchecked']);
    return out.map(([key, state]) => {
        const found = held(key);
        return { key, name: SOURCE_NAMES[key], found, state: state === 'done' ? (found ? 'ready' : 'exhausted') : state, ...(sources?.[key]?.retryAt ? { retryAt: sources[key].retryAt } : {}) };
    });
}

/** `{ pending, failed, complete }`: `complete` only when every source that is on has answered. */
export function coverageOf(sources = []) {
    const pending = sources.filter((s) => s.state === 'loading' || s.state === 'deferred').length, failed = sources.filter((s) => s.state === 'failed').length;
    const answered = sources.filter((s) => s.state === 'ready' || s.state === 'exhausted').length;
    return { pending, failed, complete: !pending && !failed && answered > 0 };
}

/** One payload (a focus's, or the favorites' home) as rows. Provider ids are the row keys; the same id is one row. */
export function normalizeDiscover(payload, { stale = false } = {}) {
    const byId = new Map();
    for (const n of payload?.outside || []) {
        if (!n?.id || !DISCOVER_KINDS.includes(n.type)) continue;
        const had = byId.get(n.id);
        const sources = [...(had?.sources || [])];
        for (const s of n.sources || []) if (!sources.some((x) => x.source === s.source && x.id === s.id)) sources.push(s);
        if (!sources.length && /^release:discogs:/.test(n.id)) sources.push({ source: 'discogs', id: n.id.split(':')[2] });
        else if (n.discogsId && !sources.some((s) => s.source === 'discogs')) sources.unshift({ source: 'discogs', id: String(n.discogsId), url: `https://www.discogs.com/${n.type}/${n.discogsId}` });
        byId.set(n.id, {
            ...n, ...Object.fromEntries(Object.entries(had || {}).filter(([, v]) => v != null && v !== '')), ...(had ? { score: Math.max(had.score || 0, n.score || 0), rank: Math.max(strength(had), strength(n)) } : {}),
            name: n.title || n.name || '', reasons: [...(had?.reasons || []), ...(n.reasons || [])], sources,
            year: Number(had?.year || n.year) || null, uncertain: n.ownership === 'uncertain' || had?.uncertain === true,
        });
    }
    const rows = [...byId.values()].sort(byStrength);
    return {
        seed: payload?.focus || null, seededFrom: payload?.seed?.from || null, noSeed: Boolean(payload?.noSeed), select: payload?.select || null,
        rows, anchors: payload?.focus ? [payload.focus] : payload?.anchors || [],
        sources: sourceStates({ discogs: payload?.discogs, sources: payload?.sources, rows }), stale,
    };
}

// What each kind can be judged by. Everything else in the filter is left alone and named.
const READS = {
    release: { artists: (r) => credits(r.artist), labels: (r) => credits(r.label), albums: (r) => [norm(r.name)], year: (r) => r.year },
    artist: { artists: (r) => [norm(r.name)] },
    label: { labels: (r) => [norm(r.name)] },
};
const NAMES = { artists: 'Artist', labels: 'Label', albums: 'Album', genres: 'Genre', subgenres: 'Subgenre', tags: 'Tags', sources: 'Source', keys: 'Key', years: 'Year', yearRange: 'Year', bpmRange: 'BPM', camelotCompatible: 'Camelot', dateAddedRange: 'Added', rules: 'Rules', fav: 'Favorites', ids: 'List' };
const FACETS = ['artists', 'labels', 'albums', 'genres', 'subgenres', 'tags', 'sources', 'keys', 'years'];
const span = (r) => { const n = (v) => (v === '' || v == null ? null : Number(v)); const lo = n(r?.min), hi = n(r?.max); return lo == null && hi == null ? null : [lo ?? -Infinity, hi ?? Infinity]; };

/**
 * The filter as this kind can use it: { tests: [{ field, judge(row) → true | false | null }], paused: [field], any }.
 * null is "not known". Rules, and "match any" with a field Discover lacks, are paused whole: part of
 * either would answer a different question.
 */
export function supportOf(state, kind, { fav = false } = {}) {
    const reads = READS[kind] || {}, tests = [], paused = [];
    const facet = (field, read, wants) => tests.push({ field, judge: (r) => { const have = read(r); return have.length && have[0] !== '' ? have.some((x) => wants.has(x)) : null; } });
    if (state?.rules?.groups?.length || state?.invalidFilter) paused.push('rules');
    else if (state) {
        for (const f of FACETS) {
            const vals = state[f];
            if (!Array.isArray(vals) || !vals.length) continue;
            if (f === 'years') { if (reads.year) { const w = new Set(vals.map(Number)); tests.push({ field: 'years', judge: (r) => (r.year ? w.has(r.year) : null) }); } else paused.push(f); }
            else if (reads[f]) facet(f, reads[f], new Set(vals.map(norm))); else paused.push(f);
        }
        const years = span(state.yearRange);
        if (years) { if (reads.year) tests.push({ field: 'yearRange', judge: (r) => (r.year ? r.year >= years[0] && r.year <= years[1] : null) }); else paused.push('yearRange'); }
        if (span(state.bpmRange)) paused.push('bpmRange');
        if (state.camelotCompatible) paused.push('camelotCompatible');
        if (state.dateAddedRange) paused.push('dateAddedRange');
    }
    if (state?.ids) paused.push('ids');
    const any = state?.matchMode === 'any';
    if (any && paused.length && tests.length) { paused.push(...tests.splice(0).map((t) => t.field)); }
    if (fav) paused.push('fav');
    return { tests, paused: [...new Set(paused)], any };
}

/** "BPM paused · unavailable in Discover", one for each part of the filter left alone. */
export const pausedLines = (paused) => [...new Set(paused.map((f) => NAMES[f] || f))].map((name) => ({ name, text: `${name} paused · unavailable in Discover` }));

/** The rows of `kind` that pass. Rows a field can't judge are apart (`unknowns`) unless `unknown` lets them in. */
export function discoverResults(snapshot, { kind = 'release', filter = null, fav = false, unknown = false, draft = undefined } = {}) {
    const { tests, paused, any } = supportOf(filter, kind, { fav });
    const words = norm(draft ?? filter?.search).split(' ').filter(Boolean);
    const all = (snapshot?.rows || []).filter((r) => r.type === kind);
    const rows = [], unknowns = [];
    for (const r of all) {
        if (words.length) { const text = ` ${norm([r.name, r.artist, r.label].filter(Boolean).join(' '))}`; if (!words.every((w) => text.includes(w))) continue; }
        const said = tests.map((t) => t.judge(r));
        if (any && said.length ? said.includes(true) : !said.includes(false) && !said.includes(null)) rows.push(r);
        else if (said.includes(null) && (any || !said.includes(false))) { unknowns.push(r); if (unknown) rows.push(r); }
    }
    const sources = snapshot?.sources || [];
    return { kind, rows, ids: rows.map((r) => r.id), total: all.length, unknowns: unknowns.length, unknown, paused, sources, coverage: coverageOf(sources), stale: Boolean(snapshot?.stale) };
}

/**
 * The releases behind an artist's or label's row: credited to it, each once. A credit is only a name,
 * so where two rows share one, the releases (Discogs's) are the first Discogs row's.
 */
export function releasesFor(snapshot, row) {
    const want = norm(row?.name), field = row?.type === 'label' ? 'label' : 'artist';
    const alike = (snapshot?.rows || []).filter((r) => r.type === row?.type && norm(r.name) === want);
    if (alike.length > 1 && (alike.find((r) => r.discogsId) || alike[0]).id !== row.id) return [];
    return want ? (snapshot?.rows || []).filter((r) => r.type === 'release' && credits(r[field]).includes(want)) : [];
}

/** By up to two `sorts` (`[{ key, dir }]`), ties and all with none by the strongest evidence, then id. A year not known is last either way. */
export function sortRows(rows, { sorts = [], count = () => 0 } = {}) {
    const steps = sorts.map(({ key, dir }) => {
        const sign = dir === 'desc' ? -1 : 1;
        if (key === 'year') return (a, b) => (!a.year || !b.year ? Number(!a.year) - Number(!b.year) : sign * (a.year - b.year));
        if (key === 'releases') return (a, b) => sign * (count(a) - count(b));
        return (a, b) => sign * String(a[key] || '').localeCompare(String(b[key] || ''), undefined, { sensitivity: 'base' });
    });
    return [...rows].sort((a, b) => { for (const step of steps) { const r = step(a, b); if (r) return r; } return byStrength(a, b); });
}

/** "12 releases · 1 source pending". */
export function foundLine(result) {
    const n = result.rows.length, { pending, failed } = result.coverage, parts = [`${n.toLocaleString('en-US')} ${KIND_WORDS[result.kind][n === 1 ? 0 : 1]}`];
    if (pending) parts.push(`${pending} source${pending === 1 ? '' : 's'} pending`);
    if (failed) parts.push(`${failed} not checked`);
    if (result.stale) parts.push('not refreshed');
    return parts.join(' · ');
}

const clock = (at) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
/** One source's line in the details. */
export function sourceLine(s) {
    if (s.state === 'ready') return `${s.name} · ${s.found.toLocaleString('en-US')} found`;
    return `${s.name} · ${{ exhausted: 'nothing found', loading: 'checking', deferred: s.retryAt ? `checking again at ${clock(s.retryAt)}` : 'checking later', failed: 'couldn’t be checked', off: 'not connected', unchecked: 'not checked' }[s.state]}`;
}
