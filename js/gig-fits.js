// Potential fits for the current gig, in Discover (docs/DECISIONS.md, U2): the strip's playlists (working-strip.js)
// mark the outside release Info shows as a potential fit, and unmark it. A fit is a note on the server
// (/api/gig-fits), never a track of the playlist: BPM, playback and Rekordbox don't see it. A playlist unfolds to its
// artists to follow, what is marked for it, and Near, which brings its music forward on the map where it stands.
import { ICONS, iconAct } from './symbols.js';
import { escapeHtml as esc } from './html.js';
import { makeShortlistId } from './shortlist-match.js';
import { artistNodeIds, trackNodeIds } from './graph/atlas-lit.js';
import { notSaved, undoToast } from './undo-toast.js';
import { arrivalIndex, fitOffers } from './arrived.js';
import { askFitAdd } from './fit-add.js';

const FROM_MAX = 8;
const CHEV = '<svg class="kind-chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/**
 * The strip's inside in Discover. `lanes`: the current gig's playlists but BPM ({ id, name, on, count });
 * `release`: the outside release in Info, or null; `open`: the unfolded one ({ id, name, near, from, fits }), or null.
 * A fit's `here`: { add } tracks of it to add, 0 when the playlist has them; 'uncertain'; or null.
 */
export function fitsHtml({ gig, lanes = [], release = null, folded = false, open = null, tools = '' }) {
    const lane = (l) => {
        const label = !release ? `${l.name}: open a release to mark it` : l.on ? `${release.title} is a potential fit for ${l.name}: unmark` : `Mark ${release.title} as a potential fit for ${l.name}`;
        const more = `${l.name}: ${l.count} potential ${l.count === 1 ? 'fit' : 'fits'}`, shown = open?.id === l.id;
        return `<span class="ws-fit"><button type="button" class="ws-lane is-fit${l.saving ? ' is-saving' : ''}"${l.saving ? ' aria-busy="true"' : ''} data-hint="off" data-fit-lane="${esc(l.id)}" data-key="lane ${esc(l.id)}" aria-pressed="${Boolean(l.on)}" aria-label="${esc(label)}"${release ? '' : ' aria-disabled="true"'}><span class="ws-name">${esc(l.name)}</span></button>`
            + `<button type="button" class="ws-more" data-fit-open="${esc(l.id)}" data-key="open ${esc(l.id)}" aria-expanded="${shown}" aria-label="${esc(more)}" title="${esc(more)}">${l.count || ''}${CHEV}</button></span>`;
    };
    const none = lanes.length ? '' : '<span class="ws-none">No playlists yet</span>';
    return `<div class="ws-head"><button type="button" class="ws-fold" data-ws-fold aria-expanded="${!folded}" title="Current gig" data-hint="off"><span class="ws-gig">${esc(gig.name || 'Untitled')}</span>${CHEV}</button>${tools}</div>`
        + (folded ? '' : `<div class="ws-lanes" role="group" aria-label="Potential fits for ${esc(gig.name || 'the current gig')}">${none}${lanes.map(lane).join('')}</div>${open ? openHtml(open) : ''}`);
}

/** A fit whose music has arrived says so, with + to add it. */
function here(f, name) {
    if (!f.here) return '';
    const said = f.here === 'uncertain' ? 'May be yours' : f.here.add ? 'In library' : `In ${name}`;
    return `<span class="ws-s">${esc(said)}</span>${f.here.add ? iconAct('button', `type="button" data-fit-add="${esc(f.id)}" data-key="add ${esc(f.id)}"`, esc(`Add ${f.release.title} to ${name}…`), ICONS.plus) : ''}`;
}

function openHtml({ name, near, from, fits }) {
    const follow = from.map((a) => `<button type="button" class="ws-from" data-fit-from="${esc(a.id)}" data-key="from ${esc(a.id)}">${esc(a.name)}</button>`).join('');
    const rows = fits.map((f) => `<li class="ws-row"><button type="button" class="ws-show" data-fit-show="${esc(f.id)}" data-key="show ${esc(f.id)}"><span class="ws-t">${esc(f.release.title)}</span><span class="ws-a">${esc([f.release.artist, f.via && f.via.name !== f.release.artist ? `via ${f.via.name}` : ''].filter(Boolean).join(' · '))}</span></button>${here(f, name)}${iconAct('button', `type="button" data-fit-off="${esc(f.id)}"`, esc(`Unmark ${f.release.title}`), ICONS.dismiss)}</li>`).join('');
    return `<div class="ws-open" role="group" aria-label="${esc(name)}"><div class="ws-follow"><button type="button" class="ws-near" data-fit-near data-key="near" aria-pressed="${near}">${ICONS.focus}Near ${esc(name)}</button>${follow}</div>${rows ? `<ul class="ws-list">${rows}</ul>` : ''}</div>`;
}

