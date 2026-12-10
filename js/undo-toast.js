// Notes, and a note with Undo. Every note with Undo is also a step for ⌘Z (undo-steps.js):
// the button and the key take back the same step. Plain notification when there is nothing to undo.
import { UndoSteps } from './undo-steps.js';

/** A note at the top right, with one optional button (`action`: { label, run }). */
export function showNote(message, { action = null, type = 'success', ms = 6000, title = '' } = {}) {
    if (typeof document === 'undefined') return null;
    const note = document.createElement('div');
    note.className = `notification ${type}${action ? ' has-undo' : ''}`;
    if (title) note.title = title;
    const text = document.createElement('span');
    text.textContent = message;
    note.append(text);
    if (action) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'notification-undo';
        button.textContent = action.label;
        button.addEventListener('click', () => { button.disabled = true; action.run(); }, { once: true });
        note.append(button);
    }
    document.body.appendChild(note);
    setTimeout(() => note.remove(), ms);
    return note;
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
