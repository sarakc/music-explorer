// A place comes back as it was (docs/guide/navigation-and-phone.md): what a
// place keeps in its record entry when it is left (the main area's scroll, keyboard focus, the
// table's selection, what Info showed, the graph's trail, the map's look) and how each is put back on Back,
// Forward or a reload. Restoring is silent: nothing here opens or closes the slot. A phone's
// sheet is the exception: there Info is over the place, so it comes back at the height it had.
import { parseRoute } from './router.js';
import { hasGraph } from './graph-tabs.js';

const ENTITY_TYPES = ['artist', 'label', 'tag', 'album'];
const HOLD_MS = 2000;

/** Info's stack as kinds and ids, small enough to keep with every step. */
export function packInfo(history) {
    return (history || []).map((item) => {
        if (item?.kind === 'track' && item.track?.id != null) return { kind: 'track', id: String(item.track.id) };
        const e = item?.kind === 'entity' ? item.entity : null;
        if (!e?.name || !ENTITY_TYPES.includes(e.type)) return null;
        return { kind: 'entity', type: e.type, name: e.name, ...(e.id ? { id: e.id } : {}), ...(e.artist ? { artist: e.artist } : {}) };
    }).filter(Boolean);
}

/** The stack back from its kinds and ids; an entry that no longer exists is dropped. */
export function unpackInfo(items, { trackById }) {
    return (Array.isArray(items) ? items : []).map((item) => {
        if (item?.kind === 'track') { const track = trackById(item.id); return track ? { kind: 'track', track } : null; }
        if (item?.kind !== 'entity' || !item.name || !ENTITY_TYPES.includes(item.type)) return null;
        const { kind: _kind, ...entity } = item;
        return { kind: 'entity', entity };
    }).filter(Boolean);
}

/** What had keyboard focus in the page: a track's row (or anything in it), or a link by its address. */
export function focusKey(el, root) {
    if (!el || !root?.contains?.(el)) return null;
    const row = el.closest?.('[data-track-id]');
    if (row && root.contains(row)) return { track: row.getAttribute('data-track-id') };
    const link = el.closest?.('a[href]');
    return link ? { href: link.getAttribute('href') } : null;
}

/** The element a focus key names now, or null when it is gone. */
export function findFocus(key, root) {
    if (!key || !root) return null;
    const all = key.track != null ? root.querySelectorAll('[data-track-id]') : key.href ? root.querySelectorAll('a[href]') : [];
    for (const el of all) if (key.track != null ? el.getAttribute('data-track-id') === String(key.track) : el.getAttribute('href') === key.href) return el;
    return null;
}

/** How many history steps back the trail's step to `id` is: the nearest earlier map step with that
 *  subgraph, with only this map's steps between (and, on Collection, a table's step under a
 *  subgraph: Table | Map doesn't break the trail). 0 when there is none. */
export function trailStepsBack(places, here, id) {
    const discover = here?.view === 'discover';
    const onGraph = (r) => (discover ? r.view === 'discover' && !r.tab : Boolean(r.graph && hasGraph(r.view)));
    const between = (r) => onGraph(r) || (!discover && hasGraph(r.view) && Boolean(r.focus));
    return places.stepsBack((e) => { const r = parseRoute(e.address); return r.focus === id && onGraph(r); }, (e) => between(parseRoute(e.address)));
}

/**
 * Which place a route shows, for its selection: each place keeps its own. A filter, ☆, a chart,
 * the map's focus, Table | Map or a Tools list's own query don't make another place.
 */
export function placeKey(route) {
    const r = route || {};
    if (r.view === 'gigs') return `gigs:${r.kind || 'u'}:${r.id || ''}:${r.lane || ''}`;
    if (r.view === 'track') return `track:${r.id ?? ''}`;
    if (r.view === 'album') return `album:${r.artist || ''}|${r.name || ''}`;
    if (ENTITY_TYPES.includes(r.view)) return `${r.view}:${r.name || ''}`;
    if (r.view === 'settings') return `settings:${r.section || ''}`;
    return r.filterScope ? `${r.filterScope}:${r.view}` : r.view || 'collection';
}

const mainScroller = (doc) => doc.querySelector('.main-scroll');
/** The page put away behind the map (view-stage.js) isn't the place on screen. */
const onScreen = (scroller) => Boolean(scroller) && !scroller.hidden && !scroller.style.position;
const onGraphRoute = (route) => Boolean((route?.graph && hasGraph(route.view)) || (route?.view === 'discover' && !route.tab));

