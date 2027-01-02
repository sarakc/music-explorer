// The playing track's mark when its node is off screen (docs/guide/map-and-discover.md): a small
// arrow at the map's edge pointing to it. A press goes back to the playing track and follows the
// music again, as the player's cover does. On screen the node has its pulse (atlas-draw.js).
// The spot is pure; the button is the map's.

const MARGIN = 14; // px from the map's edge (and from what covers it) to the arrow's middle

/**
 * Where the arrow sits for a node at screen point `p` ({ x, y }), in a map W × H whose
 * `inset` ({ top, right, bottom, left }) is covered: on the edge of the open part, on the
 * line from its middle to the node, with the angle (radians) towards the node. Null while
 * the node is in the open part.
 */
export function edgeSpot({ p, W, H, inset = {} }) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !(W > 0) || !(H > 0)) return null;
    const left = (inset.left || 0) + MARGIN, top = (inset.top || 0) + MARGIN;
    const right = W - (inset.right || 0) - MARGIN, bottom = H - (inset.bottom || 0) - MARGIN;
    if (right <= left || bottom <= top) return null;
    if (p.x >= left && p.x <= right && p.y >= top && p.y <= bottom) return null;
    const cx = (left + right) / 2, cy = (top + bottom) / 2, dx = p.x - cx, dy = p.y - cy;
    const t = Math.min(dx ? (dx > 0 ? right - cx : left - cx) / dx : Infinity, dy ? (dy > 0 ? bottom - cy : top - cy) / dy : Infinity);
    return { x: Math.round(cx + dx * t), y: Math.round(cy + dy * t), angle: Math.atan2(dy, dx) };
}

const ARROW = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 3.5 12.5 8 4 12.5 6 8z" fill="currentColor"/></svg>';

/** The arrow's button over the map. `onPress` goes back to the playing track. */
export class PlayingEdge {
    constructor({ onPress } = {}) { this.onPress = onPress; this.el = null; this._key = ''; }

    mount(parent) {
        this.el?.remove();
        this._key = '';
        if (!parent?.ownerDocument) { this.el = null; return; }
        const el = this.el = parent.ownerDocument.createElement('button');
        el.type = 'button';
        el.className = 'atlas-playing-edge';
        el.hidden = true;
        el.setAttribute('aria-label', 'Back to the playing track');
        el.title = 'Back to the playing track (p)';
        el.innerHTML = `<span class="ape-pulse" aria-hidden="true"></span>${ARROW}`;
        // The map's own pointer handlers never see a press on it.
        for (const t of ['pointerdown', 'mousedown', 'dblclick', 'wheel', 'contextmenu']) el.addEventListener(t, (e) => e.stopPropagation());
        el.addEventListener('click', (e) => { e.preventDefault(); this.onPress?.(); });
        parent.appendChild(el);
    }

    /** Show the arrow at `spot` (edgeSpot), with `colour` as its ink, or hide it with none. */
    place(spot, colour = null) {
        const el = this.el;
        if (!el) return;
        const key = spot ? `${spot.x}|${spot.y}|${spot.angle.toFixed(2)}|${colour || ''}` : '';
        if (key === this._key) return;
        this._key = key;
        el.hidden = !spot;
        if (!spot) return;
        el.style.transform = `translate(${spot.x}px, ${spot.y}px)`;
        el.style.setProperty('--angle', `${spot.angle}rad`);
        if (colour) el.style.setProperty('--thing', colour); else el.style.removeProperty('--thing');
    }
}
