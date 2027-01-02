// What the map is on and the walk that led there: the trail (up to four steps; the line under the header names them,
// app/header.js), the keys that act on the pick, and what ⓘ opens (info-button.js). The pure helpers come first.
import { VIEWER, visitorHides } from '../viewer-profile.js';
import { siteLinks, openSite, KEY_SITE } from '../site-links.js';
import { supports } from '../capabilities.js';
import { canWalk } from './walk-from.js';

// ▶ and ⤨: left out in the viewer and without playback (capabilities.js).
const plays = () => !VIEWER && supports('playback') && canWalk();

export const TRAIL_MAX = 4;
const STEP_MS = 8000; // a click's step still counts when its selection lands this late

/**
 * The trail after a new selection. Back to a step on it cuts it there; a step taken on the
 * map keeps the selection it left (at most TRAIL_MAX); a jump (Random, search, Shuffle, an
 * address) starts over. `previous` carries its `colour`.
 */
export function stepTrail(trail, { previous = null, focus = null, step = false } = {}) {
    if (!focus?.id) return trail;
    const at = trail.findIndex((t) => t.id === focus.id);
    if (at >= 0) return trail.slice(0, at);
    if (previous?.id === focus.id) return trail;
    if (!step || !previous?.id) return [];
    const crumb = { id: previous.id, name: previous.name || '', type: previous.type || 'artist', colour: previous.colour || null };
    return [...trail, crumb].slice(-TRAIL_MAX);
}

export class SelectionBar {
    constructor(view) {
        this.v = view; this.trail = []; this.pending = null;
    }

    /** A click on the map is about to select another node: the step starts from here. */
    markStep(fromId) { this.pending = { from: fromId || null, at: Date.now() }; this.kept = null; }

    /** Back, Forward or a reload returned to the selection `focusId`: the trail it had comes back
     *  with it (place-state.js), now or when that selection lands. */
    restoreTrail(focusId, trail) {
        this.kept = focusId ? { id: focusId, trail: (trail || []).map((t) => ({ ...t })) } : null;
        if (this.kept && this.v.focus?.id === focusId) { this.trail = this.kept.trail; this.render(); }
    }

    onFocus(previous) {
        const f = this.v.focus, p = this.pending;
        this.pending = null;
        // A selection that arrives by address would start the trail over: a returned one keeps its own.
        if (this.kept?.id === f?.id) { this.trail = this.kept.trail; this.render(); return; }
        this.kept = null;
        const step = Boolean(p && previous && p.from === previous.id && Date.now() - p.at < STEP_MS);
        const left = previous ? { ...previous, colour: this._colour(previous) } : null;
        this.trail = stepTrail(this.trail, { previous: left, focus: f, step });
        this.render();
    }

    onClear() { this.trail = []; this.pending = null; this.kept = null; this.render(); }

    _colour(node) {
        const a = this.v.atlas, fills = this.v.fills;
        if (!a || !fills || !node) return null;
        const host = typeof node.host === 'string' ? node.host : node.host?.id;
        const own = a.byId.get(node.id) || (host && a.byId.get(host));
        return own ? fills[own.i] || null : null;
    }

    _infoOpen() { const slot = this.v.app?.rightSlot; return Boolean((slot?.reads ? slot.reads('details') : slot?.shows?.('details')) && this.v.app?.panel?.isOpen); }

    /** What the map is on: the look on Collection's map, else the subgraph's centre. */
    shown() {
        const v = this.v;
        return (!v.discover && v.peek) || v.focus || null;
    }

    /** The pick or the trail changed: ⓘ follows. */
    render() { this.v.app?.infoButton?.sync?.(); }

    /** ⓘ and `i`: Info on what the map is on, or closed again. */
    toggleInfo() {
        const slot = this.v.app?.rightSlot;
        if (this._infoOpen()) slot?.collapse?.({ restoreFocus: false });
        else this.v.showInfo();
    }

    /** ⤨ and `s`: the walk from what the map is on. */
    walk() {
        const f = this.shown();
        if (!f?.id || f.outside) return false;
        this.v.walk?.({ id: f.id, type: f.type, name: f.name });
        return true;
    }

    /** `b`, `d`, `y`, `w` with Info closed: that site for what the map is on. True when it has one. */
    openSite(key) {
        const f = this.shown(), site = KEY_SITE[key];
        const link = (known = {}) => siteLinks({ type: f.type, name: f.name || '', artist: f.artist || '', ...known }).find((l) => l.site === site);
        if (!f?.id || !link()) return false;
        this._linked(f, site).then((known) => { const l = link(known); openSite(l.href, site); });
        return true;
    }

    /** An owned artist's or label's linked Bandcamp page or Discogs identity replaces the search, as in Info. */
    async _linked(f, site) {
        if (f.outside || !['artist', 'label'].includes(f.type) || !['bandcamp', 'discogs'].includes(site) || visitorHides('links')) return {};
        try {
            const res = await fetch(`/api/links/${encodeURIComponent(f.id)}`);
            const found = res.ok ? (await res.json()).links?.[site] : null;
            if (found?.state !== 'linked' || !found.url) return {};
            return { [site]: site === 'discogs' ? { type: f.type, id: String(found.url).split('/').pop() } : found.url };
        } catch (_) { return {}; /* the search stays */ }
    }

    /** The pick's keys: Backspace steps back along the trail, `i` is Info on what the map is on, `s` walks from it. True when it took the key. */
    key(e) {
        if (!this.shown() || e.metaKey || e.ctrlKey || e.altKey) return false;
        if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return false;
        if (e.key === 'Backspace' && this.trail.length && this.v.focus) { this.v.stepBack(this.trail[this.trail.length - 1].id); return true; }
        if (e.key === 'i' && !e.shiftKey) { this.toggleInfo(); return true; }
        if (e.key === 's' && !e.shiftKey && plays() && this.walk()) return true;
        return false;
    }
}
