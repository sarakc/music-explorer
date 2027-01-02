// The playing row's mark in a tracks table (docs/guide/collection.md): the row's title carries
// ♪ (pulsing while it plays, components.css); scrolled out of view, a small marker at the
// table's top or bottom edge points to it, and a press goes back to it as the player's cover
// does. The side is pure; the marker is the table's (app/table.js).

/**
 * Where row `index` is against the rows on screen: 'above', 'below' or null (on screen, or not
 * in the table). `offset` is how far the viewport's top is into the rows, px; `header` the
 * sticky header's height over them.
 */
export function rowSide({ index, rowHeight, offset, viewportHeight, header = 0 }) {
    if (!(index >= 0) || !(rowHeight > 0) || !(viewportHeight > 0)) return null;
    const top = index * rowHeight, bottom = top + rowHeight;
    if (bottom <= offset + header + rowHeight / 2) return 'above';
    if (top >= offset + viewportHeight - rowHeight / 2) return 'below';
    return null;
}

const ARROW = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2.5 10 8.5H2z" fill="currentColor"/></svg>';

/**
 * The marker for one drawn table: kept on the playing row's side while it is off screen.
 * `rows()` is the table's order, `offset()` and `viewport()` its scroll, `onPress` goes to the
 * row. Returns { update, teardown }.
 */
export function tablePlayingMarker({ wrapper, scroller, player, rows, rowHeight, offset, header = () => 0, onPress }) {
    const doc = wrapper?.ownerDocument;
    if (!doc || !scroller || !player) return { update() {}, teardown() {} };
    const el = doc.createElement('button');
    el.type = 'button';
    el.className = 'table-playing-edge';
    el.hidden = true;
    el.setAttribute('aria-label', 'Back to the playing track');
    el.title = 'Back to the playing track (p)';
    el.innerHTML = `${ARROW}<span aria-hidden="true">♪</span>`;
    el.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); onPress?.(); });
    wrapper.appendChild(el);
    let side = null;
    const update = () => {
        const id = player.currentTrack?.id;
        const index = id == null || !player.isPlaying ? -1 : rows().findIndex((t) => String(t.id) === String(id));
        const next = rowSide({ index, rowHeight: rowHeight(), offset: offset(), viewportHeight: scroller.clientHeight, header: header() });
        if (next) {
            // Fixed over the scroller's edge, at its left.
            const box = scroller.getBoundingClientRect();
            el.style.left = `${Math.round(box.left + 8)}px`;
            el.style.top = next === 'above' ? `${Math.round(box.top + header() + 6)}px` : `${Math.round(box.bottom - 34)}px`;
        }
        if (next === side) return;
        side = next;
        el.hidden = !side;
        el.dataset.side = side || '';
    };
    const off = player.subscribe?.(update);
    update();
    return { update, teardown: () => { off?.(); el.remove(); } };
}
