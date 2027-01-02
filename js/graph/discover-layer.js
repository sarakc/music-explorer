// Discover › Graph on top of the atlas: music you don't own as outlines of its kind's shape, on
// rings around what they sit near and kept clear of every shown owned node; each is drawn with its name
// (outline-room.js) or waits for zoom, round a pick its best few; the sources line, the walk outward and Dig. Outlines take the colour of
// the owned node nearest them.
// AtlasView owns the canvas, camera and events and calls in here when its mode is
// 'discover'. Placement rules are pure in outside.js; every number is in atlas-config.js.
import { SITE_ICONS } from '../site-links.js';
import { ATLAS } from './atlas-config.js';
import { labelText, toScreen, toWorld, rgba } from './atlas-geometry.js';
import { roomPx, screenRadius } from './atlas-look.js';
import { nameBox, settleNamed, spotOrder, withRoom } from './outline-room.js';
import {
    placeOutside, placeAmong, pickOrder, takeTurns, brightIds, sourcesLine, releaseFromNode, sourcesLoading, furtherOut, revealed, revealZoom,
} from './outside.js';
import { isRecent, placeRecent, recentNodes, releaseKeys } from './recent-releases.js';
import { makeShortlistId } from '../shortlist-match.js';
import { escapeHtml } from '../html.js';
import { linkOf, linkParams, nearOf } from '../link-words.js';
import { isPhone } from '../phone.js';

export const OUTSIDE_TYPE_WORD = { artist: 'Artist', label: 'Label', release: 'Release' };

/** The cap on outside results: overall around a focus, per favorite on the home graph. */
export function limitedOutside(nodes, cap = Infinity, { perAnchor = false } = {}) {
    if (!Number.isFinite(cap)) return [...(nodes || [])];
    if (!perAnchor) return (nodes || []).slice(0, Math.max(0, cap));
    const counts = new Map();
    return (nodes || []).filter((node) => {
        const key = node.anchor || '', n = counts.get(key) || 0;
        if (n >= cap) return false;
        counts.set(key, n + 1);
        return true;
    });
}

export default class DiscoverLayer {
    constructor(view) {
        this.view = view;
        // The walk outward: the outline clicked last ({ id, name, x, y }), and the step
        // each outside focus was reached from (id → id), which its frame takes in.
        this.clicked = null; this.cameFrom = new Map();
        this.why = new Map(); // outside focus id → { context, reasons }: what "Why near" said when it was picked
        this.reset();
    }

    reset() {
        this.nodes = []; this.byId = new Map(); this.anchors = []; this.discogs = null; this.sources = null; this.selected = null; this.picked = null; this.focusNode = null;
        this.more = []; this.recents = []; this.found = []; this.groups = null; this.names = []; this.bright = { lit: new Set(), near: new Set() }; this.screen = []; this.context = null; this.hosts = new Set(); this._in = new Map();
    }

    /** A Discover focus payload. `found` is its list (discover-panel.js); the best few of each group are drawn, the rest come with zoom (`_choose`). */
    setFocus(payload, focus) {
        const shown = this._shown(payload.outside);
        this.anchors = [];
        this.context = { id: focus.id, type: focus.type, name: focus.name, ...(focus.outside ? { outside: true } : {}) };
        this.found = this._capped(shown, ATLAS.pickOutlines).map((n) => ({ ...n }));
        this.groups = pickOrder(this.found, this.context);
        // One of its own hangs from it.
        for (const n of this.groups.own) if (!n.near?.length) n.near = [focus.id];
        const kept = new Set(this.found.map((n) => n.id)), beyond = pickOrder(shown.filter((n) => !kept.has(n.id)), this.context);
        this.beyond = takeTurns(beyond, 0).rest;
        const at = focus.pos ? { x: focus.pos.x, y: focus.pos.y } : null;
        // An artist or label you don't own: drawn as an outline, its neighbourhood ringed round it.
        this.focusNode = focus.outside ? { id: focus.id, type: focus.type, name: focus.name, discogsId: focus.discogsId, link: linkOf(this.view.route), reasons: this.why.get(focus.id)?.reasons || [], score: 1 } : null;
        if (focus.outside) this._recallWhy(focus.id);
        this._around = focus.outside ? { centre: at } : { fallback: at };
        this._choose();
        this.discogs = payload.discogs || null;
        this.sources = payload.sources || null;
        this.bright = brightIds({ focusId: focus.id, hostId: focus.host, outside: this.nodes, lit: focus.outside ? (payload.neighbours || []).map((n) => n.id) : [] });
    }

    /** No focus: outside nodes around each recent favorite. */
    setAnchors(payload, step = ATLAS.hoodSteps[0]) {
        const atlas = this.view.atlas;
        this.anchors = (payload.anchors || []).map((a) => ({ ...a, node: atlas.byId.get(a.id) })).filter((a) => a.node);
        this.context = null;
        this.focusNode = null; this.groups = null;
        const shown = this._shown(payload.outside), first = this._capped(shown, step.outside, { perAnchor: true });
        this.found = first;
        this._place(first, { centres: new Map(this.anchors.map((a) => [a.id, { x: a.node.x, y: a.node.y }])) }, furtherOut(shown, new Set(first.map((n) => n.id)), { perAnchor: true }));
        this.discogs = payload.discogs || null;
        this.sources = payload.sources || null;
        this.bright = brightIds({ anchors: this.anchors, outside: this.nodes });
    }

