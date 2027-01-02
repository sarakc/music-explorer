// Music the inbox files while this window is open (docs/guide/import-and-rekordbox.md). The files go
// into the inbox from Finder, so the window asks when it comes back to the front; no polling. While a
// file is being converted it listens to that run and asks again when it ends. The tracks are read
// again, so search, Collection and Suggested have them; what is on screen stays as it is, and a note
// offers to show the new music in Info.
//
// The note also says what of it was wanted (docs/DECISIONS.md, U8): on the Shortlist, all or in part, or marked as a
// potential fit, which it offers to add. A name that only may match is said as that, and offers nothing.
import { showNote } from './undo-toast.js';
import { arrivalIndex, standing, fitOffers } from './arrived.js';
import { askFitAdd, offerLabel } from './fit-add.js';
import { listGigs } from './gigs.js';

const plural = (n) => `${n} ${n === 1 ? 'track' : 'tracks'}`;

/** The note for what was filed: its words, and the one thing Show opens ({ track } | { album } | null). */
export function arrivalNote(tracks) {
    if (tracks.length === 1) return { text: `${tracks[0].title || 'A track'} is in your library`, show: { track: tracks[0].id } };
    const [first] = tracks, album = first.album && tracks.every((t) => t.album === first.album) ? first : null;
    return { text: album ? `${album.album} is in your library · ${plural(tracks.length)}` : `${plural(tracks.length)} added to your library`, show: album ? { album: album.album } : null };
}

/** The Shortlist's part of the note. `met`: [{ item, at }], each item the filed tracks touch and where it stands now. */
export function wantedText(met) {
    const sure = met.filter((m) => m.at.state !== 'uncertain'), maybe = met.length - sure.length;
    if (met.length === 1) {
        const [{ item, at }] = met;
        if (maybe) return `may be ${item.title} on your Shortlist`;
        return at.state === 'owned' ? 'on your Shortlist' : at.total == null ? 'on your Shortlist, perhaps in part' : `on your Shortlist, ${at.owned} of ${at.total} owned`;
    }
    return [sure.length ? `${sure.length} on your Shortlist` : '', maybe ? `${maybe} may be on your Shortlist` : ''].filter(Boolean).join(', ');
}

/** What the filed tracks answer in the library (`all`): { met, offers, uncertain }. Reads only. */
export async function wanted(app, fresh, all, get) {
    const db = app.integrationManager?.database, ids = new Set(fresh.map((t) => String(t.id)));
    const canon = (id) => app.gigPanel?._canonical?.(id) ?? String(id);
    const [items, { fits = [] }] = await Promise.all([db?.listShortlist?.() ?? [], get('/api/gig-fits')]);
    const now = (all || []).filter((t) => ids.has(String(t.id))), recent = arrivalIndex(now.length === fresh.length ? now : fresh), whole = arrivalIndex(all || fresh);
    const met = [];
    for (const item of items) {
        const stored = item.type !== 'track' && !item.tracklist && item.discogsReleaseId ? await db.getReleaseCredits?.(item.discogsReleaseId) : null;
        if (standing(item, recent, stored?.tracklist).state) met.push({ item, at: standing(item, whole, stored?.tracklist) });
    }
    const { offers, uncertain } = fits.length ? fitOffers(fits, await listGigs(db), recent, { canon }) : { offers: [], uncertain: [] };
    return { met, offers: offers.filter((o) => o.tracks.length), uncertain };
}

export function watchArrivals({
    app, win = globalThis.window, doc = globalThis.document, note = showNote,
    get = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); },
    EventSourceImpl = globalThis.EventSource,
} = {}) {
    let since = 0, asking = null, run = null;
    const told = new Set();

    /** The track in Info, and the current gig's playlists under it act on it, not on a row selected before. */
    const showTrack = async (id) => {
        await app._showTrackInfo?.(id);
        if (String(app._infoFocusedId) === String(id)) app.gigPanel?.setSelection?.([id], id);
    };
    const show = (what) => (what.track ? showTrack(what.track) : app.panel?.openEntity?.({ type: 'album', name: what.album }, { focus: false }));
    async function take({ tracks = [], failed = 0 }) {
        const fresh = tracks.filter((t) => !told.has(t.id));
        for (const t of fresh) told.add(t.id);
        // One note for the lot: a later one stands where the first is, over its button.
        const left = failed ? `${failed} ${failed === 1 ? 'file' : 'files'} still in the inbox: not filed` : '';
        const inbox = { label: 'Inbox', run: () => app.navigate?.({ view: 'settings', section: 'inbox' }) };
        if (fresh.length) {
            app._invalidateTracks?.();
            const all = await app._allTracks?.();
            if (app.gigPanel?._loaded) await app.gigPanel.load(); // the current gig's playlists name it
            const { text: named, show: what } = arrivalNote(fresh);
            // The music is in whatever the notes answer: a failed read leaves them out.
            const { met, offers, uncertain } = await wanted(app, fresh, all, get).catch(() => ({ met: [], offers: [], uncertain: [] }));
            const text = [named, met.length ? wantedText(met) : '', !offers.length && uncertain.length && !met.length ? `may be ${uncertain[0].release.title}, a potential fit` : ''].filter(Boolean).join(' · ');
            const add = async () => { if (await askFitAdd(app, offers) && app.gigPanel?._loaded) await app.gigPanel.load(); };
            const action = offers.length ? { label: offerLabel(offers), run: add } : what ? { label: 'Show', run: () => show(what) } : left ? inbox : null;
            note(left ? `${text} · ${left}` : text, { type: left ? 'error' : 'success', ...(action ? { action } : {}), ...(offers.length ? { ms: 15000 } : {}) });
        } else if (left) note(left, { type: 'error', action: inbox });
    }
    /** Listen until the run going on ends, then ask what it filed. */
    function follow() {
        if (run || typeof EventSourceImpl !== 'function') return;
        run = new EventSourceImpl('/api/ingest/events');
        const end = () => { run?.close(); run = null; };
        run.onmessage = (e) => {
            let type; try { ({ type } = JSON.parse(e.data)); } catch { return; }
            if (type === 'run:done' || type === 'run:error' || type === 'run:refused') { end(); ask(); }
        };
        run.onerror = end; // the next return to the window asks again
    }
    function ask() {
        asking ||= (async () => {
            try {
                const got = await get(`/api/ingest/filed${since ? `?since=${since}` : ''}`);
                since = got.now;
                // Listening starts before the answer is used: a run ending meanwhile is still heard.
                if (got.busy) follow();
                await take(got);
            } catch (_) { /* offline or restarting: `since` stays, so nothing is missed */ } finally { asking = null; }
        })();
        return asking;
    }
    const back = () => { if (doc?.visibilityState !== 'hidden') ask(); };
    win?.addEventListener?.('focus', back);
    doc?.addEventListener?.('visibilitychange', back);
    ask();
    return { ask, stop() { win?.removeEventListener?.('focus', back); doc?.removeEventListener?.('visibilitychange', back); run?.close(); run = null; } };
}
