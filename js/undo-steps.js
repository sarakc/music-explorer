// ⌘Z and ⌘⇧Z: the tab's steps (undo-list.js) and running them, one at a time
// (docs/specs/2026-12-02-undo-design.md). No DOM: notes go through `show`.
//
// A step is { label, undo, redo, ids, quiet, onUndone, onRedone }. `undo` and `redo` may be
// async; resolving to CANCELLED (a question answered no) leaves the step where it was, and
// throwing refuses it: the note says why and the step is dropped. A redo that resolves to a
// change's result ({ undo, redo }, as the gig and playlist writes return) hands the step its
// new way back, so a change done again with new ids is taken back by those ids. `quiet()` true means the
// result is in view, so no note. `note` is the change's own note, removed when the step runs.
import * as L from './undo-list.js';

export const CANCELLED = Symbol('cancelled');

const reasonOf = (error) => String(error?.message || error || 'it changed since');

export class UndoSteps {
    constructor({ show = () => {} } = {}) {
        this.show = show;
        this.list = L.emptyUndoList();
        this.busy = false;
        this._changes = 0;
    }

    get canUndo() { return this.list.done.length > 0; }
    get canRedo() { return this.list.undone.length > 0; }

    /** A new change. Returns the step. */
    record(step) {
        this._changes += 1;
        this.list = L.pushStep(this.list, step);
        return step;
    }

    /** Forget a step (one that no longer fits, such as a cleared selection once another is selected). */
    drop(step) { this.list = L.dropStep(this.list, step); }

    /** Take back `step`, else the newest. False when nothing ran. */
    undo(step) { return this._run('undo', step); }

    /** Put back `step`, else the last taken back. */
    redo(step) { return this._run('redo', step); }

    async _run(way, wanted) {
        if (this.busy) return false;
        const back = way === 'undo';
        const { list, step, at } = back ? L.takeBack(this.list, wanted) : L.putBack(this.list, wanted);
        if (!step) return false;
        this.list = list;
        this.busy = true;
        const changes = this._changes;
        step.note?.remove?.();
        step.note = null;
        try {
            const result = await (back ? step.undo() : step.redo());
            if (result === CANCELLED) {
                this.list = L.returnStep(this.list, step, at, back ? 'done' : 'undone');
                return false;
            }
            // A change made while the step ran emptied the redo side, and it stays empty.
            if (back) { if (this._changes === changes) this.list = L.undoneStep(this.list, step); }
            else {
                if (typeof result?.undo === 'function') step.undo = result.undo;
                if (typeof result?.redo === 'function') step.redo = result.redo;
                this.list = L.redoneStep(this.list, step);
            }
            try { (back ? step.onUndone : step.onRedone)?.(); } catch (err) { console.error('[undo] follow-up', err); }
            if (!step.quiet?.()) {
                step.note = this.show(`${back ? 'Undone' : 'Redone'}: ${step.label}`, {
                    action: back ? (step.redo ? { label: 'Redo', run: () => this.redo(step) } : null) : { label: 'Undo', run: () => this.undo(step) },
                }) || null;
            }
            return true;
        } catch (error) {
            this.show(`Can't ${way}: ${reasonOf(error)}`, { type: 'error' });
            return false;
        } finally {
            this.busy = false;
        }
    }
}

/** Is ⌘Z (`undo`) or ⌘⇧Z (`redo`) pressed? Ctrl off the Mac. */
export function undoKey(e) {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || String(e.key).toLowerCase() !== 'z') return null;
    return e.shiftKey ? 'redo' : 'undo';
}

const DIALOGS = '.bte-root.bte-open, .tr-root.tr-open, .enrich-backdrop, [aria-modal="true"]';

/** The key's way, or null: in a text field the key stays the browser's, and no key acts behind a dialog. */
export function undoKeyHere(e, doc = globalThis.document) {
    const way = undoKey(e);
    if (!way) return null;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return null;
    if ([...(doc?.querySelectorAll?.(DIALOGS) || [])].some((el) => !el.getClientRects || el.getClientRects().length)) return null;
    return way;
}
