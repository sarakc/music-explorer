// Notes, and a note with Undo. Every note with Undo is also a step for ⌘Z (undo-steps.js):
// the button and the key take back the same step. Plain notification when there is nothing to undo.
import { UndoSteps } from './undo-steps.js';

/** Where notes stand, made once: a live region, so each is spoken as it arrives. Clear stands last, shown from three notes on (main.css). */
export function notesHost(doc = globalThis.document) {
    let host = doc?.querySelector('.notes');
    if (host || !doc?.body) return host || null;
    host = doc.createElement('div');
    host.className = 'notes';
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    const clear = doc.createElement('button');
    clear.type = 'button';
    clear.className = 'notes-clear';
    clear.textContent = 'Clear';
    clear.addEventListener('click', () => { for (const note of notesIn(host)) note.remove(); });
    host.appendChild(clear);
    doc.body.appendChild(host);
    return host;
}

const notesIn = (host) => [...(host?.querySelectorAll('.notification') || [])];

/** Esc, when nothing else takes it: the newest note goes, or the one the keyboard is on. False with none. */
export function closeNote(doc = globalThis.document) {
    const notes = notesIn(doc?.querySelector('.notes'));
    const note = notes.find((n) => n.contains(doc.activeElement)) || notes.at(-1);
    note?.remove();
    return Boolean(note);
}

const FAILED_MS = 10_000;

/**
 * A note at the top right, with one optional button (`action`: { label, run }). A new confirmation takes the
 * last one's place without arriving again; a plain one leaves an Undo where it is, and a failure stays beside
 * them. It waits while the pointer or the keyboard is on it. Its × closes it, and so does a click anywhere but its button.
 */
export function showNote(message, { action = null, type = 'success', ms = type === 'error' ? FAILED_MS : 6000, title = '' } = {}) {
    if (typeof document === 'undefined') return null;
    const host = notesHost();
    let next = false;
    for (const old of notesIn(host)) {
        const failed = old.classList.contains('error'), same = old.querySelector('span')?.textContent === message;
        if (same || (type !== 'error' && !failed && (action || !old.classList.contains('has-undo')))) { old.remove(); next = true; }
    }
    const note = document.createElement('div');
    note.className = `notification ${type}${action ? ' has-undo' : ''}${next ? ' is-next' : ''}`;
    if (type === 'error') note.setAttribute('role', 'alert');
    if (title) note.title = title;
    const text = document.createElement('span');
    text.textContent = message;
    note.append(text);
    if (action) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'notification-undo';
        button.textContent = action.label;
        button.addEventListener('click', () => { button.disabled = true; if (type === 'error') note.remove(); action.run(); }, { once: true });
        note.append(button);
    }
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'notification-close';
    close.setAttribute('aria-label', 'Close');
    close.textContent = '×';
    note.append(close);
    note.addEventListener('click', (e) => { if (!e.target.closest?.('.notification-undo')) note.remove(); });
    host.insertBefore(note, host.querySelector('.notes-clear'));
    let timer = null;
    const wait = () => { clearTimeout(timer); timer = setTimeout(() => note.remove(), ms); }, stay = () => clearTimeout(timer);
    for (const on of ['pointerenter', 'focusin']) note.addEventListener(on, stay);
    for (const off of ['pointerleave', 'focusout']) note.addEventListener(off, wait);
    wait();
    return note;
}

/** Why a save failed, in a few words. */
export const failure = (error) => (error instanceof TypeError ? 'Unified could not be reached' : String(error?.message || error).split(' — ').at(-1));

/** A failed save's note, with Retry where the same change can be made again. */
export function notSaved(notify, error, retry = null) {
    notify?.(`Not saved: ${failure(error)}`, 'error', retry ? { action: { label: 'Retry', run: retry } } : {});
}

/** The tab's steps: one list, in memory, so a reload or another tab starts empty. */
export const undoSteps = new UndoSteps({ show: (message, opts) => showNote(message, opts) });

/**
 * A change's note with Undo, and its step. `redo` does the change again (without it the step
 * cannot be put back); `onUndone` follows either way (a repaint), `onRedone` after a redo
 * (`onUndone` when not given). `ids` counts the track ids the closures hold; `quiet()` true
 * keeps the step's later notes away while its result is in view; `key` lets the change's own
 * control find its step (a tag write's drawer).
 */
export function undoToast(message, undo, {
    onUndone = null, onRedone = onUndone, redo = null, ids = 0, quiet = null, type = 'success', ms = 6000, title = '', key = null,
} = {}) {
    if (!undo) return showNote(message, { type, ms, title });
    const step = undoSteps.record({ label: message, undo: () => undo(), redo, ids, quiet, onUndone, onRedone, key });
    step.note = showNote(message, { action: { label: 'Undo', run: () => undoSteps.undo(step) }, type, ms, title });
    return step.note;
}
