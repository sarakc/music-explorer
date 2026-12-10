// Filter on a phone (docs/guide/navigation-and-phone.md): the
// Filter band's own element, moved into a modal sheet at full while Filter is open, and back
// under the header when it closes. The app paints the band where it is, as before.
import { openModalSheet } from './modal-sheet.js';

export function createFilterSheet({ doc = globalThis.document, sheets = null, onClose = () => {}, open: openSheet = openModalSheet } = {}) {
    let entry = null, opening = false, home = null, wanted = false;
    const restore = (band) => {
        if (!home) return;
        if (home.next?.parentNode === home.parent) home.parent.insertBefore(band, home.next);
        else home.parent.appendChild(band);
        home = null;
    };
    return {
        get isOpen() { return Boolean(entry) || opening; },
        /** After the band paints: the sheet is up while Filter is open. */
        async sync({ band, open = false } = {}) {
            wanted = Boolean(open);
            if (!band) return;
            if (!wanted) { entry?.close(); return; }
            if (entry || opening) return;
            opening = true;
            home = { parent: band.parentNode, next: band.nextSibling };
            const body = doc.createElement('div');
            body.className = 'filter-sheet';
            body.appendChild(band);
            const made = await openSheet({
                key: 'filter', label: 'Filter', body, full: true, sheets, doc, className: 'filter-sheet-host',
                onClose: () => { entry = null; restore(band); if (wanted) { wanted = false; onClose(); } },
            });
            opening = false;
            entry = made;
            if (!made) restore(band);
            // Closed again while it was opening.
            else if (!wanted) made.close();
        },
        /** The header went: no sheet, no slide. */
        stop() { wanted = false; entry?.close({ instant: true }); },
    };
}
