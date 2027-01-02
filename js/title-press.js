// A track's title in a table is a link to its page, and a double click on it plays the track, as on
// the rest of the row (docs/guide/listening.md). One click therefore waits out a second before it
// opens the page. The keyboard's Enter, which cannot be doubled, opens at once.

export const TITLE_WAIT_MS = 300;

let waiting = null; // the first click: { id, timer }

/** A click on track `id`'s title: `play` on the second in time, else `open`. `plays`: can it play here? */
export function titlePress(event, { id, plays, open, play, ms = TITLE_WAIT_MS }) {
    const first = waiting;
    if (first) clearTimeout(first.timer);
    waiting = null;
    if (!plays || !event?.detail) return void open();
    if (first?.id === id) return void play();
    waiting = { id, timer: setTimeout(() => { waiting = null; open(); }, ms) };
}

let holding = null; // Info, waiting for the second click

/**
 * A click that shows its track in Info, on a row or tile a double click plays (U3). Info that shows already
 * follows at once. Closed, it waits out a second click, so a double click leaves it closed.
 */
export function infoPress(event, { showing, plays, open, ms = TITLE_WAIT_MS }) {
    clearTimeout(holding);
    holding = null;
    if (event?.detail > 1 && plays) return;
    if (showing || !plays || !event?.detail) return void open();
    holding = setTimeout(() => { holding = null; open(); }, ms);
}
