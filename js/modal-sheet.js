// Modal sheets on a phone (docs/guide/navigation-and-phone.md):
// a row's ⋯, Filter and Now playing. One <bottom-sheet> (vendor/pure-web-bottom-sheet) in a
// <dialog>, over a scrim, with the page behind inert. Back (sheet-back.js), the scrim and a pull
// down close it; at full it carries its own ←. The dialog opens beside the page, not in the top
// layer, so the menus and pickers the app mounts on the body open over the sheet.

import { LANDSCAPE_QUERY } from './phone.js';

/** How long a closing sheet stays in the page while it slides away, ms. */
export const CLOSE_MS = 320;

const up = new Map();

/** Is this sheet up (or, with no key, any)? */
export const modalSheetOpen = (key) => (key ? up.has(key) : up.size > 0);

/** Close every modal sheet, the top one first: a change of place leaves none behind. */
export function closeModalSheets({ instant = false } = {}) {
    for (const entry of [...up.values()].reverse()) entry.close({ instant });
}

/** The page, its dock and any sheet already up: what goes inert under a new sheet. Dialogs, menus and toasts on the body stay live. */
export const PAGE = '.app-container, .local-player-host, .tab-bar-host, .modal-sheet-host';
export const pageBehind = (body, host) => [...(body?.children || [])].filter((el) => el !== host && !el.inert && el.matches?.(PAGE));

/**
 * Open `body` in a modal sheet. `full`: it opens at full and scrolls inside; otherwise it is as
 * tall as its content. Resolves to `{ key, host, sheet, dialog, close }`, or null with nothing
 * to show. Open again under the same key, it replaces the one that was up.
 */
export async function openModalSheet({ key, label = '', body, full = false, className = '', sheets = null, doc = globalThis.document, win = globalThis, onClose = null, load = () => import('./vendor/pure-web-bottom-sheet/index.js') } = {}) {
    if (!key || !body || !doc?.body) return null;
    const { registerSheetElements } = await load();
    if (!win.customElements?.get('bottom-sheet')) registerSheetElements();
    // After the load: a second open of this key while the first was loading replaces it too.
    up.get(key)?.close({ instant: true });
    const host = doc.createElement('div');
    host.className = `modal-sheet-host${full ? ' is-full' : ''}${className ? ` ${className}` : ''}`;
    host.dataset.sheet = key;
    host.innerHTML = '<div class="modal-sheet-scrim"></div><bottom-sheet-dialog-manager><dialog class="modal-sheet" aria-modal="true"><bottom-sheet swipe-to-dismiss tabindex="-1"></bottom-sheet></dialog></bottom-sheet-dialog-manager>';
    const dialog = host.querySelector('dialog'), sheet = host.querySelector('bottom-sheet');
    if (label) dialog.setAttribute('aria-label', label);
    // On its side the phone shows the sheet as a panel as tall as the view: it scrolls inside, like a full one.
    const panel = Boolean(win.matchMedia?.(LANDSCAPE_QUERY).matches);
    if (full || panel) sheet.setAttribute('nested-scroll', '');
    else sheet.setAttribute('content-height', '');

    const reduced = () => Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const before = doc.activeElement;
    const behind = pageBehind(doc.body, host);
    let closed = false;
    const close = ({ instant = false } = {}) => {
        if (closed) return;
        closed = true;
        up.delete(key);
        sheets?.down(key);
        for (const el of behind) el.inert = false;
        if (!up.size) doc.documentElement.classList.remove('sheet-open');
        host.classList.remove('is-open');
        if (dialog.open) dialog.close?.();
        if (instant || reduced()) host.remove();
        else win.setTimeout(() => host.remove(), CLOSE_MS);
        if (before?.isConnected && before !== doc.body) before.focus?.({ preventScroll: true });
        onClose?.();
    };

    if (full) {
        // At full the scrim is a sliver: the sheet carries its own way back, beside the grab handle.
        const back = doc.createElement('button');
        back.type = 'button';
        back.slot = 'header';
        back.className = 'sheet-back';
        back.setAttribute('aria-label', 'Back');
        back.textContent = '←';
        back.addEventListener('click', () => close());
        sheet.appendChild(back);
    }
    const inner = doc.createElement('div');
    inner.className = 'modal-sheet-body';
    inner.appendChild(body);
    sheet.appendChild(inner);

    doc.body.appendChild(host);
    for (const el of behind) el.inert = true;
    doc.documentElement.classList.add('sheet-open');
    // A pull below the bottom closes the dialog (the element's dialog manager); the rest follows it.
    dialog.addEventListener('close', () => close());
    host.querySelector('.modal-sheet-scrim').addEventListener('click', () => close());
    dialog.show?.();
    void host.offsetHeight;
    host.classList.add('is-open');
    sheet.focus?.({ preventScroll: true });

    const entry = { key, host, sheet, dialog, close };
    up.set(key, entry);
    sheets?.up(key, () => close());
    return entry;
}
