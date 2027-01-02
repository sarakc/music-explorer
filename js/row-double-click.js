// A double click belongs to the row its first click chose (docs/guide/listening.md). That click
// selects the row, and Info's card may open under the pointer before the second click lands:
// the browser then gives the second click, and the dblclick, to the card, and nothing played.
// The table arms each first click on a row; a second click at the same spot that lands outside
// the row is taken here, does nothing to what it landed on, and runs the row's double click. The
// dblclick the browser sends after it is taken too: on a row redrawn between the clicks it would run
// the double click again, and pause what had just started.

export const DOUBLE_MS = 500;
export const DOUBLE_SLOP_PX = 4;

const armed = new WeakMap(); // document → { event, x, y, at, row, run } | null
const spent = new WeakSet(); // documents whose second click was taken, until the next click

function second(doc, event, now) {
    spent.delete(doc);
    // A phone's rows took this tap (phone-rows.js) and send the row its double click themselves.
    if (event.defaultPrevented) return;
    const first = armed.get(doc);
    if (!first || event === first.event) return; // the arming click itself, still on its way up
    armed.set(doc, null);
    if (event.detail !== 2 || now() - first.at > DOUBLE_MS) return;
    if (Math.abs(event.clientX - first.x) > DOUBLE_SLOP_PX || Math.abs(event.clientY - first.y) > DOUBLE_SLOP_PX) return;
    // Still on the row: its own dblclick handles it.
    if (first.row?.contains?.(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    spent.add(doc);
    first.run();
}

function double(doc, event) {
    if (!spent.delete(doc)) return;
    event.preventDefault();
    event.stopPropagation();
}

/** Call with a row's first click (`event.detail === 1`): `run` is what a double click on it does. */
export function armRowDoubleClick(event, row, run, { now = Date.now } = {}) {
    const doc = row?.ownerDocument;
    if (!doc || event.detail !== 1) return;
    if (!armed.has(doc)) {
        doc.addEventListener('click', (e) => second(doc, e, now), true);
        doc.addEventListener('dblclick', (e) => double(doc, e), true);
    }
    armed.set(doc, { event, x: event.clientX, y: event.clientY, at: now(), row, run });
}
