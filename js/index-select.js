// The selection in Artists, Albums, Labels and Tags (index-view.js), shared with the map as the
// Tracks table's is (graph-mirror.js): a click on a tile selects it (⌘ toggles, ⇧ extends), its
// name and Enter open its page, a double click walks from its node (walk-from.js), Esc clears.
// One selected tile shows in Info; on a phone a tap selects it and shows it in Info as before
// (info-over.js), and phone-rows.js gives tiles a row's long-press and double tap.
import { PHONE } from './phone.js';
import { infoPress } from './title-press.js';
import { canWalk, walkFrom } from './graph/walk-from.js';
import { itemNodeId } from './graph-mirror.js';

/**
 * The selection after a click on `key` (`keys` the tiles in shown order): plain selects it alone,
 * ⌘ toggles it, ⇧ selects from the anchor to it. Pure.
 */
export function nextSelection({ keys = [], selected = new Set(), anchor = null, key, cmd = false, shift = false }) {
    if (shift && anchor != null && keys.includes(anchor) && keys.includes(key)) {
        const a = keys.indexOf(anchor), b = keys.indexOf(key);
        return { selected: new Set(keys.slice(Math.min(a, b), Math.max(a, b) + 1)), anchor };
    }
    if (cmd) {
        const out = new Set(selected);
        if (out.has(key)) out.delete(key); else out.add(key);
        return { selected: out, anchor: key };
    }
    return { selected: new Set([key]), anchor: key };
}

/** The map's node test: is `id` a node of the map's atlas (once it has one)? */
export const mapHas = (app) => (id) => Boolean(app?._atlasView?.atlas?.byId?.has(id));

/** Show one selected tile's thing in Info on the Mac, where Info would show a selected row. */
function showInInfo(app, item) {
    const slot = app.rightSlot, panel = app.panel;
    if (PHONE || !slot || !panel || slot.section !== 'collection' || !slot.has?.('details')) return;
    if (!(slot.shows('details') || ((slot.reveals || slot.awaitsInfo) && !panel.arriving))) return;
    const entity = item.type === 'album' ? { type: 'album', name: item.name, artist: item.artist || '' } : { type: item.type, name: item.name };
    app._infoFocusedId = undefined;
    panel.openEntity(entity, { focus: false });
}

/** Wire the grid's clicks, double clicks and Esc to `view`'s selection (an IndexView). */
export function wireTileSelection(view) {
    const grid = view.grid, app = view.app;
    const tileOf = (e) => e.target?.closest?.('.entity-tile[data-key]');
    const itemOf = (tile) => view.shown?.find((it) => it.key === tile.dataset.key) || null;
    // A tile under the pointer or the keys says in Info how it ties to the centre; nothing moves.
    const point = (e) => { if (e.pointerType === 'touch') return; const tile = tileOf(e), item = tile && itemOf(tile); app.panel?.previewConnection?.(item ? { name: item.name, ids: [itemNodeId(item, mapHas(app))] } : null); };
    for (const t of ['pointerover', 'focusin']) grid.addEventListener(t, point);
    for (const t of ['pointerleave', 'focusout']) grid.addEventListener(t, () => app.panel?.previewConnection?.(null));
    grid.addEventListener('click', (e) => {
        const tile = tileOf(e);
        if (!tile || e.button) return;
        // Enter on a tile (a click with no pointer) opens its page; so does its name, on the Mac.
        if (e.detail === 0 && !e.phoneRows) return;
        const cmd = e.metaKey || e.ctrlKey, shift = e.shiftKey;
        if (!PHONE && !cmd && !shift && e.target.closest('.entity-tile-name')) return;
        const item = itemOf(tile);
        if (!item) return;
        // A plain tap on a phone goes on to its link: Info over the place shows it (info-over.js).
        if (!PHONE || cmd || shift) e.preventDefault();
        const next = nextSelection({ keys: view.shown.map((it) => it.key), selected: view.selected, anchor: view.anchor, key: item.key, cmd, shift });
        view.select(next.selected, next.anchor);
        if (view.selected.has(item.key) && !cmd && !shift) infoPress(e, { showing: app.rightSlot?.shows?.('details'), plays: canWalk(), open: () => showInInfo(app, item) });
    });
    grid.addEventListener('dblclick', (e) => {
        const tile = tileOf(e);
        const item = tile && itemOf(tile);
        if (!item || (e.target.closest('.entity-tile-name') && !PHONE)) return;
        e.preventDefault();
        walkFrom(app, { id: itemNodeId(item, mapHas(app)), type: item.type, name: item.name });
    });
    grid.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && view.selected.size) { view.select(new Set(), null); e.stopPropagation(); }
    });
}

/**
 * What the map opens with from the grid (`v`): the selected tiles' nodes in shown order, and the
 * focused tile's node; `has` is the map's node test.
 */
export function tileSelection(view, { has = null, active = globalThis.document?.activeElement } = {}) {
    const shown = view?.shown || [];
    const selected = shown.filter((it) => view.selected.has(it.key)).map((it) => itemNodeId(it, has)).filter(Boolean);
    const key = active?.closest?.('.index-grid .entity-tile[data-key]')?.dataset.key;
    const focused = key != null ? shown.find((it) => it.key === key) : null;
    return { selected, focused: focused ? itemNodeId(focused, has) : null };
}
