// Collection | Discover, the trail and the phone bar's Filter: the parts of the header that are the
// same on a map and a table. Mixed into the app by app.js (mixin.js).
import { crossOut, discoverAt, readPair, writePair } from '../discover-pair.js';
import { discoverFromRoute, trackInHand } from '../discover-from.js';
import { MAP_HOME, hasGraph } from '../graph-tabs.js';
import { GROUPS } from '../explore/relations.js';
import { limitOf, nextStep, switchLayer } from '../explore/layers.js';
import { modeOf } from '../mode-switch.js';
import { capturePlace } from '../place-state.js';
import { heldFor, seedKey } from '../explore/discover-held.js';
import { exploresDiscover, parseRoute } from '../router.js';
import { anchorTrail, trailHtml } from '../trail.js';
import { playTrail } from '../trail-play.js';
import { canWalk } from '../graph/walk-from.js';
import { trackActions } from '../track-actions.js';

export class ModesPart {
    /** The other side of Collection | Discover: Discover from here, or the Collection place it was entered from, as it was. */
    switchMode(mode) {
        const r = this._route, from = modeOf(r);
        if (!r || from === mode) return undefined;
        // Two maps: the camera is carried across (atlas-view.js `home`).
        if (this._atlasView?._active) this._atlasView._handoff = this._atlasView._carry();
        if (mode === 'discover') {
            const { pair, resume } = crossOut(readPair(), { origin: location.hash, state: capturePlace(this) });
            writePair(pair);
            if (resume) return this.navigate(parseRoute(resume));
            return this.navigate({ view: 'discover', focus: r.focus, fav: r.fav, filter: r.filter, layers: r.layers, limits: r.limits, ...(r.graph ? {} : { tab: 'table' }) });
        }
        const pair = readPair();
        if (pair) {
            const out = this.navigate(parseRoute(pair.origin));
            // Its rows, scroll, selection and camera come back with it (place-state.js).
            this._arrival = { kind: 'return', state: pair.state };
            return out;
        }
        // Discover opened by its own address: its centre in Collection when it is yours.
        // One you don't own: the nearest thing of yours to it, else Collection as a whole.
        const payload = heldFor(seedKey(r.focus, r.ref))?.payload, seed = payload?.focus;
        const near = seed?.outside ? payload.neighbours?.[0]?.id || (payload.outside || []).flatMap((n) => n.near || [])[0] : r.focus;
        if (r.focus && !near) this.showNotification?.(`${seed?.name || 'That'} has no link to your collection`, 'info');
        return this.navigate({ view: this._graphTabs?.last || MAP_HOME, graph: r.tab !== 'table', focus: near || undefined, fav: r.fav, filter: r.filter });
    }

    /**
     * Discover from here: its map round this track, never the exploration left there. From Collection the pair starts
     * again, so Collection comes back as it was, as Back does; from elsewhere (a gig, Discover itself) it stays.
     */
    discoverFrom(id) {
        const route = discoverFromRoute(id);
        if (!route) return undefined;
        if (modeOf(this._route) === 'collection') {
            if (this._atlasView?._active) this._atlasView._handoff = this._atlasView._carry();
            writePair({ origin: location.hash, state: capturePlace(this), discover: null });
        }
        return this.navigate(route);
    }

    /** `c`: Discover from the track in hand. False with none, or where it isn't offered. */
    _discoverKey() {
        const id = trackInHand(this), item = id ? trackActions(this, [id]).find((a) => a.id === 'discover') : null;
        item?.run();
        return Boolean(item);
    }

    /** A kind of connection on or off, from Map settings or Connections in Info: one step back undoes it. */
    _setLayer(key, on) {
        // The others stay as they are; the last one off comes back to the starting one.
        return this.navigate({ ...this._route, layers: switchLayer(this._route?.layers, key, on) });
    }

    /** More of these kinds of connection, in one step back: 12 places each, then 24. */
    _widenLayers(keys) {
        const r = this._route, limits = { ...r?.limits };
        for (const key of keys) limits[key] = nextStep(limitOf(limits, key)) ?? limitOf(limits, key);
        return this.navigate({ ...r, limits });
    }

    /** The starting connections and places again. */
    _resetLayers() { return this.navigate({ ...this._route, layers: undefined, limits: undefined }); }

    /** Discover's place, kept for its switch as it moves. */
    _keepPair() {
        // New Releases and Shortlist are trips from it: the switch opens the exploration they left.
        if (this._route?.view !== 'discover' || !exploresDiscover(this._route)) return;
        const pair = readPair(), next = discoverAt(pair, location.hash);
        if (next !== pair) writePair(next);
    }

    /** The steps on the way here, oldest first (trail.js). */
    _trailSteps() { return anchorTrail(this._places.entries(), this._places.current().depth); }

    /** The trail for the place on screen, or ''. */
    _trailHtml() {
        const r = this._route, cur = this._places?.current?.();
        if (!cur || !r?.focus || !(hasGraph(r.view) || r.view === 'discover')) return '';
        return trailHtml(this._trailSteps(), { escapeHtml: (s) => this.escapeHtml(s), open: this._trailOpen === r.focus, here: r.focus, play: canWalk() });
    }

    /** A press in the trail: a name goes back to that step, "…" opens the older ones, ▶ plays the path. True when it was one. */
    _onTrailClick(e) {
        const step = e.target.closest?.('[data-trail-steps]');
        if (step) { this._places.go(-Number(step.dataset.trailSteps)); return true; }
        if (e.target.closest?.('[data-trail-play]')) { playTrail(this, this._trailSteps()); return true; }
        if (!e.target.closest?.('[data-trail-open]')) return false;
        this._trailOpen = this._route?.focus || null;
        this._repaintCollectionHeader?.();
        document.querySelector('#filterLine .trail-step')?.focus({ preventScroll: true });
        return true;
    }

    /** The phone bars' Filter (the map's and the table's): how many conditions, and whether it is open. */
    _syncFilterButtons({ count = 0, open = false } = {}) {
        for (const b of document.querySelectorAll('[data-phone-filter]')) {
            const n = b.querySelector('.n');
            if (n) { n.textContent = count > 0 ? String(count) : ''; n.hidden = !(count > 0); }
            b.setAttribute('aria-expanded', String(Boolean(open)));
            b.setAttribute('aria-label', count > 0 ? `Filter, ${count}` : 'Filter');
            b.classList.toggle('on', count > 0);
        }
    }
}
