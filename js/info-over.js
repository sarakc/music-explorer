// On a phone an artist, label, tag, album or track has no page
// (docs/guide/navigation-and-phone.md). What would open its
// page shows it in Info over the place on screen, a third of the way up; on the map it is also
// the selection. The address of a page opens Collection with Info at full on it. Back closes a
// raised Info before it steps back a place (sheet-back.js).
import { pageSubject, showsSubject } from './page-info.js';
import { exploreRouteFor } from './track-actions.js';
import { GRAPH_TAB } from './graph-tabs.js';
import { parseRoute } from './router.js';
import { closeModalSheets } from './modal-sheet.js';

/** Is the subject what Info shows now, at the top of its stack? */
export function infoIsOn(panel, subject) {
    const top = panel?.history?.[panel.history.length - 1];
    return Boolean(panel?.kind && top) && showsSubject([top], subject);
}

/** The subject's node id on the map, or null. */
export const mapIdOf = (subject) => (subject?.kind === 'track' ? exploreRouteFor({ type: 'track', id: subject.id }) : exploreRouteFor(subject?.entity || {}))?.focus || null;

/** The place a page's address opens on a phone: its kind's Collection tab; in graph mode the map, with it selected. */
export function placeFor(subject, { graph = false } = {}) {
    const type = subject?.kind === 'track' ? 'track' : subject?.entity?.type;
    const view = GRAPH_TAB[type] || 'collection';
    const focus = graph ? mapIdOf(subject) : null;
    return focus ? { view, graph: true, focus } : { view, graph: Boolean(graph) };
}

/** Does this route open a page that a phone shows in Info instead? */
export const phoneSubject = (route, { phone = false } = {}) => (phone ? pageSubject(route) : null);

/** Is Info's sheet up for Back to close: raised past its line? */
export const infoIsUp = (view) => Boolean(view) && !view.hidden && !view.collapsed && (view.snap === 'third' || view.snap === 'full');

/**
 * Show a subject in Info over the place on screen (`full`: at full, as its address opens it).
 * Shown already and being read, it rises to full, as its own name asks. Any modal sheet closes
 * first. False where the place has no Info (Gigs, Tools, Settings) or the subject is not in the library: nothing moved.
 */
export function infoOver(app, subject, { full = false } = {}) {
    const slot = app?.rightSlot, panel = app?.panel;
    if (!subject || !slot?.phone || !panel || slot.view.hidden || !slot.has('details')) return false;
    const track = subject.kind === 'track' ? (app._tracksCache || []).find((t) => String(t.id) === subject.id) || null : null;
    if (subject.kind === 'track' && !track) return false;
    // Info is over the place itself: a sheet over the page (a row's ⋯, Now playing) leaves first.
    closeModalSheets();
    if (slot.reads('details') && infoIsOn(panel, subject)) { slot.open('details', { to: 'full' }); return true; }
    const map = app._atlasView?._active ? app._atlasView : null;
    if (map) {
        const id = mapIdOf(subject);
        const node = id ? { id, type: track ? 'track' : subject.entity.type, name: track ? track.title : subject.entity.name } : null;
        if (node) { map.selectAndShow(node, { full }); return true; }
    }
    if (track) panel.open(track, null, { focus: false });
    else panel.openEntity(subject.entity, { focus: false });
    // Info is about this now, not the row it last followed or the music.
    app._infoFocusedId = undefined;
    if (app.playerLinks) app.playerLinks.following = false;
    slot.open('details', { raise: true, to: full ? 'full' : null });
    return true;
}

/** A link to a page, tapped (a tile in Artists, Albums, Labels or Tags): Info over the place, and no step in history. */
export function installPageLinks(app, { doc = globalThis.document } = {}) {
    doc?.addEventListener('click', (e) => {
        if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const link = e.target?.closest?.('a[href^="#/"]');
        if (!link || link.target === '_blank') return;
        if (infoOver(app, phoneSubject(parseRoute(link.getAttribute('href')), { phone: true }))) e.preventDefault();
    });
}

/** Keep Back's stack in step with Info's sheet: up while it is raised; Back lowers it to its line on the map and takes it away elsewhere. */
export function installInfoBack({ slot, sheets, onMap = () => false, onDismiss = null } = {}) {
    if (!slot?.phone || !sheets) return () => {};
    const close = () => {
        if (onMap()) slot.collapse({ restoreFocus: false });
        else if (slot.dismiss()) onDismiss?.();
    };
    const sync = (view = slot.view) => { if (infoIsUp(view)) { if (!sheets.stack.some((s) => s.key === 'info')) sheets.up('info', close); } else sheets.down('info'); };
    sync();
    return slot.onChange(sync);
}