/** The first row under the table's head: its track, how far down it stands (px), and the rows after it. */
function topRow(scroller) {
    const box = scroller.getBoundingClientRect?.(), rows = [...scroller.querySelectorAll('tr.library-table-row[data-track-id]')];
    if (!box || !rows.length) return null;
    const head = scroller.querySelector('thead')?.getBoundingClientRect?.().height || 0;
    const at = rows.findIndex((r) => r.getBoundingClientRect().bottom > box.top + head);
    if (at < 0) return null;
    return { ids: rows.slice(at, at + 12).map((r) => r.getAttribute('data-track-id')), index: Number(rows[at].dataset.rowIdx), offset: Math.round(rows[at].getBoundingClientRect().top - box.top) };
}

/** Where to scroll: the row that was first (or the next one still here) where it stood, else the kept distance. */
export function scrollFor(state, { ordered = [], rowHeight = null } = {}) {
    const row = state.row;
    if (!row?.ids?.length || !rowHeight || !Number.isInteger(row.index)) return state.scroll;
    const at = new Map(ordered.map((t, i) => [String(t.id), i]));
    const k = row.ids.findIndex((id) => at.has(id));
    return k < 0 ? state.scroll : Math.max(0, state.scroll + (at.get(row.ids[k]) - (row.index + k)) * rowHeight);
}

/** The state of the place on screen, to keep in its record entry. */
export function capturePlace(app, { doc = globalThis.document } = {}) {
    const scroller = mainScroller(doc), slot = app.rightSlot, panel = app.panel, route = app._route;
    const state = {};
    if (onScreen(scroller)) {
        state.scroll = scroller.scrollTop;
        // Favorites' sections that were unfolded (favorites-page.js).
        if (route?.view === 'favorites' && app._favoritesPage?.open.size) state.open = [...app._favoritesPage.open];
        const focus = focusKey(doc.activeElement, doc.getElementById('contentArea'));
        if (focus) state.focus = focus;
        if (doc.querySelector('.library-table-wrapper') && app._selectedTrackIds?.size) state.selected = { ids: [...app._selectedTrackIds].map(String), focus: app._focusedSelectedId?.() || null };
    }
    if (slot && !slot.view.hidden) {
        state.info = { tab: slot.view.tab };
        // A phone's sheet: where it stood (null: away).
        if (slot.phone) state.info.snap = slot.view.snap || null;
        if (slot.shows('details') && (panel?.kind === 'track' || panel?.kind === 'entity')) state.info.stack = packInfo(panel.history);
        // Info following the music (player-links.js) comes back on the track playing then.
        if (slot.shows('details') && app.playerLinks?.following) state.info.follow = true;
    }
    if (onGraphRoute(route) && app._atlasView?.bar?.trail?.length) state.trail = app._atlasView.bar.trail.map((t) => ({ ...t }));
    // The map's look, kept with the Collection place it was made in (the table's or the map's).
    if (onGraphRoute(route)) { const camera = app._atlasView?.framed?.(); if (camera) state.camera = camera; }
    // The first row on screen and how far down it stands, for a list whose rows changed meanwhile.
    else if (onScreen(scroller)) { const row = topRow(scroller); if (row) state.row = row; if (app._tableSort) state.sort = app._tableSort; }
    const look = hasGraph(route?.view) ? app._atlasView?.peek : null;
    if (look?.id) state.look = { id: look.id, type: look.type || null, name: look.name || '', host: look.host || null };
    return state;
}

/** Scroll to `top` and hold it there while late content changes the page's height (rows arriving,
 *  a header's art box dropped when no cover loads), until the user scrolls or HOLD_MS pass. */
export function holdScroll(scroller, top, { win = globalThis } = {}) {
    scroller.scrollTop = top;
    if (!win.ResizeObserver) return () => {};
    const content = scroller.firstElementChild || scroller;
    let done = false;
    const stop = () => {
        if (done) return;
        done = true;
        observer.disconnect();
        clearTimeout(timer);
        for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) scroller.removeEventListener(type, stop);
    };
    const observer = new win.ResizeObserver(() => {
        if (Math.abs(scroller.scrollTop - top) > 1) scroller.scrollTop = top;
    });
    const timer = setTimeout(stop, HOLD_MS);
    for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) scroller.addEventListener(type, stop, { passive: true, once: true });
    observer.observe(content);
    return stop;
}

