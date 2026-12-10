// What the graph shows: Show › Artists, Albums, Labels, Tags and Tracks, then Links (the
// Show chip), Night sky, and full screen. Per-browser UI preferences shared by every Collection Graph
// and Discover › Graph. Artists, labels and tags are nodes; albums and tracks are the dots
// round a selected artist or label, and a release you don't own counts as an album. The
// focus and what holds it always show, whatever kind is off. Tracks start off; a kind
// missing from a stored preference reads as its default. Links is the links among a
// selection's shown nodes, off until asked for.

const STORAGE_KEY = 'umm.atlasShow';
const SKY_KEY = 'umm.atlasSky';
const SKIES = new Set(['night', 'light']);
export const SHOW = [['artist', 'Artists'], ['album', 'Albums'], ['label', 'Labels'], ['tag', 'Tags'], ['track', 'Tracks']];
/** What Show offers after the kinds: lines, not nodes. */
export const SHOW_LINES = [['links', 'Links']];
const DEFAULTS = Object.freeze({ ...Object.fromEntries(SHOW.map(([key]) => [key, true])), track: false, links: false });
const KEYS = [...SHOW, ...SHOW_LINES].map(([key]) => key);
// An outside node's kind, as a toggle: a release you don't own is an album.
const KIND = { release: 'album' };
// Merely reading localStorage throws where storage is blocked (Safari), so it is
// resolved here, inside each caller's try, never in a default parameter.
const local = (storage) => (storage === undefined ? globalThis.localStorage : storage);

export function readShow(storage) {
    let saved = null;
    try { saved = JSON.parse(local(storage)?.getItem(STORAGE_KEY) || 'null'); } catch (_) { saved = null; }
    const out = { ...DEFAULTS };
    for (const key of KEYS) if (typeof saved?.[key] === 'boolean') out[key] = saved[key];
    return out;
}

export function writeShow(show, storage) {
    const out = Object.fromEntries(KEYS.map((key) => [key, typeof show?.[key] === 'boolean' ? show[key] : DEFAULTS[key]]));
    try { local(storage)?.setItem(STORAGE_KEY, JSON.stringify(out)); } catch (_) { /* a preference only */ }
    return out;
}

/** Does the graph draw a node of this type? `keep` ids (the focus, its host) always show. */
export function shows(show, type, id = null, keep = null) {
    if (id != null && keep?.has(id)) return true;
    const key = KIND[type] || type;
    return show?.[key] !== false;
}

/** Night sky or Light: the stored choice, else the skin's (a dark skin starts in Night sky). */
export function readSky(storage, skinDark = false) {
    let value = null;
    try { value = local(storage)?.getItem(SKY_KEY); } catch (_) { value = null; }
    return SKIES.has(value) ? value : skinDark ? 'night' : 'light';
}

export function writeSky(value, storage) {
    const sky = value === 'night' ? 'night' : 'light';
    try { local(storage)?.setItem(SKY_KEY, sky); } catch (_) { /* a preference only */ }
    return sky;
}

// The journey alone, under a new key: `umm.atlasViz` saved Home with every effect toggled.
const VIZ_KEY = 'umm.atlasJourney';
export const VIZ_FX = [['wash', 'Wash'], ['warp', 'Warp'], ['trails', 'Trails'], ['mirror', 'Mirror']];
export const VIZ_JOURNEYS = [['home', 'Home'], ['wander', 'Wander']];
// It opens calm, on Wash alone at a low intensity, riding the lines (Wander); the rest is built
// up from the bar for that visit. Only the journey is remembered.
const VIZ_DEFAULTS = Object.freeze({ wash: true, warp: false, trails: false, mirror: false, amount: 0.6, journey: 'wander' });

const vizChoice = (saved) => {
    const out = { ...VIZ_DEFAULTS };
    for (const [key] of VIZ_FX) if (typeof saved?.[key] === 'boolean') out[key] = saved[key];
    if (Number.isFinite(saved?.amount)) out.amount = Math.min(1, Math.max(0, saved.amount));
    if (VIZ_JOURNEYS.some(([key]) => key === saved?.journey)) out.journey = saved.journey;
    return out;
};

/** The visualizer's opening choices: the calm effects and intensity (0 to 1), and the stored journey. */
export function readViz(storage) {
    let saved = null;
    try { saved = JSON.parse(local(storage)?.getItem(VIZ_KEY) || 'null'); } catch (_) { saved = null; }
    return vizChoice({ journey: saved?.journey });
}

/** The choices as made (clamped); only the journey is stored. */
export function writeViz(value, storage) {
    const out = vizChoice(value);
    try { local(storage)?.setItem(VIZ_KEY, JSON.stringify({ journey: out.journey })); } catch (_) { /* a preference only */ }
    return out;
}
