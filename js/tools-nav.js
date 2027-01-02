// Tools' navigation bits that app.js wires: which tab the Tools entry opens, and
// `N staged · Write` at the right of the tab row (Tools' on the Mac, every section's on a phone).
import { SECTIONS } from './sections.js';
import { capabilitiesNow, lackedViews, supports } from './capabilities.js';
import { escapeHtml as esc } from './html.js';

const TOOL_VIEWS = new Set(SECTIONS.tools.views.map(([view]) => view));
/** Views drawn by the shared list (tool-list.js). */
const LIST_VIEWS = new Set(['tagging', 'fields', 'formatting', 'paths', 'sound-check']);
export const isToolListView = (view) => LIST_VIEWS.has(view);
/** Every Tools tab's title. */
export const TOOLS_TITLE = 'Tools';
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* preference only */ } };

/** Remember the Tools tab last opened. */
export function rememberTool(view) {
    if (TOOL_VIEWS.has(view)) write('umm.lastTool', view);
}

/** The view the Tools sidebar entry opens: the last tab used, else the first this library shows (Tagging). */
export function toolsEntryView() {
    const hidden = lackedViews();
    const v = read('umm.lastTool');
    if (TOOL_VIEWS.has(v) && !hidden.includes(v)) return v;
    return SECTIONS.tools.views.map(([view]) => view).find((view) => !hidden.includes(view));
}

// Why nothing can be staged, by the server's state (`states.tagWrites.state`, tagWriter.js `tagWriteState`).
const READ_ONLY = {
    'env-off': { text: 'Read only: tag writes are off in .env.', link: null },
    'no-python': { text: 'Read only: tag writes need Python with mutagen.', link: { label: 'Settings › Library', href: '#/settings?section=library' } },
    'writes-off': { text: 'Read only: tag writes are off.', link: { label: 'Settings › Library', href: '#/settings?section=library' } },
};

/** Why a Tools list stages nothing here and where its switch is: `{ text, link }`, or null while tags can be written. */
export function readOnlyNote() {
    if (supports('tagWrites')) return null;
    return READ_ONLY[capabilitiesNow()?.states?.tagWrites?.state] || READ_ONLY['writes-off'];
}

/** The line over a read-only list's rows; '' while tags can be written. */
export function readOnlyNoteHtml() {
    const note = readOnlyNote();
    if (!note) return '';
    const link = note.link ? ` <a href="${esc(note.link.href)}">${esc(note.link.label)}</a>` : '';
    return `<div class="tool-note" data-read-only>${esc(note.text)}${link}</div>`;
}

/** Distinct tracks with a staged diff. */
export const stagedTrackCount = (diffs) => new Set((diffs || []).map((d) => String(d.trackId))).size;

/** `12 staged · Write`, or `Last batch · <status>` when nothing is staged but a batch can resume. */
export function applySlotHtml({ staged = 0, recoverable = null } = {}) {
    // With tag writes off (capabilities.js) nothing is written from Tools.
    if (!supports('tagWrites')) return '';
    if (staged > 0) return `<span class="section-tab-apply">${staged.toLocaleString()} staged · <button type="button" data-tools-apply>Write</button></span>`;
    if (recoverable?.batchId) return `<span class="section-tab-apply">Last batch<button type="button" data-tools-apply data-batch-id="${String(recoverable.batchId).replace(/"/g, '&quot;')}">${String(recoverable.status || 'Open').replace(/[<>&"]/g, '')}</button></span>`;
    return '';
}

/** Draw Write into the tab row where `shown` (Tools' on the Mac, every section's on a phone); remove it elsewhere. */
export function mountToolsApply(tabsEl, shown, state, onApply) {
    if (!tabsEl) return;
    tabsEl.querySelector('.section-tab-apply')?.remove();
    if (!shown) return;
    const html = applySlotHtml(state);
    if (!html) return;
    tabsEl.insertAdjacentHTML('beforeend', html);
    tabsEl.querySelector('[data-tools-apply]').addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        onApply(e.currentTarget.dataset.batchId || null);
    });
}
