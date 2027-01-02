// A menu of words at the pointer: the shell the row menus share (app/row-menu.js draws a track's
// with its icons; playlist-row-menu.js a gig's or a playlist's). Labelled, focused as it opens,
// arrows, Home and End move, Enter runs, Esc or a press outside closes, and focus goes back.
// A phone gets the same list as a sheet (modal-sheet.js).
import { escapeHtml as esc } from './html.js';
import { viewSize } from './phone.js';
import { wireMenuKeys } from './menu-keys.js';
import { openModalSheet } from './modal-sheet.js';
import { rowSheetHtml } from './row-sheet.js';

/** Put `menu` in the page at x, y, inside the window; `above` a bar at the foot, it ends there. Returns its close. */
export function placeMenu(menu, { x, y, above = false }) {
    const doc = menu.ownerDocument;
    doc.body.appendChild(menu);
    const { w, h } = viewSize();
    const width = menu.offsetWidth, height = menu.offsetHeight;
    const px = above ? x - width : Math.min(x, w - width - 8);
    const py = above ? y - height : Math.min(y, h - height - 8);
    menu.style.left = `${Math.max(4, px)}px`;
    menu.style.top = `${Math.max(4, py)}px`;
    const restoreFocus = wireMenuKeys(menu);
    const close = () => {
        restoreFocus();
        menu.remove();
        doc.removeEventListener('mousedown', outside, true);
        doc.removeEventListener('keydown', onKey, true);
    };
    const outside = (e) => { if (!menu.contains(e.target)) close(); };
    const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    };
    // Defer attach so the right-click that opened it doesn't close it.
    setTimeout(() => {
        if (!menu.isConnected) return;
        doc.addEventListener('mousedown', outside, true);
        doc.addEventListener('keydown', onKey, true);
    }, 0);
    return close;
}

/** Open `items` ([{ id, label, run, checked? }]) named `label`: a menu at x, y, or a phone's sheet under the same name. */
export async function openActionMenu({ items, label, x = 0, y = 0, phone = false, sheets = null, doc = globalThis.document }) {
    if (!items?.length) return null;
    if (phone) {
        const body = doc.createElement('div');
        body.className = 'row-sheet';
        body.innerHTML = rowSheetHtml({ head: { title: label, sub: '' }, rows: items.map((it) => (it.checked ? { ...it, label: `✓ ${it.label}` } : it)) });
        let entry = null;
        body.addEventListener('click', (e) => {
            const row = e.target.closest?.('[data-row]');
            if (!row) return;
            entry?.close();
            items[Number(row.dataset.row)].run();
        });
        entry = await openModalSheet({ key: 'row', label, body, sheets, doc, className: 'row-sheet-host' });
        return entry;
    }
    doc.querySelectorAll('.row-context-menu').forEach((m) => m.remove());
    const menu = doc.createElement('div');
    menu.className = 'row-context-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', label);
    menu.innerHTML = items.map((it, i) => `<button type="button" class="row-context-item" role="${it.checked == null ? 'menuitem' : 'menuitemcheckbox'}"${it.checked == null ? '' : ` aria-checked="${Boolean(it.checked)}"`} data-item="${i}"><span>${it.checked ? '✓ ' : ''}${esc(it.label)}</span></button>`).join('');
    const close = placeMenu(menu, { x, y });
    menu.addEventListener('click', (e) => {
        const b = e.target.closest?.('[data-item]');
        if (!b) return;
        close();
        items[Number(b.dataset.item)].run();
    });
    return { menu, close };
}
