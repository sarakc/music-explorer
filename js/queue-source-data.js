// The queue panel's sources from the app's data: the collection as the Collection table lists it,
// the same narrowed by ☆ and the Filter band, and Around the playing track (what Around its artist
// lists with the starting reasons and places, spread across its artists). The rows are queue-sources.js'.
import { isStashedTrack } from './stash.js';
import { shownTracks } from './new-tracks.js';
import { isLocalPlayable } from './player.js';
import { favoriteTrackFilter } from './favorites-filter.js';
import { leadArtistId } from './credits-graph.js';
import { AtlasData } from './graph/atlas-data.js';
import { AroundScope } from './around-scope.js';
import { spreadArtists } from './graph/subgraph.js';
import { baseRows, sourceMenuRows } from './queue-sources.js';

/** Every source plays playable tracks only, stashed tracks left out. */
export const sourcePlayable = (t) => isLocalPlayable(t) && !isStashedTrack(t);

/** Keep each row's tracks beside its ids, so the player knows them. */
const withTracks = (rows, byId) => rows.map((r) => ({ ...r, tracks: r.trackIds.map((id) => byId.get(id)).filter(Boolean) }));

export class QueueSourceData {
    constructor({ app, atlasData = null } = {}) {
        this.app = app;
        this.atlasData = atlasData;
    }

    /** The Collection table's tracks with no filter, in its order. */
    async whole() {
        const app = this.app;
        const all = await app._allTracks();
        const tracks = shownTracks(all);
        return app._sortLikeTable ? app._sortLikeTable(tracks) : tracks;
    }

    /** What the Collection view lists now while ☆ or the Filter band is on, else null. */
    async filtered(whole) {
        const app = this.app, fav = app._route?.fav;
        if (!fav && !app.filterEngine?.hasActiveFilters()) return null;
        let list = whole;
        if (fav) {
            let marks = [];
            try { marks = await app.integrationManager.database.listMarks(fav); } catch (err) { console.warn('[queue] favorites unavailable', err?.message || err); }
            const isFav = favoriteTrackFilter(marks);
            list = list.filter((t) => isFav(t));
        }
        await app._prepareRulesPass?.();
        return app.filterEngine ? app.filterEngine.applyFilters(list) : list;
    }

    /** Around `track`: its tracks and the subgraph's centre (`focus`, its artist); null when the map is not there (still building, or failed). */
    async around(track, whole) {
        if (!track?.artist) return null;
        const data = (this.atlasData ||= this.app.atlasData?.() || new AtlasData());
        let atlas = data.atlas;
        if (!atlas) atlas = (await data.load({ isAlive: () => this.app.queuePanel?.open !== false }))?.atlas || null;
        if (!atlas) return null;
        const id = leadArtistId(track.artist, (n) => atlas.byId.has(n));
        if (!id) return null;
        const scope = this.app.aroundScope?.() || (this.scope ||= new AroundScope({ data }));
        const out = await scope.resolve(id, { eligible: whole });
        if (out?.state !== 'resolved') return null;
        const tracks = out.result.tracks.filter(sourcePlayable), payload = out.payload;
        return { tracks: spreadArtists(tracks, { self: payload.focus.name, keep: [String(track.id)] }), focus: id };
    }

    /** The source menu's rows for the playing `track`; `around` waits for the map. */
    async rows({ track, context, around = false }) {
        const whole = await this.whole();
        const [filtered, near] = await Promise.all([this.filtered(whole), around ? this.around(track, whole).catch(() => null) : null]);
        const byId = new Map(whole.map((t) => [String(t.id), t]));
        return withTracks(sourceMenuRows({ track, context, whole, filtered, around: near?.tracks || null, aroundFocus: near?.focus || null, playable: sourcePlayable }), byId);
    }

    /** Clear all's choices: Collection · filtered (with a filter on), then Collection. */
    async bases() {
        const whole = await this.whole();
        const byId = new Map(whole.map((t) => [String(t.id), t]));
        return withTracks(baseRows({ whole, filtered: await this.filtered(whole), playable: sourcePlayable }), byId);
    }
}
