// A place comes back as it was (docs/guide/navigation-and-phone.md): what a
// place keeps in its record entry when it is left (the main area's scroll, keyboard focus, the
// table's selection, what Info showed, the graph's trail) and how each is put back on Back,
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

/** How many history steps back the trail's step to `id` is: the nearest earlier step with that
 *  selection, with only this graph's steps between. 0 when there is none. */
export function trailStepsBack(places, here, id) {
    const discover = here?.view === 'discover';
    const onGraph = (r) => (discover ? r.view === 'discover' && !r.tab : Boolean(r.graph && hasGraph(r.view)));
    return places.stepsBack((e) => parseRoute(e.address).focus === id, (e) => onGraph(parseRoute(e.address)));
}

const mainScroller = (doc) => doc.querySelector('.main-scroll');
/** The page put away behind the map (view-stage.js) isn't the place on screen. */
const onScreen = (scroller) => Boolean(scroller) && !scroller.hidden && !scroller.style.position;
const onGraphRoute = (route) => Boolean((route?.graph && hasGraph(route.view)) || (route?.view === 'discover' && !route.tab));

/** The state of the place on screen, to keep in its record entry. */
export function capturePlace(app, { doc = globalThis.document } = {}) {
    const scroller = mainScroller(doc), slot = app.rightSlot, panel = app.panel, route = app._route;
    const state = {};
    if (onScreen(scroller)) {
        state.scroll = scroller.scrollTop;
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
    return state;
}

/** Scroll to `top` and hold it there while late content grows the page, until the user scrolls. */
export function holdScroll(scroller, top, { win = globalThis } = {}) {
    scroller.scrollTop = top;
    if (scroller.scrollTop >= top - 1 || !win.ResizeObserver) return () => {};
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
        scroller.scrollTop = top;
        if (scroller.scrollTop >= top - 1) stop();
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
function restoreSheet(app, info, stack, route) {
    const slot = app.rightSlot, panel = app.panel, snap = info.snap || null;
    const tab = slot.has?.(info.tab) ? info.tab : slot.view.tab;
    if (onGraphRoute(route)) {
        const raised = snap === 'third' || snap === 'full';
        if (raised && tab === 'details' && route.focus) app._atlasView?.riseOn?.(route.focus, { full: snap === 'full' });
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
        app._syncSelectionDom?.();
    }

    if (onScreen(scroller) && Number.isFinite(state.scroll)) {
        app._stopHoldScroll = holdScroll(scroller, state.scroll, { win });
        app._vt?.redraw?.();
    }

    if (onScreen(scroller) && state.focus) {
        const el = findFocus(state.focus, doc.getElementById('contentArea'));
        if (el) {
            if (el.matches?.('tr.library-table-row')) for (const row of el.parentElement.children) row.tabIndex = row === el ? 0 : -1;
            el.focus?.({ preventScroll: true });
        }
    }

    if (slot?.phone && !slot.view.hidden && state.info) restoreSheet(app, state.info, stack, route);
    else if (slot && !slot.view.hidden && state.info) {
        // Open or closed stays as it is on screen; an open slot shows the tab it showed.
        if (!slot.view.collapsed && state.info.tab && slot.view.tab !== state.info.tab && slot.has?.(state.info.tab)) slot.open(state.info.tab);
        // On a graph Info follows the selection, which the address already holds.
        if (state.info.follow && slot.shows('details') && app.audioPlayer?.currentTrack) app.playerLinks?.show();
        else if (stack.length && slot.shows('details') && !onGraphRoute(route)) panel?.restore?.(stack);
    }

    if (onGraphRoute(route)) app._atlasView?.bar?.restoreTrail?.(route.focus || null, state.trail || []);
}
