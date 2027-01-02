// Discover's results for its Map and Table: which kind is counted, the filter as Discover can use it,
// and the header's words for both. The calculation is explore/discover-results.js. Mixed into the app
// by app.js (mixin.js).
import { readPair } from '../discover-pair.js';
import { discoverResults, kindForCollection, normalizeDiscover, pausedLines, KIND_WORDS, DISCOVER_KINDS } from '../explore/discover-results.js';
import { heldFor, seedKey } from '../explore/discover-held.js';
import { kindOfView } from '../graph-tabs.js';
import { parseRoute } from '../router.js';

export class DiscoverPart {
    /** The Collection kind Discover was entered from, or null (its own address). */
    _discoverFrom() { const p = readPair(); return p ? kindOfView(parseRoute(p.origin).view) : null; }

    /** The kind Discover counts: the address's, else the one nearest to where it was entered from. */
    _discoverKind(route = this._route) { return route?.of || kindForCollection(this._discoverFrom()); }

    /** The held answer for the seed on screen, as rows; null before one is in. */
    discoverSnapshot(route = this._route) {
        const kept = heldFor(seedKey(route?.focus, route?.ref));
        if (!kept) return null;
        if (this._snapshotOf?.kept !== kept) this._snapshotOf = { kept, snapshot: normalizeDiscover(kept.payload, { stale: kept.stale }) };
        return this._snapshotOf.snapshot;
    }

    /** What passes here. `kind` and `draft` (text being typed) stand in for the address's. */
    discoverResult({ kind = this._discoverKind(), draft, snapshot = this.discoverSnapshot() } = {}) {
        if (!snapshot) return null;
        return discoverResults(snapshot, { kind, filter: this.filterEngine.state, fav: this._favOnly(), unknown: Boolean(this._route?.unknown), draft });
    }

    /** The found nodes the map draws: every kind through the same filter as the table. */
    discoverShown(nodes) {
        const snapshot = this.discoverSnapshot();
        if (!snapshot) return nodes || [];
        const ids = new Set(DISCOVER_KINDS.flatMap((kind) => this.discoverResult({ kind, snapshot }).ids));
        return (nodes || []).filter((n) => ids.has(n.id));
    }

    /** The header's arguments for Discover's Map and Table. */
    _discoverHeader() {
        const result = this.discoverResult();
        if (!result) return { unit: 'releases' };
        return {
            unit: KIND_WORDS[result.kind][1], result: { counts: { primary: result.rows.length } },
            notes: [...pausedLines(result.paused).map((p) => ({ text: p.text })),
                ...(result.unknowns && !result.unknown ? [{ text: `${result.unknowns.toLocaleString('en-US')} unknown`, button: 'Include unknown', data: 'data-unknown="1"' }] : []),
                ...(result.unknown ? [{ button: 'Leave out unknown', data: 'data-unknown=""' }] : [])],
        };
    }

    /** The answer is in, or changed: the header on screen counts it. */
    _syncDiscoverHeader() {
        const args = this._headerArgs;
        if (this.currentView === 'discover' && args?.view === 'discover') this._renderCollectionHeader('discover', { ...args, notes: [], ...this._discoverHeader() });
    }

    _setUnknown(on) { return this.navigate({ ...this._route, unknown: on || undefined }); }
}
