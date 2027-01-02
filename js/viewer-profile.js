export const VIEWER = globalThis.document?.documentElement?.hasAttribute('data-viewer') === true;

// A visitor's own map (`?src=yours` with a stored map): set by startViewer before
// app.js loads, and read through this live binding.
let visitor = false;
export { visitor as VISITOR };
export function setVisitorProfile(on) { visitor = Boolean(on); }

// Tune's backend over a visitor's own map (visitor/visitor-tune.js), when the map holds a
// table; set by startViewer with the profile. The snapshot has none.
let visitorTune = null;
export function setVisitorTune(backend) { visitorTune = backend || null; }
/** The visitor's Tune backend, or null: the viewer offers Tune only with one. */
export const visitorTuneBackend = () => visitorTune;

// What a visitor's map has no data for, on top of what the viewer already hides.
const VISITOR_HIDES = new Set(['discover', 'gaps', 'facts', 'cover-art', 'favorites', 'links']);
/** visitorHides('discover' | 'gaps' | 'facts' | 'cover-art' | 'favorites' | 'links') */
export const visitorHides = (feature) => visitor && VISITOR_HIDES.has(feature);

export const VIEWER_PROFILE = Object.freeze({
    home: '#/artists?as=graph',
    title: 'Unified',
});

/** The header title of every page inside Collection: the section's name, or the viewer's own. */
export const collectionTitle = () => (VIEWER ? VIEWER_PROFILE.title : 'Collection');

/** The views the viewer has no page for: no place in the menu, and their address opens home. */
export const VIEWER_LACKS = Object.freeze([
    'gigs', 'rekordbox', 'tagging', 'fields', 'formatting', 'identities', 'sound-check',
    'duplicates', 'storage', 'paths', 'similarity', 'settings', 'shortlist',
]);

export function isHiddenRoute(route = {}) {
    if (VIEWER_LACKS.includes(route.view)) return true;
    if (route.view === 'discover') return visitorHides('discover') || route.tab === 'shortlist';
    return false;
}
