// Info follows the page (docs/guide/navigation-and-phone.md): on an artist,
// label, tag, album or track page with no row focused, Info shows the page's subject. Also
// the page a map node has, for the selection bar's name.
import { pageEntity } from './gig-follow.js';
import { hasGraph } from './graph-tabs.js';

const PAGE_TYPES = new Set(['artist', 'label', 'tag', 'album']);
const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

/** What a route's page is about: `{ kind: 'entity', entity }`, `{ kind: 'track', id }`, or null off a page. */
export function pageSubject(route) {
    if (route?.view === 'track') return route.id ? { kind: 'track', id: String(route.id) } : null;
    const entity = pageEntity(route);
    return entity ? { kind: 'entity', entity } : null;
}

/** Around's centre on a Collection table: what Info is about there while no row is. */
function aroundSubject(app) {
    const r = app._route, centre = r?.focus && hasGraph(r.view) && !r.graph ? app.aroundScope?.().centre(r.focus) : null;
    if (!centre) return null;
    return centre.type === 'track' ? { kind: 'track', id: centre.id.slice(6) } : { kind: 'entity', entity: { id: centre.id, type: centre.type, name: centre.name } };
}

/** Does Info's stack start at the subject? A name followed from it still counts. */
export function showsSubject(history, subject) {
    const root = history?.[0];
    if (!root || !subject || root.kind !== subject.kind) return false;
    if (subject.kind === 'track') return String(root.track?.id) === subject.id;
    const a = root.entity, b = subject.entity;
    return Boolean(a) && a.type === b.type && same(a.name, b.name) && (b.type !== 'album' || !a.artist || !b.artist || same(a.artist, b.artist));
}

/** The page of a node on the map, or null when it has none (music not owned, a release). */
export function pageRouteFor(node) {
    if (!node || node.outside) return null;
    if (node.type === 'track') return { view: 'track', id: String(node.id).replace(/^track:/, '') };
    if (!PAGE_TYPES.has(node.type) || !node.name) return null;
    return node.type === 'album' && node.artist ? { view: 'album', name: node.name, artist: node.artist } : { view: node.type, name: node.name };
}

const infoTrackId = (panel) => {
    const top = panel?.history?.[panel.history.length - 1];
    return panel?.kind === 'track' && top?.kind === 'track' && top.track?.id != null ? String(top.track.id) : null;
};

/** No row is focused: an Info that shows takes the page's subject. True on a page (a collapsed
 *  slot is left alone, whoever collapsed it); false where there is no subject. */
export function subjectToInfo(app) {
    const subject = pageSubject(app._route) || aroundSubject(app), slot = app.rightSlot, panel = app.panel;
    if (!subject) return false;
    if (!(slot?.takes ? slot.takes('details') : slot?.shows('details')) || !panel) return true;
    if (panel.kind && showsSubject(panel.history, subject)) return true;
    if (subject.kind === 'track') {
        const track = (app._tracksCache || []).find((t) => String(t.id) === subject.id);
        if (!track) return false;
        panel.open(track, null, { focus: false });
    } else panel.openEntity(subject.entity, { focus: false });
    return true;
}

/** A route opened in Collection or Gigs: Info is about what is in focus here (a row, else the page's
 *  subject, else the thing its own Grid button brought here, else nothing); on a map, its selection. It
 *  stays put while it holds unsaved edits, and while it follows the music somewhere with nothing in
 *  focus. `fresh`: reached by a link, not Back. `moved`: another place than the last, so what Info
 *  showed there doesn't speak for this one. */
export function infoArrives(app, { fresh = false, moved = false } = {}) {
    const route = app._route;
    if (!['collection', 'gigs'].includes(app.rightSlot?.section)) return;
    if (route?.graph && hasGraph(route.view)) {
        if (moved && app.rightSlot.shows?.('details')) app._atlasView?.refreshPanel?.();
        return;
    }
    // A page reached by a link starts with no row focused: a selection made somewhere else that
    // happens to list the same track doesn't speak for this page.
    if (fresh && pageSubject(route) && app._selectedTrackIds?.size) {
        app._selectedTrackIds = new Set();
        app._syncSelectionDom?.();
    }
    const shown = infoTrackId(app.panel);
    if (shown && app.panel.hasEdits(shown)) return;
    if (app.playerLinks?.following && !app._focusedSelectedId?.() && !pageSubject(route)) return;
    // Info filled from the last place (a map's selection, its row) is not this place's row.
    if (moved) app._infoFocusedId = undefined;
    app._selectionToSlot();
}
