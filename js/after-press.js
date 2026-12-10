// Work held until the press under way ends. A filter band repaint that lands between a pointerdown
// and its click replaces the control pressed, and the click is lost: leaving the BPM or Year pair
// by pressing another band control commits after that control's click instead. With no press
// under way the work runs at once.

export function createAfterPress({ doc = document, defer = (fn) => setTimeout(fn, 0) } = {}) {
    let pressing = false;
    let queued = [];
    const down = () => { pressing = true; };
    // The click follows pointerup in the same task; `defer` runs the work after it.
    const up = () => {
        if (!pressing) return;
        pressing = false;
        const run = queued;
        queued = [];
        if (run.length) defer(() => { for (const fn of run) fn(); });
    };
    doc.addEventListener('pointerdown', down, true);
    doc.addEventListener('pointerup', up, true);
    doc.addEventListener('pointercancel', up, true);
    doc.defaultView?.addEventListener?.('blur', up);
    return (fn) => { if (pressing) queued.push(fn); else fn(); };
}
