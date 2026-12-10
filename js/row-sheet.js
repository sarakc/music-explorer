// A row's ⋯ on a phone (docs/guide/navigation-and-phone.md):
// the row menu's own actions (track-actions.js) in a sheet under the thumb. The track's title and
// artist; one row of Play next, Add to queue, ☆, ♡ and Info; the remaining actions as rows; and
// the site searches as one row of names, as Info's site row has them. The desktop keeps its menu.
//
// The pure pieces come first; `openRowSheet` is the DOM.
import { trackActions, visibleActionRunOptions } from './track-actions.js';
import { STAR, HEART, filledGlyph, favoritesGroupHtml, wireFavoritesGroup } from './favorite-marks.js';
import { siteLinks, siteRowHtml } from './site-links.js';
import { escapeHtml as esc } from './html.js';
import { openModalSheet } from './modal-sheet.js';
import { infoOver } from './info-over.js';

const QUEUE = ['play-next', 'queue'];
const MARKS = [`mark:${STAR}`, `mark:${HEART}`];

/**
 * The row's actions, split for the sheet. `quick`: Play next, Add to queue, ☆, ♡ and Info, those
 * the row has. `rows`: every other action the menu lists, in its order. `more`: the favourites
 * collections beyond ☆ and ♡, which keep the menu's group.
 */
export function rowSheetModel(items = [], { info = false } = {}) {
    const marks = items.find((it) => it.submenu)?.submenu || [];
    const quick = [];
    for (const id of QUEUE) {
        const item = items.find((it) => it.id === id);
        if (item) quick.push({ id, label: item.label, item });
    }
    for (const id of MARKS) {
        const item = marks.find((it) => it.id === id);
        if (item) quick.push({ id, mark: true, on: Boolean(item.checked), glyph: item.checked ? filledGlyph(item.glyph) : item.glyph, label: item.label, item });
    }
    if (info) quick.push({ id: 'info', label: 'Info' });
    const rows = items.filter((it) => it.menu !== false && !it.submenu && !QUEUE.includes(it.id) && !String(it.id || '').startsWith('link-'));
    const more = marks.filter((it) => !MARKS.includes(it.id));
    return { quick, rows, more };
}

/** What the sheet is about: one track's title over its artist, or how many tracks. */
export function rowSheetHead({ count = 1, track = null } = {}) {
    if (count > 1) return { title: `${count} tracks`, sub: '' };
    return { title: String(track?.title || '').trim() || 'Untitled', sub: String(track?.artist || '').trim() };
}

export function rowSheetHtml({ head, quick = [], rows = [], more = [], links = [] }) {
    const quickHtml = quick.map((q) => (q.mark
        ? `<button type="button" class="rsh-q rsh-mark${q.on ? ' is-on' : ''}" data-quick="${esc(q.id)}" aria-pressed="${q.on}" aria-label="${esc(q.label)}">${esc(q.glyph)}</button>`
        : `<button type="button" class="rsh-q" data-quick="${esc(q.id)}">${esc(q.label)}</button>`)).join('');
    const rowsHtml = rows.map((it, i) => `<button type="button" class="rsh-row" data-row="${i}" role="menuitem"><span>${esc(it.label)}</span></button>`).join('')
        + (more.length ? favoritesGroupHtml(more, { cls: 'rsh-row' }) : '');
    return `<div class="rsh-head"><div class="rsh-title">${esc(head.title)}</div>${head.sub ? `<div class="rsh-sub">${esc(head.sub)}</div>` : ''}</div>`
        + (quickHtml ? `<div class="rsh-quick" role="group" aria-label="Actions">${quickHtml}</div>` : '')
        + (rowsHtml ? `<div class="rsh-rows" role="menu">${rowsHtml}</div>` : '')
        + siteRowHtml(links);
}

/** Open the sheet for these rows. `track`: the row itself, when the caller has it (a row outside the library's cache).
 *  `extra`: the caller's own actions (a gig row's Remove from playlist), listed after the track's; its site searches are the site row's. */
export async function openRowSheet(app, { trackIds = [], track = null, extra = [], doc = globalThis.document } = {}) {
    const ids = trackIds.map(String);
    if (!ids.length || !doc) return null;
    const cached = ids.length === 1 ? (app._tracksCache || []).find((t) => String(t.id) === ids[0]) || null : null;
    const single = ids.length === 1 ? track || cached : null;
    // Info shows what the library holds, where this place has an Info.
    const info = Boolean(cached && app.rightSlot?.phone && !app.rightSlot.view.hidden && app.rightSlot.has('details'));
    const links = single ? siteLinks({ type: 'track', name: single.title, artist: single.artist }) : [];
    const body = doc.createElement('div');
    body.className = 'row-sheet';
    let model = null, entry = null;
    const paint = () => {
        model = rowSheetModel([...trackActions(app, ids), ...extra], { info });
        body.innerHTML = rowSheetHtml({ head: rowSheetHead({ count: ids.length, track: single }), ...model, links });
        wireFavoritesGroup(body.querySelector('.rsh-rows'), model.more);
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
            // Info leaves every sheet (Now playing, under this one, too): info-over.js.
            if (q.id === 'info') infoOver(app, { kind: 'track', id: ids[0] });
            else q.item.run(visibleActionRunOptions(q.item, e));
            return;
        }
        const row = e.target.closest?.('[data-row]');
        if (row) {
            const item = model.rows[Number(row.dataset.row)];
            entry?.close();
            item?.run(visibleActionRunOptions(item, e));
            return;
        }
        if (e.target.closest?.('.site-links a')) entry?.close();
    });
    entry = await openModalSheet({ key: 'row', label: rowSheetHead({ count: ids.length, track: single }).title, body, sheets: app.sheets, doc, className: 'row-sheet-host' });
    return entry;
}
