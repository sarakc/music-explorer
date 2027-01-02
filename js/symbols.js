// The symbols that stand for words in the cards, menus and rows (docs/STYLE.md): only the kinds
// (Tracks, Artists, Albums, Labels, Tags) keep their words. A control drawn as a symbol names
// itself in its aria-label and its title (the Mac's hover hint, the phone's long-press label,
// hover-hint.js). Line symbols on a 16 grid, stroked in currentColor; the sections on a 24 grid.

const svg = (body, { size = 16, stroke = true } = {}) => `<svg viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"${stroke ? ' fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"' : ''}>${body}</svg>`;

export const ICONS = Object.freeze({
    chart: svg('<path d="M2.5 13.5h11M4.5 11V8.5M8 11V3M11.5 11V6.5"/>'),
    // ▶ plays this: the thing's tracks in order.
    play: svg('<path d="M4.5 2.8v10.4L13 8z" fill="currentColor" stroke="none"/>'),
    // ⤨ walks from this: crossed arrows, as the player's shuffle (walk-from.js).
    walk: svg('<path d="M2.5 4.5h1.8c1.3 0 2.1.6 2.8 1.6l2 3.3c.7 1 1.5 1.6 2.8 1.6h1.6M2.5 11h1.8c.9 0 1.6-.3 2.2-.9M9.8 5.4c.6-.6 1.3-.9 2.2-.9h1.5M11.6 2.7l1.9 1.8-1.9 1.8M11.6 9.2l1.9 1.8-1.9 1.8"/>'),
    // Focus here: corner brackets round a dot (the node becomes the centre).
    focus: svg('<path d="M2.5 5.5v-3h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3"/><circle cx="8" cy="8" r="1.7" fill="currentColor" stroke="none"/>'),
    info: svg('<circle cx="8" cy="8" r="6.25"/><path d="M8 7.2v4"/><circle cx="8" cy="4.9" r=".95" fill="currentColor" stroke="none"/>'),
    plus: svg('<path d="M8 3v10M3 8h10"/>'),
    check: svg('<path d="M3 8.6l3.3 3.2L13 4.6"/>'),
    // Open in its own page: a box with an arrow out of it.
    open: svg('<path d="M9 2.5h4.5V7M13.5 2.5 7.5 8.5M11.5 9.5v3.5a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V5a.5.5 0 0 1 .5-.5h3.5"/>'),
    // Publish to Rekordbox: an arrow up out of a tray.
    publish: svg('<path d="M8 10.5V2.5M4.8 5.5 8 2.5l3.2 3M2.5 9.5v3.5h11V9.5"/>'),
    sort: svg('<path d="M5 3v10M2.8 10.8 5 13l2.2-2.2M11 13V3M8.8 5.2 11 3l2.2 2.2"/>'),
    filter: svg('<path d="M2.5 3.5h11L9.3 8.6v4l-2.6 1V8.6z"/>'),
    // Show on Discover (no kind to name): stacked layers.
    layers: svg('<path d="m8 2.5 5.5 3-5.5 3-5.5-3zM2.5 8.5l5.5 3 5.5-3M2.5 11.2l5.5 3 5.5-3"/>'),
    // Links: two nodes joined by a line.
    links: svg('<circle cx="3.8" cy="11.2" r="1.8"/><circle cx="12.2" cy="4.8" r="1.8"/><path d="M5.4 10c1.8-.6 3.4-2.2 5.2-4"/>'),
    dismiss: svg('<path d="M4 4l8 8M12 4l-8 8"/>'),
    // Discover: a compass.
    compass: svg('<circle cx="8" cy="8" r="6.2"/><path d="m10.6 5.4-1.5 3.7-3.7 1.5 1.5-3.7z"/>'),
    // New Releases: a record with a plus at its edge.
    fresh: svg('<path d="M8 2a6 6 0 1 0 6 6"/><circle cx="8" cy="8" r="1.6"/><path d="M12.5 1v5M10 3.5h5"/>'),
    // Collection: records on a shelf.
    collection: svg('<path d="M3 2.5v11M6 2.5v11M9 2.5v11M11.2 3l2.6 10.3"/>'),
    // Discover's list of what is near: lines with a dot before each.
    list: svg('<path d="M6 4h7.5M6 8h7.5M6 12h7.5"/><circle cx="2.8" cy="4" r=".9" fill="currentColor" stroke="none"/><circle cx="2.8" cy="8" r=".9" fill="currentColor" stroke="none"/><circle cx="2.8" cy="12" r=".9" fill="currentColor" stroke="none"/>'),
    // More of a card's controls: three dots.
    more: svg('<circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/>', { stroke: false }).replace('<svg ', '<svg fill="currentColor" '),
    // Edit tags: a tag.
    tag: svg('<path d="M2.5 2.5h5.3l5.7 5.7-5.3 5.3-5.7-5.7z"/><circle cx="5.4" cy="5.4" r="1" fill="currentColor" stroke="none"/>'),
});

// The sections, as the phone's tab bar draws them: records on a shelf, a compass, a list with a
// note, a spanner, sliders.
export const SECTION_PATHS = Object.freeze({
    collection: 'M5 4v16M9.5 4v16M14 4.5l5.5 15',
    discover: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z',
    favorites: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z',
    gigs: 'M4 6h11M4 11h11M4 16h6M18.5 18.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM18.5 18.5V7l2.5-1',
    tools: 'M14.5 4.5a4 4 0 0 0-5 5L4 15v3h3l5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-2.5-.5-.5-2.5z',
    settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
});

/** A section's symbol, or '' for none. `cls` names the svg's class; `size` its px. */
export function sectionIcon(id, { cls = '', size = 18 } = {}) {
    const d = SECTION_PATHS[id];
    return d ? `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>` : '';
}

/** A row's action as a symbol (`nr-act nr-icon`): its words are its label and its title. `label` is escaped already. */
export const iconAct = (tag, attrs, label, icon) => `<${tag} class="nr-act nr-icon" ${attrs} aria-label="${label}" title="${label}">${icon}</${tag}>`;
