// What List in view lists (docs/guide/collection.md): the primary results whose marks are drawn with
// their centres in the uncovered part of the map, at the moment it is pressed. Pure.

/**
 * `nodes`: the atlas's nodes ({ i, id }); `drawn(i)`: is its mark on screen now (not thinned away);
 * `primary`: the result ids; `spot(i)`: its centre in px; `free`: the uncovered rectangle
 * { left, top, right, bottom }; `covers`: rectangles of controls over it.
 */
export function primaryInView({ nodes = [], drawn = () => true, primary = null, spot, free, covers = [] } = {}) {
    const ids = [];
    if (!free) return ids;
    for (const n of nodes) {
        if ((primary && !primary.has(n.id)) || !drawn(n.i)) continue;
        const { x, y } = spot(n.i);
        if (!(x >= free.left && y >= free.top && x <= free.right && y <= free.bottom)) continue;
        if (covers.some((c) => x >= c.left && x <= c.right && y >= c.top && y <= c.bottom)) continue;
        ids.push(n.id);
    }
    return ids;
}

/** The token's symbol: a viewfinder, the four corners of a frame (STYLE.md, Controls). */
export const IN_VIEW_GLYPH = '<svg class="kg" viewBox="0 0 12 12" aria-hidden="true"><path d="M1.5 4.2V1.5h2.7M7.8 1.5h2.7v2.7M10.5 7.8v2.7H7.8M4.2 10.5H1.5V7.8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
