// Icons for actions drawn without words (docs/STYLE.md: an icon-only button names itself in its
// aria-label and its hover hint). Line icons on a 24 grid, stroked in currentColor.
import { GRID_ICON, GRAPH_ICON } from './graph-tabs.js';
import { ICONS } from './symbols.js';

const line = (d) => `<svg class="act-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;

export const ACTION_ICONS = Object.freeze({
    // Three lines, the next one played: a triangle above them.
    'play-next': line('M4 12h11M4 17h11M4 22h7M14 2.5v7l5.5-3.5z'),
    // Three lines and a plus: onto the end of the queue.
    queue: line('M4 6h11M4 11h11M4 16h7M18 13v8M14 17h8'),
    // A note and a plus: into a playlist.
    playlist: line('M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM9 18V5l8-2M19 11v8M15 15h8'),
    info: line('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.5M12 7.6v.2'),
    clear: line('M6 6l12 12M18 6L6 18'),
    plus: line('M12 5v14M5 12h14'),
    // A bookmark: onto the Shortlist.
    shortlist: line('M6.5 3.5h11v17L12 16.5l-5.5 4z'),
    explore: GRAPH_ICON,
    // Discover's compass: from here.
    discover: ICONS.compass,
    table: GRID_ICON,
});

/** One icon button. `attrs`: the button's other attributes, already escaped. */
export function iconButtonHtml(id, label, { cls = 'act-icon-btn', attrs = '', pressed = null, glyph = null } = {}) {
    const press = pressed === null ? '' : ` aria-pressed="${pressed}"`;
    const safe = String(label).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    return `<button type="button" class="${cls}" aria-label="${safe}" title="${safe}"${press}${attrs ? ` ${attrs}` : ''}>${glyph ?? ACTION_ICONS[id] ?? ''}</button>`;
}

const SHORTLISTED = '<svg class="act-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M6.5 3.5h11v17L12 16.5l-5.5 4z"/></svg>';

/** Shortlist as a bookmark: outline to add, filled (and disabled) once on the Shortlist. `attr`: its data attribute. */
export function shortlistButtonHtml(attr, listed = false) {
    const label = listed ? 'On Shortlist' : 'Shortlist';
    return `<button type="button" class="nr-act nr-icon${listed ? ' is-on' : ''}" ${attr} aria-label="${label}" title="${label}"${listed ? ' disabled' : ''}>${listed ? SHORTLISTED : ACTION_ICONS.shortlist}</button>`;
}

/** A Shortlist button once its track is on the Shortlist. */
export function markShortlisted(btn) {
    btn.disabled = true;
    btn.classList.add('is-on');
    btn.setAttribute('aria-label', 'On Shortlist');
    btn.title = 'On Shortlist';
    btn.innerHTML = SHORTLISTED;
}
