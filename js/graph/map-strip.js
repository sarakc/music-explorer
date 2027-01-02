// The map's tools (docs/guide/map-and-discover.md). All are always shown. On the Mac they end the line over the map in
// three groups: Zoom out and in, Fit all and Focus (#viewMap); ☆ (emphasize favorites), Random and Night sky (#viewPair;
// a table has the last two, tablePairHtml); Map settings (map-settings.js) and Full screen (#viewEnd). On a phone Fit all,
// Focus, Random, Night sky and Map settings are one card at the foot.

// Random: a four-point sparkle. Fit all: the frame's corners pushed out. Focus: a target.
export const MOON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M13.2 10.2A5.6 5.6 0 0 1 5.8 2.8a5.6 5.6 0 1 0 7.4 7.4Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
export const SUN = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 1.2v1.6M8 13.2v1.6M1.2 8h1.6M13.2 8h1.6M3.2 3.2l1.1 1.1M11.7 11.7l1.1 1.1M3.2 12.8l1.1-1.1M11.7 4.3l1.1-1.1" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
export const SPARKLE = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M8 1.6C8.5 5.4 10.6 7.5 14.4 8 10.6 8.5 8.5 10.6 8 14.4 7.5 10.6 5.4 8.5 1.6 8 5.4 7.5 7.5 5.4 8 1.6Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>';
export const WHOLE_MAP = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><circle cx="8" cy="8" r="4.6"/><circle cx="8" cy="8" r="1.3" fill="currentColor" stroke="none"/><path d="M8 1.4v2M8 12.6v2M1.4 8h2M12.6 8h2"/></svg>';
export const FIT_ALL = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5.6V2h3.6M10.4 2H14v3.6M14 10.4V14h-3.6M5.6 14H2v-3.6M2.2 2.2l3.6 3.6M13.8 2.2l-3.6 3.6M13.8 13.8l-3.6-3.6M2.2 13.8l3.6-3.6"/></svg>';
export const FULL_SCREEN = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M9.6 2.4h4v4M13.4 2.6 9.2 6.8M6.4 13.6h-4v-4M2.6 13.4l4.2-4.2"/></svg>';
export const SLIDERS = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><path d="M2 4.5h6.2M12 4.5h2M2 11.5h2M7.8 11.5H14"/><circle cx="10.1" cy="4.5" r="1.8"/><circle cx="5.9" cy="11.5" r="1.8"/></svg>';

const STROKE = 'viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"';
const MINUS = `<svg ${STROKE}><path d="M3 8h10"/></svg>`, PLUS = `<svg ${STROKE}><path d="M3 8h10M8 3v10"/></svg>`;
const STAR = `<svg ${STROKE}><path d="m8 1.9 1.85 3.95 4.25.55-3.1 3 .8 4.3L8 11.6l-3.8 2.1.8-4.3-3.1-3 4.25-.55Z"/></svg>`;

const button = (id, label, title, icon, more = '') => `<button type="button" class="atlas-chip atlas-icon" id="${id}" title="${title}" aria-label="${label}"${more}>${icon}</button>`;
/** The strip's buttons, each alone, for whoever lays them out. */
export const stripButtons = () => ({
    out: button('atlasZoomOut', 'Zoom out', 'Zoom out (−)', MINUS),
    in: button('atlasZoomIn', 'Zoom in', 'Zoom in (+)', PLUS),
    favorites: button('atlasFavorites', 'Emphasize favorites', 'Emphasize favorites', STAR, ' aria-pressed="false"'),
    fit: button('atlasFit', 'Fit all', 'Fit all (0)', FIT_ALL, ' aria-pressed="false"'),
    focus: button('atlasFocus', 'Focus', 'Focus', WHOLE_MAP, ' aria-pressed="false"'),
    random: button('atlasRandom', 'Random', 'Random', SPARKLE),
    sky: button('atlasSky', 'Night sky', 'Night sky', MOON, ' aria-pressed="false"'),
    full: button('atlasFull', 'Full screen', 'Full screen', FULL_SCREEN),
    settings: button('atlasSettings', 'Map settings', 'Map settings', SLIDERS, ' aria-expanded="false" aria-haspopup="dialog"'),
});

const strip = (buttons, label) => `<span class="atlas-strip" role="group" aria-label="${label}">${buttons}</span>`;
const PANEL = '<div class="map-settings-host" id="mapSettings"></div>';

/** The strip and where the settings' panel opens: a phone's whole card, or the Mac's first group. */
export function stripHtml({ phone = false, b = stripButtons() } = {}) {
    return phone ? strip(b.fit + b.focus + b.random + b.sky + b.settings, 'Map') + PANEL : strip(b.out + b.in + b.fit + b.focus, 'Map');
}

/** The Mac's second group: ☆, Random and Night sky. */
export const mapPairHtml = (b = stripButtons()) => b.favorites + b.random + b.sky;

/** The Mac's last group: Map settings, with where its panel opens, and Full screen. */
export const mapEndHtml = (b = stripButtons()) => strip(b.settings + b.full, 'View') + PANEL;

/** Random and Night sky for a table (table-moves.js does them): the same two symbols, in the same place as the map's. */
export const tablePairHtml = () => `<button type="button" class="atlas-chip atlas-icon" data-table-move="random" title="Random" aria-label="Random">${SPARKLE}</button><button type="button" class="atlas-chip atlas-icon" data-table-move="sky" title="Night sky" aria-label="Night sky">${MOON}</button>`;

/**
 * A pair's thumb slides to the half just pressed: `pair` ('view', 'mode') and the way it goes. The bar
 * it slides in may be drawn a moment later (the map's or the table's), so the mark waits for it.
 */
export function slidePair(pair, way, doc = globalThis.document) {
    const root = doc?.documentElement;
    if (!root) return;
    clearTimeout(slidePair.timer);
    root.dataset.slide = `${pair}-${way}`;
    slidePair.timer = setTimeout(() => { delete root.dataset.slide; }, 900);
}

/** The view switch's mark slides from one symbol to another (`graph`, `grid`, `charts`), past the middle one too. */
export function slideView(from, to, doc = globalThis.document) {
    const at = ['graph', 'grid', 'charts'], by = at.indexOf(to) - at.indexOf(from);
    if (by) slidePair('view', `${by > 0 ? 'right' : 'left'}${Math.abs(by) > 1 ? '-2' : ''}`, doc);
}
