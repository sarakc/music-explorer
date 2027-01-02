// The look (docs/guide/map-and-discover.md): one node picked out to read about, as the selected
// row is in the table. The code calls it the peek; no word for it shows. On Collection's map a
// click on a node makes it the subgraph's centre at once (no Focus here step); a look comes from
// elsewhere (the Go list, Random, the cover, `p`, the map opening on the playing track) and never
// changes the subgraph, the address, the table, the queue or what is dimmed until it is clicked.
// Discover's map has the same clicks. Pure: no DOM. AtlasView keeps the state and wires it.

/**
 * A click on Collection's map: 'focus' (a node other than the centre: it becomes the centre), 'info'
 * (the centre: Info opens on it), 'leave' (empty ground with a subgraph: it is left, one undo step,
 * and any look ends), 'end' (empty ground with a look alone) or 'none'.
 */
export function lookClick({ hitId = null, centreId = null, lookId = null } = {}) {
    if (!hitId) return centreId ? 'leave' : lookId ? 'end' : 'none';
    if (hitId === centreId) return 'info';
    return 'focus';
}

/**
 * Does this click wait out the double-click time, so a double-click (which plays) never opens Info
 * or leaves? A new centre doesn't wait: a double-click makes it the centre with its first click and
 * plays it with its second.
 */
export const lookWaits = (act) => act === 'info' || act === 'leave';

/**
 * The look's lines with no subgraph: its strongest links (`links`: [j, score] pairs) to nodes
 * on the map now (`shown(j)`), at most `max`, as [j, score], strongest first; ties by index.
 */
export function lookLineTargets(links, shown, max) {
    const best = new Map();
    for (const [j, score] of links || []) if (shown(j) && !(best.get(j) >= score)) best.set(j, score);
    return [...best].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, Math.max(0, max));
}