/** A playlist's artists on the map, those with most of its tracks first. `nameOf(id)`: the map's name for one, or null. */
export function playlistArtists(tracks, nameOf = () => null, max = FROM_MAX) {
    const n = new Map();
    for (const t of tracks) {
        const ids = artistNodeIds(t?.artist);
        for (const id of ids) {
            const name = nameOf(id) || (ids.length === 1 ? t.artist : null);
            if (name) n.set(id, { id, name, n: (n.get(id)?.n || 0) + 1 });
        }
    }
    return [...n.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, max);
}

/** A playlist's own nodes: its tracks, their albums, artists and labels. Tags are left out: one tag is half a map. */
export const playlistNodeIds = (tracks) => new Set(tracks.flatMap((t) => trackNodeIds(t)).filter((id) => !id.startsWith('tag:')));

const request = async (path, { method = 'GET', body } = {}) => {
    const res = await fetch(`/api/gig-fits${path}`, { method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
    return out;
};

// The two ways of a step. Each is for one mark, known by when it was made, so neither touches one made since.
const overtaken = () => new Error('it changed since');
const takeOff = async ({ id, addedAt }) => { if (!(await request(`/${encodeURIComponent(id)}?addedAt=${addedAt}`, { method: 'DELETE' })).removed) throw overtaken(); };
const putBack = async ({ gigId, playlistId, release, via, addedAt }) => { if (!(await request('', { method: 'PUT', body: { gigId, playlistId, release, via, addedAt } })).added) throw overtaken(); };

/** One mark: a playlist and the release it is for. */
const saveKey = (laneId, release) => `${laneId}|${makeShortlistId(release)}`;

export default class GigFits {
    /** `panel`: the gig panel, which knows the current gig; `info`: the detail panel; `onChange`: draw again. */
    constructor({ app, panel, info = app.panel, onChange = () => {} }) {
        Object.assign(this, { app, panel, onChange });
        this.fits = []; this.gigId = null; this.release = null; this.via = null; this.open = null; this.near = null; this.saving = new Set();
        this.off = info?.onShown?.((kind, payload) => this._shown(kind === 'release' ? payload : null));
    }

    destroy() { this.off?.(); }

    _shown(payload) {
        const r = payload?.release || null;
        // A release you have is a track to add, not a fit to look out for.
        this.release = r?.title && !(r.owned || r.ownership === 'owned') ? { ...r, label: r.label || r.labelName || '' } : null;
        this.via = payload?.context?.id ? { id: payload.context.id, name: payload.context.name } : null;
        this.onChange();
    }

    get gig() { return this.panel.gig || null; }
    _lane(id) { return this.gig?.playlists?.find((p) => String(p.id) === String(id) && !p.isBpmRoll) || null; }
    _tracks(id) { return (this._lane(id)?.trackIds || []).map((t) => this.panel.byId.get(String(t))).filter(Boolean); }
    of(laneId) { return this.fits.filter((f) => f.playlistId === String(laneId)); }
    /** This release's fit for a playlist, or null. */
    has(laneId, release = this.release) { const item = release && makeShortlistId(release); return this.of(laneId).find((f) => f.itemId === item) || null; }

    /** The fits of the current gig, read when it changes. */
    async load({ force = false } = {}) {
        const id = this.gig ? String(this.gig.id) : null;
        if (id === this.gigId && !force) return;
        if (id !== this.gigId) { this.gigId = id; this.fits = []; this.open = null; this.setNear(null); }
        const read = this._read = {};
        if (!id) return this._changed();
        try { const { fits } = await request(`?gig=${encodeURIComponent(id)}`); if (this._read === read) this.fits = fits || []; }
        catch (_) { if (this._read === read) this.gigId = null; /* asked again the next time the strip is drawn */ return; }
        this._changed();
    }

    _changed() { this.onChange(); this.app._atlasView?.layer?.view?._dirty?.(); }

    html({ folded, tools = '' }) {
        const lanes = (this.gig.playlists || []).filter((p) => !p.isBpmRoll).map((p) => ({ id: String(p.id), name: p.name, on: Boolean(this.has(p.id)), saving: Boolean(this.release && this.saving.has(saveKey(p.id, this.release))), count: this.of(p.id).length }));
        const lane = lanes.find((l) => l.id === this.open), byId = this.app._atlasView?.atlas?.byId;
        return fitsHtml({ gig: this.gig, lanes, release: this.release, folded, tools,
            open: lane && { ...lane, near: this.near === lane.id, from: playlistArtists(this._tracks(lane.id), (id) => byId?.get(id)?.name), fits: this._withArrivals(this.of(lane.id)) } });
    }

    /** What of these fits is in the library now, against the tracks the gig panel holds. */
    _arrived(fits) {
        const { byId } = this.panel;
        if (this._indexed !== byId) { this._indexed = byId; this._index = arrivalIndex([...byId.values()]); }
        return fitOffers(fits, [this.gig], this._index, { canon: (id) => this.panel._canonical?.(id) ?? String(id) });
    }
    _withArrivals(fits) {
        if (!fits.length) return fits;
        const { offers, uncertain } = this._arrived(fits), by = new Map(offers.map((o) => [o.fit.id, { add: o.tracks.length }]));
        return fits.map((f) => ({ ...f, here: by.get(f.id) || (uncertain.includes(f) ? 'uncertain' : null) }));
    }

    /** Add what has arrived of a marked release to its playlist, once confirmed. */
    async add(id) {
        const { offers } = this._arrived(this.fits.filter((f) => f.id === id));
        if (await askFitAdd(this.app, offers)) await this.panel.load?.();
    }

    /** A press in the strip. True when it was one of these. */
    press(target) {
        const d = target.closest?.('[data-fit-lane],[data-fit-open],[data-fit-near],[data-fit-from],[data-fit-show],[data-fit-add],[data-fit-off]')?.dataset;
        if (!d) return false;
        if (d.fitLane && !this.release) return true;
        if (d.fitLane) this.toggle(d.fitLane);
        else if (d.fitOpen) { this.open = this.open === d.fitOpen ? null : d.fitOpen; this.onChange(); }
        else if ('fitNear' in d) this.setNear(this.near === this.open ? null : this.open);
        else if (d.fitFrom) this.app.navigate({ view: 'discover', focus: d.fitFrom });
        else if (d.fitShow) this.show(d.fitShow);
        else if (d.fitAdd) this.add(d.fitAdd);
        else if (d.fitOff) this.unmark(this.fits.find((f) => f.id === d.fitOff));
        return true;
    }

    toggle(laneId) { const had = this.has(laneId); return had ? this.unmark(had) : this.mark(laneId); }

    async mark(laneId, { release = this.release, via = this.via } = {}) {
        const lane = this._lane(laneId);
        if (!release || !lane) return null;
        const body = { gigId: String(this.gig.id), playlistId: String(laneId), release, via };
        return this._save(async () => { const { fit, added } = await request('', { method: 'PUT', body }); return added ? fit : null; }, {
            key: saveKey(laneId, release), said: `Potential fit for ${lane.name}`, already: `Already a potential fit for ${lane.name}`, undo: takeOff, redo: putBack });
    }

    async unmark(fit) {
        if (!fit) return null;
        const name = this._lane(fit.playlistId)?.name || 'the playlist';
        return this._save(async () => (await request(`/${encodeURIComponent(fit.id)}`, { method: 'DELETE' })).removed, {
            key: saveKey(fit.playlistId, fit.release), said: `Unmarked for ${name}`, already: `Already unmarked for ${name}`, undo: putBack, redo: takeOff });
    }

    /**
     * One write after another; its mark is pending at once, and the strip shows what the server holds afterwards. `run` gives the fit it wrote or took off,
     * or null when another tab had been there first: that says `already` and is no step, as its Undo would undo theirs.
     */
    _save(run, how) {
        const { key, said, already, undo, redo } = how;
        if (this.saving.has(key)) return Promise.resolve(null);
        this.saving.add(key); this.onChange();
        const again = () => this.load({ force: true });
        // A refused step reads again too: something changed since.
        const step = (way, fit) => async () => { try { await way(fit); } catch (err) { again(); throw err; } };
        const write = async () => {
            try {
                const fit = await run();
                if (fit) undoToast(said, step(undo, fit), { redo: step(redo, fit), onUndone: again });
                else undoToast(already, null, { type: 'info' });
                return fit;
            } catch (err) { notSaved((...note) => this.app.showNotification?.(...note), err, () => this._save(run, how)); return null; }
            finally { this.saving.delete(key); await again(); this.onChange(); }
        };
        return (this._turn = (this._turn || Promise.resolve()).then(write, write));
    }

    /** A marked release in Info, the map going to where it was found. */
    show(id) {
        const f = this.fits.find((x) => x.id === id), app = this.app;
        if (!f) return;
        const release = { ...f.release, key: f.release.key || `fit:${f.itemId}` }, view = app._atlasView;
        app.panel.show('release', { release, context: f.via || null }, { focus: false });
        app.rightSlot?.open?.('details', { raise: true });
        if (!f.via) return;
        const here = app._route?.view === 'discover' && !app._route.tab && view?.focus?.id === f.via.id;
        if (here) { const mark = view.layer.find(release.key); if (mark) view.layer.open(mark); return; }
        app._discoverPick = release.key;
        app.navigate({ view: 'discover', focus: f.via.id });
    }

    /** Near a playlist: its music forward on Discover's map, nothing moved; null turns it off. */
    setNear(laneId) {
        this.near = laneId ? String(laneId) : null;
        this.app._atlasView?.layer?.setNear?.(this.nearIds());
        this.onChange();
    }

    /** The nodes Near brings forward, or null while it is off (read as a map opens). */
    nearIds() { return this.near ? playlistNodeIds(this._tracks(this.near)) : null; }
    /** Is this outside release marked for any playlist of the current gig? */
    marked(node) { return node?.type === 'release' && this.fits.length > 0 && this.fits.some((f) => f.itemId === makeShortlistId({ ...node, title: node.title || node.name })); }
}