/**
 * A phone's sheet comes back as the place had it: away, at its line, or raised on what Info
 * showed. On a graph Info follows the selection, which the address holds: only its height is put back.
 */
function restoreSheet(app, info, stack, route, look = null) {
    const slot = app.rightSlot, panel = app.panel, snap = info.snap || null;
    const tab = slot.has?.(info.tab) ? info.tab : slot.view.tab;
    if (onGraphRoute(route)) {
        const raised = snap === 'third' || snap === 'full';
        if (raised && tab === 'details' && (look?.id || route.focus)) app._atlasView?.riseOn?.(look?.id || route.focus, { full: snap === 'full' });
        else if (raised) slot.open(tab, { to: snap });
        else slot.collapse({ restoreFocus: false });
        return;
    }
    if (!snap || (tab === 'details' && !stack.length && !info.follow)) { slot.dismiss(); return; }
    if (tab === 'details') {
        if (info.follow && app.audioPlayer?.currentTrack) app.playerLinks?.show();
        else panel?.restore?.(stack);
    }
    slot.open(tab, { to: snap });
}

/** Put a place's state back after its view has drawn. */
export function restorePlace(app, state, { doc = globalThis.document, win = globalThis } = {}) {
    app._stopHoldScroll?.();
    app._stopHoldScroll = null;
    if (!state) return;
    const scroller = mainScroller(doc), slot = app.rightSlot, panel = app.panel, route = app._route;
    const table = doc.querySelector('.library-table-wrapper');
    const ordered = table ? app._lastRenderedOrdered || [] : [];
    const stack = unpackInfo(state.info?.stack, { trackById: (id) => (app._tracksCache || []).find((t) => String(t.id) === String(id)) || null });
    const rootTrack = stack[0]?.kind === 'track' ? String(stack[0].track.id) : null;

    // The table's selection, with the row Info was about as its focus.
    if (table && state.selected) {
        const here = new Set(ordered.map((t) => String(t.id)));
        const ids = state.selected.ids.filter((id) => here.has(id));
        const focusId = [rootTrack, state.selected.focus].find((id) => id && ids.includes(id)) || null;
        app._selectedTrackIds = new Set(ordered.filter((t) => ids.includes(String(t.id))).map((t) => t.id));
        if (focusId) app._tableFocusIdx = ordered.findIndex((t) => String(t.id) === focusId);
        // Info is about to show this row's stack: the selection must not open it afresh.
        if (rootTrack && focusId === rootTrack) app._infoFocusedId = rootTrack;
        // Nor is coming back a move off the track Info was on: its unsaved edits wait there, unasked.
        else if (app._infoFocusedId !== focusId) app._infoFocusedId = undefined;
        app._syncSelectionDom?.();
    }

    if (onScreen(scroller) && Number.isFinite(state.scroll)) {
        app._stopHoldScroll = holdScroll(scroller, scrollFor(state, { ordered, rowHeight: app._vt?.rowHeight }), { win });
        app._vt?.redraw?.();
    }

    if (onScreen(scroller) && state.focus) {
        const el = findFocus(state.focus, doc.getElementById('contentArea'));
        if (el) {
            if (el.matches?.('tr.library-table-row')) for (const row of el.parentElement.children) row.tabIndex = row === el ? 0 : -1;
            el.focus?.({ preventScroll: true });
        }
    }

    // The look comes back with its place (none, when it had none); Info, on a map, follows it.
    if (hasGraph(route?.view)) app._lookAt?.(state.look || null);

    if (slot?.phone && !slot.view.hidden && state.info) restoreSheet(app, state.info, stack, route, state.look);
    else if (slot && !slot.view.hidden && state.info) {
        // Open or closed stays as it is on screen; an open slot shows the tab it showed.
        if (!slot.view.collapsed && state.info.tab && slot.view.tab !== state.info.tab && slot.has?.(state.info.tab)) slot.open(state.info.tab);
        // On a graph Info follows the selection, which the address already holds.
        if (state.info.follow && slot.shows('details') && app.audioPlayer?.currentTrack) app.playerLinks?.show();
        else if (stack.length && slot.shows('details') && !onGraphRoute(route)) panel?.restore?.(stack);
    }

    if (onGraphRoute(route)) {
        app._atlasView?.bar?.restoreTrail?.(route.focus || null, state.trail || []);
        if (state.camera) app._atlasView?.frameTo?.(state.camera);
    }
}