    /** Which of the pick's outlines are drawn first and in what order zoom brings the rest: of the kinds Show draws. */
    _choose() {
        const app = this.view.app, shows = (n) => this.view.shows?.(n.type) ?? true, always = app?._discoverPick || null;
        const { own, releases, entities } = this.groups;
        const { first, rest } = takeTurns({ own: own.filter(shows), releases: releases.filter(shows), entities: entities.filter(shows) }, ATLAS.pickOutlines, { lead: app?._discoverKind?.(), always });
        this._chosenFor = this._kindsShown();
        this._place(first, this._around, furtherOut([...rest, ...this.beyond.filter(shows)], new Set()));
    }

    _kindsShown() { return ['release', 'artist', 'label'].filter((t) => this.view.shows?.(t) ?? true).join(); }

    /** The pick's outlines that are not its own releases, as the map has them, for Connections (outside-near.js). */
    placed() {
        const own = new Set((this.groups?.own || []).map((n) => n.id)), found = new Set(this.found.map((n) => n.id));
        return [...this.nodes, ...this.more].filter((n) => found.has(n.id) && !own.has(n.id));
    }

    /** The found nodes that pass the filter, as the table lists them (app/discover.js). */
    _shown(list) { return this.view.app?.discoverShown?.(list) ?? list; }

    /** What this map has room for: the kind counted here, best first, up to `outsideCounted` (`cap` for each favorite with nothing selected); of the rest `cap`; and the row it was opened for. */
    _capped(list, cap, opts) {
        const app = this.view.app, kind = app?._discoverKind?.(), pick = app?._discoverPick;
        const news = list.filter((n) => n.type === 'release' && n.date); // a new release is never one too many
        if (!kind) { const kept = new Set([...limitedOutside(list, cap, opts), ...news]); return list.filter((n) => kept.has(n)); }
        const own = list.filter((n) => n.type === kind), counted = (opts?.perAnchor ? limitedOutside(own, cap, opts) : own).slice(0, ATLAS.outsideCounted), rest = limitedOutside(list.filter((n) => n.type !== kind), cap, opts);
        const keep = new Set([...counted, ...rest, ...news].map((n) => n.id));
        if (pick) keep.add(pick);
        return list.filter((n) => keep.has(n.id));
    }

    /** The results counted here with no outline on this map: Info names them. */
    unplaced() {
        const app = this.view.app, result = app?.discoverResult?.();
        if (!result) return [];
        return result.rows.filter((r) => !this.find(r.id));
    }

    /** `more`: what zoom reveals. It takes the room left round the marks on the map and moves none of them. */
    _place(list, opts, more = []) {
        this.nodes = placeOutside(list, this.view.atlas, opts);
        this.more = placeOutside(more, this.view.atlas, opts);
        this.byId = new Map(this.nodes.map((n) => [n.id, n]));
        if (this.view._makeRoom) this.view._makeRoom();
        else { this.settleAmong(); this.placeRecents(); }
        this.recolour();
        if (this.selected && !this.find(this.selected)) this.selected = this.picked = null;
    }

    /**
     * Where each outline sits (`px`, `py`): its ring spot, pushed clear of each other, of what
     * the favorites' own spots (`obstacles`) and of every shown owned mark. None of those moves: the map is Collection's
     * own, and an outline takes the free spot nearest its own. Round a pick it settles with room for its name too, once
     * the map stands (`_settleRound`).
     */
    settleAmong(obstacles = []) {
        if (this.groups && this._chosenFor !== this._kindsShown()) this._choose(); // Show changed
        const v = this.view, s = v.settle, atlas = v.atlas;
        for (const n of this.nodes) { n.px = n.x; n.py = n.y; }
        if (!this.nodes.length || !s || !atlas || !v._mapR || this.context) return;
        const walls = [...obstacles, ...this._shownWalls((i) => [s.bx[i], s.by[i]])];
        const r = roomPx(1) / v._refK();
        placeAmong(this.nodes, walls, r).forEach((p, k) => { this.nodes[k].px = p.x; this.nodes[k].py = p.y; });
    }

