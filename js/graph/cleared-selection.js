// A graph's cleared selection (Esc, a click on empty ground) as a step for ⌘Z
// (docs/specs/2026-12-02-undo-design.md): ⌘Z brings the selection, its trail and Info back as ⌘[
// does, ⌘⇧Z clears it again. It is a step only while nothing is selected: once something else is
// selected the step is dropped, and ⌘[ is the way back from there. No note either way.
import { undoSteps as tabSteps } from '../undo-toast.js';

export class ClearedSelection {
    /** `view` is the AtlasView: its `route`, `_go` and `app._places` (route-ledger.js). */
    constructor(view, { steps = tabSteps } = {}) {
        this.view = view;
        this.steps = steps;
        this.step = null;
    }

    /** Clear the selection, keeping the way back. */
    clear() {
        const v = this.view, focus = v.route?.focus;
        if (!focus) return;
        const places = v.app?._places;
        const from = places?.current?.() || null;
        this.forget();
        v._go({});
        const step = {
            label: 'Selection cleared', focus, ids: 0, quiet: () => true,
            undo: () => {
                const now = places?.current?.(), before = now && places.entries().find((e) => e.depth === now.depth - 1);
                if (!v._active || v.route?.focus || !from || before?.id !== from.id) throw new Error('the map moved on');
                places.back();
            },
            redo: () => {
                if (!v._active || v.route?.focus !== focus) throw new Error('the map moved on');
                v._go({});
            },
        };
        this.step = this.steps.record(step);
    }

    /** A selection was made: the step stays only while it is the one it cleared. */
    focused(id) {
        if (this.step && id !== this.step.focus) this.forget();
    }

    forget() {
        if (this.step) this.steps.drop(this.step);
        this.step = null;
    }
}
