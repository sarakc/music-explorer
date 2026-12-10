// The first-run surface (any-library spec, Part 4): what every Collection tab, Grid or
// Graph, and Charts draw while the library has no tracks.
import { FORMATS_LINE } from './visitor/formats.js';

/** Collection's tabs and Charts: the views that draw the surface on an empty library. */
export const FIRST_RUN_VIEWS = new Set(['collection', 'artists', 'albums', 'labels', 'tags', 'playlists', 'charts']);

export function firstRunHtml() {
    return `<section class="first-run" data-first-run>
        <h2 class="first-run-title">No music yet</h2>
        <button type="button" class="btn btn-primary" data-first-run-pick>Library file…</button>
        <p class="first-run-formats muted">${FORMATS_LINE}</p>
    </section>`;
}

/**
 * Draws the surface into `host`. Library file… opens the Import Wizard's picker; until the
 * wizard's app step is built it opens Settings › Other imports (`openImports`).
 */
export function renderFirstRun(host, { openImports }) {
    host.innerHTML = firstRunHtml();
    host.querySelector('[data-first-run-pick]')?.addEventListener('click', () => openImports());
}
