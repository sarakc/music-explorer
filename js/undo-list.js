// The tab's list of steps for ⌘Z and ⌘⇧Z (docs/specs/2026-12-02-undo-design.md). Pure: every
// operation returns a new list and never changes its input. `done` holds the steps that can be
// taken back, oldest first; `undone` the steps that were taken back and can be put back, the
// next to put back last. A step is any object; the list reads only `redo` (whether it can be
// put back) and `ids` (how many track ids it holds, for the cap).

export const STEP_CAP = 50;
export const ID_CAP = 200000;

export const emptyUndoList = () => ({ done: [], undone: [] });

const weight = (step) => Math.max(0, Number(step?.ids) || 0);

/** The ids every step in the list holds, on both sides. */
export const listIds = (list) => [...list.done, ...list.undone].reduce((n, s) => n + weight(s), 0);

/** A new change: it goes on top, the redo side empties, and the oldest steps go past either cap. */
export function pushStep(list, step, { stepCap = STEP_CAP, idCap = ID_CAP } = {}) {
    const done = [...list.done, step];
    let ids = done.reduce((n, s) => n + weight(s), 0);
    let from = Math.max(0, done.length - stepCap);
    for (let i = 0; i < from; i += 1) ids -= weight(done[i]);
    while (from < done.length - 1 && ids > idCap) { ids -= weight(done[from]); from += 1; }
    return { done: done.slice(from), undone: [] };
}

/** Take `step` (the newest when none is named) off the undo side. `at` is where it was. */
export function takeBack(list, step = list.done[list.done.length - 1]) {
    const at = step ? list.done.indexOf(step) : -1;
    if (at < 0) return { list, step: null, at: -1 };
    return { list: { ...list, done: list.done.filter((_, i) => i !== at) }, step, at };
}

/** Take `step` (the last taken back when none is named) off the redo side. */
export function putBack(list, step = list.undone[list.undone.length - 1]) {
    const at = step ? list.undone.indexOf(step) : -1;
    if (at < 0) return { list, step: null, at: -1 };
    return { list: { ...list, undone: list.undone.filter((_, i) => i !== at) }, step, at };
}

/** A step taken back: onto the redo side when it can be put back, else gone. */
export const undoneStep = (list, step) => (step.redo ? { ...list, undone: [...list.undone, step] } : list);

/** A step put back: onto the undo side again; the redo side keeps the rest. */
export const redoneStep = (list, step) => ({ ...list, done: [...list.done, step] });

/** A step that did not run (a question answered no): back where it was, on `side`. */
export function returnStep(list, step, at, side = 'done') {
    const steps = [...list[side]];
    steps.splice(Math.min(Math.max(0, at), steps.length), 0, step);
    return { ...list, [side]: steps };
}

/** Drop a step from either side (a refused step, a cleared selection that was overtaken). */
export function dropStep(list, step) {
    if (!list.done.includes(step) && !list.undone.includes(step)) return list;
    return { done: list.done.filter((s) => s !== step), undone: list.undone.filter((s) => s !== step) };
}