    /**
     * Round a pick: each outline takes the free spot nearest its own with room for its mark and its name at the scale it
     * is first seen at (settleNamed): the pick's few where Focus frames them, the rest where zoom brings them.
     */
    _settleRound() {
        const v = this.view, s = v.settle, atlas = v.atlas, f = v.focus;
        if (!this.context || !f || !s || !atlas || !v._mapR || !v._frameCamera) return;
        const few = [...this.recents.filter((n) => n.source === f.id), ...this.nodes];
        for (const n of few) { n.px = n.x; n.py = n.y; n.reach = null; }
        const { k } = v._frameCamera('focus'), nameH = ATLAS.nameSizes[1], ring = v.ring?.set || new Set(), own = atlas.byId.get(f.id)?.i;
        const at = (i) => ({ x: s.lx[i], y: s.ly[i] }), centre = own == null || !v.shows(f.type) ? v._centreAt?.() || f.pos : at(own);
        const hosts = new Set(few.map((n) => this.hostOf(n)?.i));
        const wallsAt = (zoom) => {
            const drawn = v._standsAt?.(zoom) || (() => true);
            const out = [{ ...centre, r: (own == null ? 6 : v._radiusOf(own, zoom) * ATLAS.liftScale) + ATLAS.selectRing + 1, hard: true, name: { w: v._nameWidth(f.name || '', 0), h: ATLAS.nameSizes[0] } }];
            for (const n of atlas.nodes) {
                if (n.i === own || !v.shows(n.type) || !s.live[n.i] || !s.want[n.i]) continue;
                const lifted = ring.has(n.i) || hosts.has(n.i);
                if (!lifted && !drawn(n.i)) continue;
                out.push({ ...at(n.i), r: v._radiusOf(n.i, zoom) * (lifted ? ATLAS.liftScale : ATLAS.quietScale), ...(lifted ? { hard: true, name: { w: v._nameWidth(n.name, 1), h: nameH } } : {}) });
            }
            return out;
        };
        const lineTo = (n) => { const o = this.hostOf(n); return !o ? null : o.i === own ? centre : at(o.i); };
        const item = (n, k) => ({ x: n.x, y: n.y, k, r: this._markR(k / v.mapK), w: v._nameWidth(n.name || '', 1), h: nameH, to: lineTo(n) });
        const put = (list, spots) => spots.forEach((p, i) => {
            const { r, w, h } = item(list[i], k), b = nameBox(p.spot, { x: 0, y: 0, r, w, h });
            Object.assign(list[i], { px: p.x, py: p.y, spot: p.spot, reach: { x0: Math.max(r, -b.x0), x1: Math.max(r, b.x1), y0: Math.max(r, -b.y0), y1: Math.max(r, b.y1) } });
        });
        // Inside the frame their own spots ask for, so making room never pushes the map farther out; a little farther out than that, for Info opening.
        const cam = v._frameCamera('focus'), free = v._freeRect(), near = cam.k * ATLAS.outlineSlack, m = 8;
        const page = { x0: cam.cx + (free.x0 + m - v.W / 2) / cam.k, x1: cam.cx + (free.x1 - m - v.W / 2) / cam.k, y0: cam.cy + (free.y0 + m - v.H / 2) / cam.k, y1: cam.cy + (free.y1 - m - v.H / 2) / cam.k };
        put(few, settleNamed(few.map((n) => item(n, near)), wallsAt(near / v.mapK), page));
        const more = this.more.filter((n) => !n.twin);
        const framed = v._frameCamera('focus').k; // closer, now that each has its reach
        for (const n of more) n.from = revealZoom(n.k, { focus: true, from: (framed / v.mapK) * 1.05 });
        put(more, settleNamed([...few.map((n) => ({ ...item(n, k), x: n.px, y: n.py })), ...more.map((n) => item(n, n.from * v.mapK))], wallsAt(k / v.mapK)).slice(few.length));
    }

    /** What an outline hangs from, where its line goes: the first mark it sits near that the map draws. Its atlas node, or null. */
    hostOf(n) {
        const v = this.view, s = v.settle;
        for (const id of n.near || []) { const o = v.atlas.byId.get(id); if (o && v.shows(o.type) && (!s || (s.live[o.i] && s.want[o.i]))) return o; }
        return null;
    }

    /** Round a pick: the marks its outlines hang from, and the step an outside pick was reached from. They stand at full strength, named. By atlas index. */
    _readHosts() {
        const f = this.view.focus, was = this.hosts, out = new Set(), via = f?.outside && this.view.atlas.byId.get(this.cameFrom.get(f.id));
        if (this.context) for (const it of this.screen) { const o = !it.focus && (it.fade ?? 1) >= 0.5 ? this.hostOf(it.node) : null; if (o) out.add(o.i); }
        if (this.context && via) out.add(via.i);
        this.hosts = out;
        if (out.size !== was.size || [...out].some((i) => !was.has(i))) this.view._dirty(); // drawn so from the next frame
    }

    /** An outline's radius at a zoom, px. */
    _markR(zoom) {
        const v = this.view;
        return screenRadius(1, { fitK: v.mapK, refK: v._refK(), zoom, clear: v._clearZoom?.() ?? Infinity }) * ATLAS.outsideMark;
    }

    /** Every shown owned mark as a wall, at `spot(i)`. */
    _shownWalls(spot) {
        const v = this.view, s = v.settle, out = [];
        for (const n of v.atlas.nodes) {
            if (!v.shows(n.type) || !s.live[n.i] || !s.want[n.i]) continue;
            const [x, y] = spot(n.i);
            out.push({ x, y, r: v._roomR ? v._roomR(n.i) : v._mapR(n.i) });
        }
        return out;
    }

    /**
     * The pick's outlines, for Focus to keep on screen with their names: { id, x, y, line, reach }, `line` for one drawn with
     * a line to it, `reach` how far its mark and name go each way, px; the marks they hang from; and { via } for the step an outside pick was reached from.
     */
    roundPick() {
        const v = this.view, f = v.focus, own = new Set([f?.id, v._holder?.()]), out = [];
        if (!f) return out;
        for (const n of [...this.recents.filter((r) => r.source === f.id), ...this.nodes]) {
            const x = n.px ?? n.x, y = n.py ?? n.y, line = own.has(n.near?.[0]);
            if (!Number.isFinite(x) || !Number.isFinite(y) || !v.shows(n.type)) continue;
            out.push({ id: n.id, x, y, line, ...(n.reach ? { reach: n.reach } : {}) });
        }
        // And the marks they hang from, with their names.
        if (v._nameWidth && v.settle) for (const o of new Set(out.map((p) => this.hostOf(this.find(p.id))))) {
            if (!o || own.has(o.id)) continue;
            const w = v._nameWidth(o.name, 1) / 2;
            out.push({ id: o.id, x: v.settle.lx[o.i], y: v.settle.ly[o.i], line: false, reach: { x0: w, x1: w, y0: 12, y1: 12 + ATLAS.nameSizes[1] + ATLAS.nameGap } });
        }
        const via = f.outside && this.cameFrom.get(f.id);
        return via ? [...out, { via }] : out;
    }

    /** Outlines take the colour of the owned node nearest them; called again when the colours change. */
    recolour() {
        if (!this.view.colourNear) return;
        for (const n of [...this.nodes, ...this.recents, ...this.more]) n.colour = this.view.colourNear({ x: n.x, y: n.y });
    }

    find(id) { return this.byId.get(id) || this.recents.find((n) => n.id === id) || this.more.find((n) => n.id === id) || (this.focusNode?.id === id ? this.focusNode : null); }

