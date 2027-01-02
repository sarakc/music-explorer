// `?`: the keyboard shortcuts in one list, from the table the Go list reads (key-actions.js).
import { shortcutKeys } from './key-actions.js';
import { escapeHtml as esc } from './html.js';
import { VIEWER } from './viewer-profile.js';

export const keysHtml = (keys) => `<h2>Keyboard shortcuts</h2><dl class="keys-list">${keys.map((k) => `<div><dt>${esc(k.label)}</dt><dd><kbd>${esc(k.key)}</kbd></dd></div>`).join('')}</dl><p class="playlist-actions"><button type="button" class="btn btn-secondary" data-close autofocus>Close</button></p>`;

/** Open the list, or close it when it is open. */
export function toggleKeys(doc = document, { viewer = VIEWER } = {}) {
    const open = doc.querySelector('.keys-dialog');
    if (open) { open.close(); return; }
    const before = doc.activeElement, dialog = doc.createElement('dialog');
    dialog.className = 'playlist-dialog keys-dialog';
    dialog.setAttribute('aria-label', 'Keyboard shortcuts');
    dialog.innerHTML = keysHtml(shortcutKeys({ viewer }));
    doc.body.append(dialog);
    // The Close button, `?` again, Esc (the dialog's own), or a press outside it.
    dialog.addEventListener('click', (e) => { if (e.target === dialog || e.target.closest?.('[data-close]')) dialog.close(); });
    dialog.addEventListener('keydown', (e) => { if (e.key === '?') { e.preventDefault(); e.stopPropagation(); dialog.close(); } });
    dialog.addEventListener('close', () => { dialog.remove(); if (before?.isConnected) before.focus?.(); }, { once: true });
    dialog.showModal();
}
