// Back closes the sheet on top before it steps back a place
// (docs/guide/navigation-and-phone.md). Each sheet that is up
// is on the stack with what takes it down. The app's own ← asks `back()` first. The phone's own
// Back reaches the stack through one CloseWatcher, held while a sheet is up, where the browser
// has it (Chrome on Android); elsewhere the phone's Back steps back a place.

export class SheetBack {
    constructor({ win = globalThis } = {}) {
        this.win = win;
        this.stack = [];
        this.watcher = null;
    }

    /** Is a sheet up? */
    get any() { return this.stack.length > 0; }

    /** A sheet is up: `close()` takes it down. Up again, it moves to the top. */
    up(key, close) {
        this.stack = this.stack.filter((s) => s.key !== key);
        this.stack.push({ key, close });
        this._watch();
    }

    /** A sheet went down by itself (a pull, a tap elsewhere). */
    down(key) {
        if (!this.stack.some((s) => s.key === key)) return;
        this.stack = this.stack.filter((s) => s.key !== key);
        this._watch();
    }

    /** Back: take the top sheet down. False when none is up, and Back steps back a place. */
    back() {
        const top = this.stack.pop();
        if (!top) return false;
        try { top.close(); } catch (_) { /* a sheet that cannot close never blocks Back */ }
        this._watch();
        return true;
    }

    /** One watcher while a sheet is up, none otherwise: with none, the phone's Back is the browser's. */
    _watch() {
        const Watcher = this.win.CloseWatcher;
        if (!this.any) { this.watcher?.destroy(); this.watcher = null; return; }
        if (this.watcher || !Watcher) return;
        try {
            const watcher = new Watcher();
            watcher.onclose = () => {
                if (this.watcher !== watcher) return;
                this.watcher = null;
                this.back();
            };
            this.watcher = watcher;
        } catch (_) { /* no watcher here: ← still closes the sheet */ }
    }
}