    /** Recent releases (Map settings): New Releases' answer, or null while they are off. The map is as it was without them. */
    setRecent(data) {
        this.recentData = data || null;
        this.placeRecents();
        if (this.context) this.view.app?.discoverPanel?.update?.(this.view);
        if (this.selected && !this.find(this.selected)) this.selected = this.picked = null;
        this.view._labels = null; this.view._domPending = true;
        this.view._dirty?.();
    }

    /** What is on the Shortlist (its items): a release, or one of its tracks. Its mark carries the bookmark. */
    setListed(items) {
        this.listed = new Set();
        for (const it of items || []) {
            if (it.discogsReleaseId != null && it.discogsReleaseId !== '') this.listed.add(makeShortlistId(it));
            this.listed.add(makeShortlistId({ artist: it.artist, title: it.type === 'track' ? it.releaseTitle : it.title }));
        }
        this.view._domPending = true;
        this.view._dirty?.();
    }

    /** The pick's list (discover-panel.js), which the map draws the top of: its own new releases, then what was found. */
    list() { return this.context ? [...this.recents.filter((n) => n.source === this.context.id), ...this.found] : this.found; }

    /** A row of the list pointed at (null: none): its mark is ringed while it is on the map. */
    point(id) {
        if ((this.pointed || null) === (id || null)) return;
        this.pointed = id || null;
        this.view._dirty();
    }

    /** Is this release, or a track of it, on the Shortlist? By its Discogs id, or its artist and title. */
    isListed(n) {
        if (!this.listed?.size || n?.type !== 'release') return false;
        const artist = n.artist || '', title = n.title || n.name;
        return Boolean(title) && (this.listed.has(makeShortlistId({ artist, title })) || (n.discogsReleaseId ? this.listed.has(makeShortlistId({ discogsReleaseId: n.discogsReleaseId })) : false));
    }

    /** What a mark says, in words, for its button. */
    stateWords(n) {
        return [n.ownership === 'uncertain' ? 'may be yours' : 'not in your library', this.dotted(n) ? 'new' : '', this.isListed(n) ? 'on your Shortlist' : '', this.view.app?.gigFits?.marked(n) ? 'potential fit' : ''].filter(Boolean).join(', ');
    }

    /** The recent releases the map doesn't draw already, each beside its artist or label, among marks that stay put. Round a pick, its own alone, placed with its others (`_settleRound`). */
    placeRecents() {
        this.recents = [];
        this._placeRecents();
        this._placeMore();
    }

    /** Zoom's further finds, in the room left once everything else stands. */
    _placeMore() {
        const v = this.view, s = v.settle, news = new Set(this.recents.flatMap(releaseKeys));
        // `twin`: on the map already, as a new release.
        for (const n of this.more) { n.px = n.x; n.py = n.y; n.twin = n.type === 'release' && releaseKeys(n).some((k) => news.has(k)); }
        const list = this.more.filter((n) => !n.twin);
        if (this.context) return void this._settleRound();
        if (!list.length || !s || !v.atlas || !v._mapR) return;
        const r = roomPx(1) / v._refK(), walls = this._shownWalls((i) => [s.lx[i], s.ly[i]]);
        for (const n of [...this.nodes, ...this.recents]) walls.push({ x: n.px ?? n.x, y: n.py ?? n.y, r });
        placeAmong(list, walls, r).forEach((p, k) => { list[k].px = p.x; list[k].py = p.y; });
    }

    _placeRecents() {
        const v = this.view, atlas = v.atlas, s = v.settle;
        if (!this.recentData || !atlas || !s || !v._mapR) return;
        if (this.context) {
            const here = new Set(this.nodes.flatMap(releaseKeys)), mine = recentNodes(this.recentData, { drawn: (id) => id === this.context.id, max: Infinity, per: Infinity }).filter((n) => !releaseKeys(n).some((k) => here.has(k)));
            this.recents = placeOutside(mine, atlas, { fallback: v.focus?.pos || null });
            return void this.recolour();
        }
        const shown = (id) => { const n = atlas.byId.get(id); return Boolean(n && v.shows(n.type) && s.live[n.i] && s.want[n.i]); };
        const here = new Set(this.nodes.flatMap(releaseKeys));
        const list = recentNodes(this.recentData, { drawn: shown }).filter((n) => !releaseKeys(n).some((k) => here.has(k)));
        if (!list.length) return;
        const r = roomPx(1) / v._refK(), room = (i) => (v._roomR ? v._roomR(i) : v._mapR(i));
        const at = (id) => { const i = atlas.byId.get(id).i; return { x: s.lx[i], y: s.ly[i], r: room(i) }; };
        const walls = this._shownWalls((i) => [s.lx[i], s.ly[i]]);
        for (const n of this.nodes) walls.push({ x: n.px ?? n.x, y: n.py ?? n.y, r });
        this.recents = placeRecent(list, at, walls, r * ATLAS.recentRoom);
        this.recolour();
    }

    /** Dismissed releases leave the map at once, wherever they were dismissed; nothing else moves. */
    drop(keys) {
        const gone = new Set((keys || []).map((k) => `release:${k}`)), keep = (n) => !(n.type === 'release' && releaseKeys(n).some((k) => gone.has(k)));
        this.nodes = this.nodes.filter(keep); this.byId = new Map(this.nodes.map((n) => [n.id, n]));
        this.found = this.found.filter(keep); if (this.groups) this.groups = pickOrder(this.found, this.context);
        this.recents = this.recents.filter(keep); this.more = this.more.filter(keep);
        for (const g of this.recentData?.groups || []) g.releases = (g.releases || []).filter((r) => !releaseKeys(r).some((k) => gone.has(k)));
        if (this.selected && !this.find(this.selected)) this.selected = this.picked = null;
        this.view._albumsFor = null; this.view._labels = null; this.view._domPending = true;
        this.view._dirty?.();
    }

