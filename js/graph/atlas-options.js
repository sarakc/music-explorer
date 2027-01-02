// What the graph shows: Show › Artists, Albums, Labels, Tags and Tracks, then Links (the
// Show chip), Night sky, and full screen. Per-browser UI preferences shared by every Collection Graph
// and Discover › Graph. Every kind is a node (albums and tracks too, on a map laid out with
// them), and a release you don't own counts as an album. A kind that is off draws nothing: no
// pick, connection, look or playing track is an exception (docs/guide/map-and-discover.md). Collection's map starts
// on artists alone; Discover's adds albums (its releases), labels and tags. Only a kind somebody chose is stored: one
// missing from the store reads as the map's own default. One kind always shows: with all off the map would be blank. Links is every
// line of the map, on until turned off: off, the marks stay as they are and no line is drawn or pressed. New is All, Hide or Only
// (new-tracks.js), All by default.

const STORAGE_KEY = 'umm.atlasShow';
const STORED = 2;
const SKY_KEY = 'umm.atlasSky';
const SKIES = new Set(['night', 'light']);
export const SHOW = [['artist', 'Artists'], ['album', 'Albums'], ['label', 'Labels'], ['tag', 'Tags'], ['track', 'Tracks']];
/** What Show offers after the kinds: lines, not nodes. */
export const SHOW_LINES = [['links', 'Links']];
/** Show › New: every track, none of the New ones, or only them. */
export const NEW_CHOICES = Object.freeze(['all', 'hide', 'only']);
const DEFAULTS = Object.freeze({ artist: true, album: false, label: false, tag: false, track: false, links: true, new: 'all' });
const DISCOVER = Object.freeze({ ...DEFAULTS, album: true, label: true, tag: true });
const defaultsOf = (discover) => (discover ? DISCOVER : DEFAULTS);
const KEYS = [...SHOW, ...SHOW_LINES].map(([key]) => key);
const newOf = (value) => (NEW_CHOICES.includes(value) ? value : DEFAULTS.new);
// An outside node's kind, as a toggle: a release you don't own is an album.
const KIND = { release: 'album' };
// Merely reading localStorage throws where storage is blocked (Safari), so it is
// resolved here, inside each caller's try, never in a default parameter.
const local = (storage) => (storage === undefined ? globalThis.localStorage : storage);

/** The kinds that are nodes: with all of them off the map is empty. */
export const NODE_KINDS = ['artist', 'album', 'label', 'tag', 'track'];
const stored = (storage) => { try { return JSON.parse(local(storage)?.getItem(STORAGE_KEY) || 'null'); } catch (_) { return null; } };

/** What the map shows: the kinds chosen in this browser, the rest as Collection's map starts (`discover`: as Discover's does). */
export function readShow(storage, { discover = false } = {}) {
    const saved = stored(storage), out = { ...defaultsOf(discover) };
    for (const key of KEYS) if (typeof saved?.[key] === 'boolean') out[key] = saved[key];
    // Before 2 every store held Links as off, chosen or not: it starts on.
    if (saved && saved.v !== STORED) out.links = DEFAULTS.links;
    out.new = newOf(saved?.new);
    // A choice that hides every node kind would leave a blank map: it reads as artists shown.
    if (NODE_KINDS.every((key) => out[key] === false)) out.artist = true;
    return out;
}

/** Keep what `show` says: a kind is stored once it differs from how this map starts, and stays stored from then on. */
export function writeShow(show, storage, { discover = false } = {}) {
    const starts = defaultsOf(discover), saved = stored(storage);
    const out = Object.fromEntries(KEYS.map((key) => [key, typeof show?.[key] === 'boolean' ? show[key] : starts[key]]));
    out.new = newOf(show?.new);
    const chosen = Object.fromEntries(KEYS.filter((key) => out[key] !== starts[key] || typeof saved?.[key] === 'boolean').map((key) => [key, out[key]]));
    try { local(storage)?.setItem(STORAGE_KEY, JSON.stringify({ ...chosen, new: out.new, v: STORED })); } catch (_) { /* a preference only */ }
    return out;
}

/** Does the graph draw a node of this type? The switches alone say: nothing is kept on whatever they are. */
export function shows(show, type) {
    const key = KIND[type] || type;
    return show?.[key] !== false;
}

/** Show › Links: are lines drawn (and pressed)? Off hides lines alone: the marks a pick brings forward stay. */
export const drawsLinks = (show) => show?.links !== false;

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
