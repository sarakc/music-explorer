// A row's ⋯ on a phone (docs/guide/navigation-and-phone.md): the row menu's own list
// (row-menu-list.js, the Mac's too) in a sheet under the thumb. The track's title and artist; one
// row of icons (Play next, Add to queue, ☆, ♡, Info, Show on map, Discover from here); then the rest of the list as
// rows, in its order. The Mac's menu opens with the same row of icons (app/row-menu.js).
//
// The pure pieces come first; `openRowSheet` is the DOM.
import { visibleActionRunOptions } from './track-actions.js';
import { rowMenu } from './row-menu-list.js';
import { STAR, HEART, filledGlyph, favoritesGroupHtml, wireFavoritesGroup } from './favorite-marks.js';
import { escapeHtml as esc } from './html.js';
import { openModalSheet } from './modal-sheet.js';
import { ACTION_ICONS } from './action-icons.js';

const QUEUE = ['play-next', 'queue'];
const MARKS = [`mark:${STAR}`, `mark:${HEART}`];
const GO = ['info', 'explore', 'discover'];
const QUICK = [...QUEUE, ...GO];

/**
 * The row menu's list, split for the sheet and the menu. `quick`: the icon row, in this order:
 * Play next, Add to queue, ☆, ♡, Info, Show on map, Discover from here, those the row has. `rows`: the rest of the
 * list in its order; Favorites › stays only for collections beyond ☆ and ♡ (`more`).
 */
export function rowSheetModel(list = []) {
    const marks = list.find((it) => it.submenu)?.submenu || [];
    const quick = [];
    const action = (id) => {
        const item = list.find((it) => it.id === id);
        if (item) quick.push({ id, label: item.label, key: item.key || null, icon: ACTION_ICONS[id], item });
    };
    QUEUE.forEach(action);
    for (const id of MARKS) {
        const item = marks.find((it) => it.id === id);
        if (item) quick.push({ id, mark: true, on: Boolean(item.checked), glyph: item.checked ? filledGlyph(item.glyph) : item.glyph, label: item.label, key: item.key || null, item });
    }
    GO.forEach(action);
    const more = marks.filter((it) => !MARKS.includes(it.id));
    const rows = list.filter((it) => !QUICK.includes(it.id) && (!it.submenu || more.length))
        .map((it) => (it.submenu ? { ...it, submenu: more } : it));
    return { quick, rows, more };
}

/** The icon row's buttons. `cls`: the button class (the sheet's `rsh-q`, the menu's `row-context-icon`). */
export function quickRowHtml(quick = [], { cls = 'rsh-q', menu = false } = {}) {
    const role = menu ? ' role="menuitem"' : '';
    return quick.map((q) => {
        const hint = `${q.label}${menu && q.key ? ` (${q.key})` : ''}`;
        return q.mark
            ? `<button type="button" class="${cls} rsh-mark${q.on ? ' is-on' : ''}" data-quick="${esc(q.id)}"${role} aria-pressed="${q.on}" aria-label="${esc(q.label)}" title="${esc(hint)}">${esc(q.glyph)}</button>`
            : `<button type="button" class="${cls}" data-quick="${esc(q.id)}"${role} aria-label="${esc(q.label)}" title="${esc(hint)}">${q.icon || esc(q.label)}</button>`;
    }).join('');
}

/** What the sheet is about: one track's title over its artist, or how many tracks. */
export function rowSheetHead({ count = 1, track = null } = {}) {
    if (count > 1) return { title: `${count} tracks`, sub: '' };
    return { title: String(track?.title || '').trim() || 'Untitled', sub: String(track?.artist || '').trim() };
}

export function rowSheetHtml({ head, quick = [], rows = [] }) {
    const quickHtml = quickRowHtml(quick);
    const rowsHtml = rows.map((it, i) => (it.submenu ? favoritesGroupHtml(it.submenu, { cls: 'rsh-row' })
        : `<button type="button" class="rsh-row" data-row="${i}" role="menuitem"><span>${esc(it.label)}</span></button>`)).join('');
    return `<div class="rsh-head"><div class="rsh-title">${esc(head.title)}</div>${head.sub ? `<div class="rsh-sub">${esc(head.sub)}</div>` : ''}</div>`
        + (quickHtml ? `<div class="rsh-quick" role="group" aria-label="Actions">${quickHtml}</div>` : '')
        + (rowsHtml ? `<div class="rsh-rows" role="menu">${rowsHtml}</div>` : '');
}

/** Open the sheet for these rows. `track`: the row itself, when the caller has it (a row outside the library's cache).
 *  `extra`: the caller's own actions (a gig row's Remove from playlist), listed after the track's. */
export async function openRowSheet(app, { trackIds = [], track = null, extra = [], doc = globalThis.document } = {}) {
    const ids = trackIds.map(String);
    if (!ids.length || !doc) return null;
    const cached = ids.length === 1 ? (app._tracksCache || []).find((t) => String(t.id) === ids[0]) || null : null;
    const single = ids.length === 1 ? track || cached : null;
    const body = doc.createElement('div');
    body.className = 'row-sheet';
    let model = null, entry = null;
    const paint = () => {
        model = rowSheetModel(rowMenu(app, { trackIds: ids, track, extra, phone: true }));
        body.innerHTML = rowSheetHtml({ head: rowSheetHead({ count: ids.length, track: single }), ...model });
        const rows = body.querySelector('.rsh-rows');
        wireFavoritesGroup(rows, model.more);
    };
    paint();
    body.addEventListener('click', async (e) => {
        const quick = e.target.closest?.('[data-quick]');
        if (quick) {
            const q = model.quick.find((it) => it.id === quick.dataset.quick);
            if (!q) return;
            // ☆ and ♡ answer in place: the sheet stays for the next one.
            if (q.mark) { await q.item.run(); paint(); return; }
            entry?.close();
            q.item.run(visibleActionRunOptions(q.item, e));
            return;
        }
        const row = e.target.closest?.('[data-row]');
        if (row) {
            const item = model.rows[Number(row.dataset.row)];
            // Info leaves every sheet (Now playing, under this one, too): info-over.js.
            entry?.close();
            item?.run(visibleActionRunOptions(item, e));
            return;
        }
    });
    entry = await openModalSheet({ key: 'row', label: rowSheetHead({ count: ids.length, track: single }).title, body, sheets: app.sheets, doc, className: 'row-sheet-host' });
    return entry;
}