    /**
     * Near a playlist of the current gig (gig-fits.js): its own nodes (`ids`) and the few each of its artists is
     * most alike, by the links the map already has. They stand forward and the rest is quiet, all where it was.
     */
    setNear(ids) {
        const atlas = this.view.atlas, lit = new Set(), near = new Set();
        if (ids && atlas) for (const id of ids) {
            const n = atlas.byId.get(id);
            if (!n) continue;
            lit.add(id);
            if (n.type !== 'artist') continue;
            for (const [j] of [...(atlas.linksAll?.get(n.i) || [])].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, ATLAS.playlistNear)) near.add(atlas.nodes[j].id);
        }
        this.playlist = lit.size ? { lit, near } : null;
        this.view._labels = null;
        this.view._dirty?.();
    }

    /** How much of an outside mark shows: near a playlist, what hangs off its music stands and the rest is quiet. */
    outsideAlpha(node) {
        const p = this.playlist;
        if (!p && !this.context) return 1;
        if (!p || this.context || (node.near || []).some((id) => p.lit.has(id) || p.near.has(id)) || this.view.app?.gigFits?.marked(node)) return 0.92;
        return ATLAS.discoverDim;
    }

    /** Does this mark carry the recent dot? */
    dotted(node) { return Boolean(this.recentData && node?.type === 'release' && isRecent(node)); }

    /**
     * Around a selection, owned nodes dim: it stays bright, and what outside nodes sit near sits between.
     * With nothing selected the collection stands where it does in Collection, quieter than the outlines (`discoverRest`).
     */
    alphaFor(id) {
        const p = this.playlist;
        if (this.context && this.hosts.has(this.view.atlas?.byId.get(id)?.i)) return 1;
        if (this.bright.lit.has(id) && (this.context || !p)) return 1;
        if (p?.lit.has(id)) return this.context ? ATLAS.discoverNearAlpha : 1;
        if (!this.context) return !p ? (this.view.night ? ATLAS.discoverRestNight : ATLAS.discoverRest) : p.near.has(id) ? ATLAS.discoverNearAlpha : ATLAS.discoverDim;
        return this.bright.near.has(id) ? ATLAS.discoverNearAlpha : ATLAS.discoverDim;
    }

    /** Ids whose Discogs job landing should refetch: what was missing, the focus, the anchors, the releases shown. */
    watchIds() {
        return new Set([...(this.discogs?.missing || []), ...(this.discogs?.refreshing || []), this.context?.id, ...this.anchors.map((a) => a.id), ...this.visibleReleases()].filter(Boolean));
    }

    /** The outside releases on screen whose details the queue fetches at priority 1 (at most 20). */
    visibleReleases(max = 20) {
        return this.nodes.filter((n) => n.type === 'release' && /^release:discogs:\d+$/.test(n.id)).slice(0, max).map((n) => n.id);
    }

    /** The bottom-left line: one part per source working on the focus. */
    line() { return sourcesLine({ discogs: this.discogs, sources: this.sources || {}, outside: this.found }); }

    /** "Why near" for an outside node: the focus, or the anchor it gathered around. */
    contextFor(node) {
        if (this.context) return this.context;
        const a = this.anchors.find((x) => x.id === node.anchor) || this.view.atlas?.byId.get(node.near?.[0]);
        return a ? { id: a.id, type: a.type, name: a.name } : null;
    }

    /** "Why near" for a focus opened by its address or a reload: read again from what it was found around. */
    async _recallWhy(id) {
        const v = this.view, from = nearOf(v.route);
        if (!from || this.why.has(id)) return;
        const why = await v.data.whyNear?.(id, from);
        if (!why) return;
        this.why.set(id, why);
        if (this.focusNode?.id !== id) return;
        this.focusNode.reasons = why.reasons;
        const panel = v.app.panel;
        if (panel?.kind === 'outside' && panel.current?.id === id) this.open(this.focusNode);
    }

    // ---- the walk, sources and Dig ----

    /**
     * An outline artist or label is selected where it was drawn,
     * by the Discogs id that put it there. A release opens its panel.
     */
    walkTo(it) {
        const v = this.view, node = it?.node || it;
        if (!node) return;
        if (node.id === v.focus?.id) { this.picked = null; return v.showInfo(); } // the selection again opens it in Info
        if (!v.discover || (node.type !== 'artist' && node.type !== 'label') || !node.discogsId) return this.pick(node);
        const at = Number.isFinite(it.sx) ? toWorld(v.cam, v.W, v.H, it.sx, it.sy) : { x: node.x, y: node.y };
        this.clicked = { id: node.id, name: node.name, x: at.x, y: at.y };
        const context = this.contextFor(node);
        if (context && node.reasons?.length) this.why.set(node.id, { context, reasons: node.reasons });
        if (v.focus) this.cameFrom.set(node.id, v.focus.id);
        return v._go({ focus: node.id, ref: `discogs:${node.type}:${node.discogsId}`, ...linkParams(node.link, context?.id) });
    }

    /** A focus payload: in Discover, outside nodes on rings, the sources line. */
    apply(payload) {
        const v = this.view;
        if (!v.discover) { this.reset(); return; }
        this.setFocus(payload, v.focus);
        this.status(this.line());
        v.app._syncDiscoverHeader?.();
        v.app.discoverPanel?.update(v);
        v.app.panel?.refreshNear?.(v.focus?.id);
    }

    /** Provider data landed for something on the graph: refetch once, in place. */
    refresh() {
        clearTimeout(this._refreshTimer);
        this._refreshTimer = setTimeout(async () => {
            const v = this.view;
            if (!v._active || !v.discover || !v.atlas) return;
            const generation = v._generation, alive = () => v._active && generation === v._generation;
            try {
                if (v.focus) {
                    const asked = Date.now();
                    const payload = await v.data.focus(v.focus.id, { isAlive: alive, mode: 'discover', ref: v.route?.ref || null, fresh: true });
                    if (!payload || !alive() || payload.focus?.id !== v.focus?.id) return;
                    v.focus.payload = payload;
                    this.askedAt = asked; // a Dig is answered by a payload asked for after it
                    this.apply(payload);
                    v._albumsFor = null;
                    v._refreshRing();
                } else {
                    const payload = await v.data.discover({ per: ATLAS.hoodSteps[0].outside + ATLAS.outsideMore, isAlive: alive, fresh: true });
                    if (!payload || !alive() || v.focus) return;
                    v.homeGraph = payload;
                    this.setAnchors(payload);
                    v.app.discoverPanel?.update(v);
                    this.status(this.line());
                }
                v._labels = null; v._domPending = true;
                v._dirty();
            } catch (_) { /* the line keeps saying loading; the next event retries */ }
        }, ATLAS.discogsRefreshMs);
    }

    /**
     * The bottom-left line: parts ({ text, href?, retry? }, one per source)
     * joined with " · ", or null. While a source loads, the focus refetches.
     */
    status(line) {
        const el = this.view.el?.('atlasStatus');
        if (!el) return;
        const parts = Array.isArray(line) ? line : line ? [line] : [];
        el.hidden = !parts.length;
        // A source's state is its symbol (dim and struck through when off, breathing while loading, faint when
        // paused, ringed when it failed: a press retries); the words are its label and title.
        const icon = (p) => {
            const glyph = SITE_ICONS[p.source], t = escapeHtml(p.text), cls = `atlas-src is-${escapeHtml(p.state || 'on')}`;
            if (p.href) return `<a class="${cls}" href="${escapeHtml(p.href)}" title="${t}" aria-label="${t}">${glyph}</a>`;
            if (p.retry) return `<button type="button" class="${cls} atlas-retry" data-retry="${escapeHtml(p.retry)}" title="${t}" aria-label="${t}">${glyph}</button>`;
            return `<span class="${cls}" role="img" title="${t}" aria-label="${t}">${glyph}</span>`;
        };
        const icons = parts.filter((p) => p.source && SITE_ICONS[p.source]), words = parts.filter((p) => !(p.source && SITE_ICONS[p.source]));
        el.classList.toggle('is-icons', !words.length);
        el.innerHTML = icons.map(icon).join('') + words.map((p) => (p.href ? `<a href="${escapeHtml(p.href)}">${escapeHtml(p.text)}</a>`
            : p.retry ? `<button type="button" class="atlas-retry" data-retry="${escapeHtml(p.retry)}">${escapeHtml(p.text)}</button>` : escapeHtml(p.text))).join(' · ');
        clearTimeout(this._pollTimer);
        if (sourcesLoading(parts) && this.view.discover) this._pollTimer = setTimeout(() => this.refresh(), ATLAS.sourcesPollMs);
    }

    /** A source's failed checks for this focus, asked for again. */
    async retry(source) {
        try {
            await fetch('/api/atlas/sources/retry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source, focus: this.view.focus?.id || null }) });
        } catch (_) { /* the line keeps saying retry */ }
        this.refresh();
    }

    /** Dig: the server requeues the provider work behind the focus (POST /api/atlas/dig); the graph refetches. */
    async dig() {
        const v = this.view;
        if (!v.discover || !v.focus) return null;
        const out = await v.data.dig(v.focus.id);
        this.refresh();
        return out;
    }

    /** The graph unmounted or remounted: no refetch is left waiting. */
    stop() { clearTimeout(this._refreshTimer); clearTimeout(this._pollTimer); }

    // ---- drawing ----

    /** Over the nodes: each outside node's faint arc to what it sits near, then its hollow circle. */
    draw(ctx, view) {
        const v = this.view, { cam, W, H } = v, r = this._markR(view.zoom);
        const hover = v.hover?.id, spots = new Map();
        this.screen = [];
        ctx.lineCap = 'round';
        for (const n of this._inOrder()) {
            if (n.twin) continue;
            // Round a pick it eases in by zoom; with none it is whole once zoom reaches it, easing in by time (_makeRoomForNames).
            const far = n.from && this.selected !== n.id ? revealed(n.from, view.zoom) : 1, waits = !far;
            if (waits && this.context) continue; // zoom hasn't reached it
            const fade = this.context ? far : 1;
            if (!v.shows(n.type)) continue; // Show's switches alone say: a release is an album
            const s = toScreen(cam, W, H, n.px ?? n.x, n.py ?? n.y);
            if (s.x < -40 || s.y < -40 || s.x > W + 40 || s.y > H + 40) continue;
            const host = this.context ? this.hostOf(n) : v.atlas.byId.get(n.near?.[0]), to = host ? v._endOf(view, host.i) : null;
            spots.set(n.id, to);
            this.screen.push({ node: n, id: n.id, type: n.type, name: n.name, sx: s.x, sy: s.y, r, fade, waits });
        }
        this._makeRoomForNames(ctx, view, spots);
        for (const { node: n, sx, sy, fade } of this.screen) {
            const to = spots.get(n.id), s = { x: sx, y: sy };
            // From the outline's edge (1 px stroke) to the owned node's.
            if (to) v._arc(ctx, { id: n.id, x: s.x, y: s.y, r: r + 0.5, ring: this.selected === n.id ? ATLAS.selectRing : 0 }, to, `${n.id}|${to.id}`, { width: 0.6, alpha: fade * ATLAS.outsideArcOpacity * (hover === n.id ? 2.4 : 1), cb: n.colour, dashed: true });
        }
        this._readHosts();
        const fs = this.focusNode && view.focusScreen;
        if (fs) this.screen.push({ node: { ...this.focusNode, colour: this.focusColour() }, id: this.focusNode.id, type: this.focusNode.type, name: this.focusNode.name, sx: fs.x, sy: fs.y, r: r * 1.6, focus: true });
        // Not owned is an outline of its kind's own shape.
        ctx.lineJoin = 'round';
        for (const it of this.screen) {
            const n = it.node;
            this.mark(ctx, n, it.sx, it.sy, it.r, { colour: rgba(n.colour, 1), alpha: this.outsideAlpha(n) * (it.fade ?? 1), ring: it.focus || this.selected === n.id || this.pointed === n.id });
        }
        ctx.globalAlpha = 1;
    }

    /** The outlines in the order they take room: round a pick as it placed them; with none, near a playlist what hangs off its music, and a new release before the rest. */
    _inOrder() {
        const all = [...this.recents, ...this.nodes, ...this.more];
        if (this.context) return all;
        const turn = (n) => (this._steppedBack(n) ? 2 : 0) + (this.dotted(n) ? 0 : 1), by = [[], [], [], []];
        for (const n of all) by[turn(n)].push(n);
        return by.flat();
    }

    /** Near a playlist: is this outline one of those that go quiet? */
    _steppedBack(n) { return this.outsideAlpha(n) === ATLAS.discoverDim; }

    /**
     * Each outline in view keeps its name beside it or waits for zoom (withRoom): `names` is what _drawNames
     * draws of them, and `screen` loses those without room, each easing in and out as names do.
     */
    _makeRoomForNames(ctx, view, spots) {
        this.names = [];
        const v = this.view, { W } = v, H = v.H - (isPhone() ? 0 : v._sheetInset?.bottom || 0), fs = view.focusScreen, f = v.focus, hover = v.hover?.id;
        const width = (name, tier) => (v._measureName ? v._measureName(ctx, name, tier) : name.length * ATLAS.nameSizes[tier] * 0.56);
        const tierOf = (id) => (id === this.selected ? 0 : 1), cut = (n) => labelText(n.name || '');
        const items = this.screen.filter((it) => !it.waits).map((it) => {
            const tier = tierOf(it.id);
            return { id: it.id, x: it.sx, y: it.sy, r: it.r + 0.5 + (tier ? 0 : ATLAS.selectRing), w: width(cut(it), tier), h: ATLAS.nameSizes[tier], spots: it.node.spot == null ? spotOrder({ x: it.sx, y: it.sy }, spots.get(it.id)) : [it.node.spot, ...[0, 1, 2, 3].filter((s) => s !== it.node.spot)] };
        });
        // The pick, and its name under it. With none, the favorites' rings and the playing mark's.
        const marks = [], boxes = [], spare = [];
        if (!this.context) for (const id of new Set([...this.anchors.map((a) => a.id), v._ringId])) {
            const it = id && view.byId?.get(id);
            if (!it) continue;
            const at = { x: it.sx, y: it.sy, r: it.r + v._ringOf(it), w: width(labelText(it.name || ''), 1), h: ATLAS.nameSizes[1] };
            marks.push({ ...at, r: at.r + 1 }); spare.push(nameBox(0, at));
        }
        if (fs) {
            const at = { x: fs.x, y: fs.y, r: fs.r + ATLAS.selectRing + 1, w: width(labelText(f?.name || ''), 0), h: ATLAS.nameSizes[0] };
            marks.push(at); boxes.push(nameBox(0, at));
        }
        const room = withRoom(items, { W, H, chrome: v._chrome?.() || [], marks, boxes, spare, held: new Set([this.selected, hover, this.pointed].filter(Boolean)) });
        // The hovered one's name is whole where there is room for all of it.
        const over = room.has(hover) && items.find((i) => i.id === hover), full = over && labelText(this.find(hover)?.name || '', Infinity), names = new Map();
        if (over) {
            const box = withRoom([{ ...over, w: width(full, tierOf(hover)) }], { W, H, chrome: v._chrome?.() || [], marks: [...marks, ...items.filter((i) => i !== over && room.has(i.id))], boxes: [...boxes, ...[...room].filter(([id]) => id !== hover).map(([, b]) => b)] }).get(hover);
            if (box) { room.set(hover, box); names.set(hover, full); }
        }
        const now = performance.now(), was = this._in, dt = Math.min(64, now - (this._inAt ?? now)) / ATLAS.nameFadeMs;
        this._in = new Map(); this._inAt = now;
        let easing = false;
        this.screen = this.screen.filter((it) => {
            const to = room.has(it.id) ? 1 : 0, at = was.get(it.id) ?? to, in_ = v.reduced ? to : to > at ? Math.min(1, at + dt) : Math.max(0, at - dt);
            this._in.set(it.id, in_);
            if (in_ !== to) easing = true;
            it.fade *= in_; it.named = Boolean(to);
            return in_ > 0;
        });
        if (easing) v._dirty();
        for (const it of this.screen) {
            const box = room.get(it.id);
            if (!box) continue;
            const tier = tierOf(it.id), back = tier > 0 && this._steppedBack(it.node);
            this.names.push({ i: -1, id: it.id, x: Math.round((box.x0 + box.x1) / 2), y: Math.round((box.y0 + box.y1) / 2), strong: !back, tier, box, name: names.get(it.id) || cut(it), alpha: it.fade * (back ? ATLAS.restNameInk : 1), covers: false, onLine: false, outside: true });
        }
    }

    /**
     * One mark with every state it is in, each at its own place so they read together: the outline (broken when it may
     * be yours), a potential fit inside it, the selection's ring round it, New at its upper right, the Shortlist's
     * bookmark at its lower right.
     */
    mark(ctx, n, x, y, r, { colour, alpha = 1, ring = false }) {
        const { ink } = this.view;
        ctx.globalAlpha = alpha; ctx.lineWidth = ATLAS.outsideInk; ctx.strokeStyle = colour;
        this.outline(ctx, n.type, x, y, r, { fit: this.view.app?.gigFits?.marked(n), maybe: n.ownership === 'uncertain' });
        ctx.lineWidth = 1;
        if (ring) { ctx.strokeStyle = rgba(ink.dim, 1); ctx.beginPath(); ctx.arc(x, y, r + ATLAS.selectRing, 0, Math.PI * 2); ctx.stroke(); }
        if (this.dotted(n)) this.dot(ctx, x, y, r);
        if (this.isListed(n)) this.bookmark(ctx, x, y, r);
    }

    /** The outline of a kind: a release is an album's square. A potential fit has a smaller one filled inside it, as in the strip. */
    outline(ctx, type, x, y, r, { fit = false, maybe = false } = {}) {
        const shape = type === 'release' ? 'album' : type;
        const [on, off] = ATLAS.outsideDash, cap = ctx.lineCap;
        if (maybe) { ctx.lineCap = 'butt'; ctx.setLineDash([Math.max(1.8, r * on), Math.max(1.6, r * off)]); }
        this.view._path(ctx, shape, x, y, r); ctx.stroke();
        if (maybe) { ctx.setLineDash([]); ctx.lineCap = cap; }
        if (!fit) return;
        ctx.fillStyle = ctx.strokeStyle;
        this.view._path(ctx, shape, x, y, r * 0.5); ctx.fill();
    }

    /** Recent: a filled dot at the mark's upper right, the ground's colour round it. */
    dot(ctx, x, y, r) {
        const size = Math.max(1.8, r * 0.36), at = Math.max(r * 0.88, r * 0.7 + ATLAS.badgeGap + size * 0.5), { ink } = this.view;
        ctx.beginPath(); ctx.arc(x + at, y - at, size + 0.9, 0, Math.PI * 2); ctx.fillStyle = rgba(ink.ground || ink.bg, 1); ctx.fill();
        ctx.beginPath(); ctx.arc(x + at, y - at, size, 0, Math.PI * 2); ctx.fillStyle = rgba(ink.text, 1); ctx.fill();
    }

    /** On the Shortlist: the app's bookmark, filled, at the mark's lower right, the ground's colour round it. */
    bookmark(ctx, x, y, r) {
        const { ink } = this.view, h = Math.max(5.6, r), w = h * 0.7, l = x + Math.max(r * 0.95 - w / 2, r * 0.7 + ATLAS.badgeGap * 0.6), t = y + Math.max(r * 0.75 - h / 2, r * 0.25);
        ctx.beginPath(); ctx.moveTo(l, t); ctx.lineTo(l + w, t); ctx.lineTo(l + w, t + h); ctx.lineTo(l + w / 2, t + h * 0.72); ctx.lineTo(l, t + h); ctx.closePath();
        ctx.lineJoin = 'round'; ctx.lineWidth = 1.8; ctx.strokeStyle = rgba(ink.ground || ink.bg, 1); ctx.stroke();
        ctx.fillStyle = rgba(ink.text, 1); ctx.fill(); ctx.lineWidth = 1;
    }

    /** An outside focus takes the colour of the owned node nearest where it is drawn. */
    focusColour() {
        const pos = this.view.focus?.pos;
        return pos && this.view.colourNear ? this.view.colourNear(pos) : this.view.ink.text;
    }

    hitAt(sx, sy) {
        for (const it of [...this.screen].reverse()) {
            if ((it.fade ?? 1) < 0.5) continue; // not legible yet
            if (Math.hypot(it.sx - sx, it.sy - sy) <= it.r + ATLAS.hitPad) return { kind: 'outside', ...it };
        }
        return null;
    }

    /** The outside pick, for its name; every other outline's comes with its mark (`names`). */
    labelCandidates() {
        return this.screen.filter((it) => it.focus).map((it) => ({ id: it.id, name: it.name, sx: it.sx, sy: it.sy, r: it.r }));
    }

    // ---- the panel ----

    /** An outside release or outline picked on the map: ringed, and in Info where Info is open. ⓘ opens Info on it. */
    pick(node) {
        if (!node) return undefined;
        this.selected = node.id; this.picked = node;
        this.view._dirty();
        this.view.app.infoButton?.sync();
        return this.view._infoShowing() ? this.open(node) : undefined;
    }

    /** Open what an outside node is: the release panel, or the not-owned artist or label panel. */
    open(node) {
        const panel = this.view.app.panel;
        if (!panel || !node) return;
        this.selected = node.id;
        this.view._dirty();
        if (node.type === 'release') return panel.show('release', { release: releaseFromNode(node), context: this.contextFor(node) }, { focus: false });
        // The outside focus itself keeps the "Why near" it was picked with.
        const isFocus = this.focusNode?.id === node.id;
        return panel.show('outside', { node, context: isFocus ? this.why.get(node.id)?.context || null : this.contextFor(node) }, {
            focus: false,
            onFocusEntity: (e) => this.view.focusOn(e.id),
            onRelease: (release) => {
                if (this.find(release.key)) { this.selected = release.key; this.view._dirty(); }
                panel.show('release', { release }, { focus: false });
            },
        });
    }
}
