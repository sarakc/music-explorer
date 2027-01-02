// A Collection tab's Graph view and Discover › Graph: the atlas, one map that is always
// whole and still at rest. + and − show more or less of it, most-linked first (the step
// layouts the server works out). On Collection's map a click on a node looks at it (the
// peek, atlas-peek.js): a thin ring, its name, the card at lower left and Info, nothing else
// moves. Focus here or Enter makes it the subgraph (the `focus` in the address): the camera
// glides to it, arcs draw out to its rings and the rest dims. ☆, the filter,
// search and Discover's Favorites home dim the rest the same way. This module holds the state,
// routing, the DOM layer (name hit targets, keyboard focus, the hover card) and events; the
// canvas drawing is AtlasCanvas in atlas-draw.js, + and − in atlas-settle.js, dragging in
// atlas-tug.js, the camera's motion in atlas-motion.js. Data comes from atlas-data.js, and in
// Discover mode the outside nodes, sources and Dig from discover-layer.js; every number is
// in atlas-config.js. The URL holds the focus (`#/<tab>?as=graph&focus=` or
// `#/discover?focus=`) with the header's ☆ and filter (`fav`, `f`), which decide the lit
// nodes (atlas-lit.js); the detail panel is app.panel, the search field app.goList (the map's Search chip on a phone and in the viewer);
// what shows and full screen are in atlas-options.js.
import { ATLAS } from './atlas-config.js';
import { AtlasData, focusPosition, hostFor, buildingText, turnCamera } from './atlas-data.js';
import { albumSubgenre } from '../kind-glyph.js';
import { extentOf, fitCamera, refitAt, clampCamera, shiftForPanel, toScreen, toWorld, zoomAt, resizeCamera, pickNearest, crowdAt, labelText } from './atlas-geometry.js';
import { CameraMotion, pastThreshold, releaseVelocity } from './atlas-motion.js';
import { centredOn, frameGroup, frameOn, freeRect, smooth, stepApart, travel } from './framing.js';
import { AtlasCanvas, albumSpots } from './atlas-draw.js';
import { NodeLayer } from './atlas-gl.js';
import { Settle } from './atlas-settle.js';
import { spreadLayout, spreadRoom, spreadConfig } from './atlas-spread.js';
import { ScreenApart } from './atlas-room.js';
import { lookClick, lookWaits } from './atlas-peek.js';
import { Tug } from './atlas-tug.js';
import { cubicAt, curveOf, linkHashes, subgenreSwatches } from './atlas-look.js';
import { reasonLine } from './reason-words.js';
import { NO_LINK } from '../link-words.js';
import DiscoverLayer, { OUTSIDE_TYPE_WORD } from './discover-layer.js';
import { anchorsNote, releaseFromNode, outsideFocusPosition } from './outside.js';
import { connectionNote, connectionSets, selectionRing, linkedIdsOf, kindOfId } from './neighbourhood.js';
import { curvePoint, hitLink, linkHover, markOrLink } from './link-hit.js';
import LinkSummary from './link-summary.js';
import { AroundScope } from '../around-scope.js';
import { STEPS, drawnPlaces, layersOf, limitsOf, oneLayer, restLayersOf, startingLayers, setStartingLayers } from '../explore/layers.js';
import { chooseMembers, idsHeldBy, marksOf, selectResults, wholeResult } from '../explore/results.js';
import { GROUPS, groupEvidence, withAlike } from '../explore/relations.js';
import { ClearedSelection } from './cleared-selection.js';
import { SHOW, readShow, writeShow, shows, readSky, writeSky } from './atlas-options.js';
import ShowMenu from './show-menu.js';
import AtlasVisualizer from './atlas-visualizer.js';
import { AtlasTuner, offersTune } from './tuner.js';
import { VIEW_DEFAULTS } from '../explore/view-settings.js';
import { litSet, nothingLit, artistNodeIds, trackNodeIds } from './atlas-lit.js';
import { lostVersion } from '../unplayable.js';
import { entityId, albumArtistId } from '../credits-graph.js';
import { shufflePool } from './graph-shuffle.js';
import { isStashedTrack, withoutStashed } from '../stash.js';
import { shownTracks, newChoice, newNodeIds, hasNew } from '../new-tracks.js';
import { playAround } from './play-around.js';
import { nodeTracks, nodeQueue, dblIntent, dblTarget, arrowTarget } from './node-play.js';
import { SelectionBar } from './selection-bar.js';
import { walkFrom } from './walk-from.js';
import { isWalkKey } from './walk.js';
import { PlayingEdge } from './playing-mark.js';
import { MOON, SUN, mapEndHtml, mapPairHtml, slideView, stripHtml } from './map-strip.js';
import MapSettings from './map-settings.js';
import { readDensity, writeDensity, forgetDensity, setStartingDensity } from './density.js';
import { ICONS } from '../symbols.js';
import { discoverRoute, freshRoute } from '../discover-switch.js';
import { isLocalPlayable } from '../player.js';
import { playingRing, homeNodeIds } from './atlas-layers.js';
import { trailStepsBack } from '../place-state.js';
import { favParam } from '../favorite-marks.js';
import { MAP_HOME, freshSwitchHtml, hasCharts, kindOfView, viewSwitchHtml } from '../graph-tabs.js';
import { escapeHtml, TYPE_WORD } from '../html.js';
import { VIEWER, visitorHides, visitorTuneBackend } from '../viewer-profile.js';
import { PHONE, canGoBack, localPoint, panelInset, mapTurned } from '../phone.js';
import { EDGE_PX, edgeSwipe, infoButtonHtml } from '../info-button.js';
import { BACK_ICON } from '../nav-back.js';
import { snapshotExit } from '../visitor-entry.js';
import { opened } from '../opening.js';
import { atlasHost, showBoth, showStage } from '../view-stage.js';
import { canEdit, supports } from '../capabilities.js';
import { primaryInView } from './in-view.js';
import { favoriteTrackFilter } from '../favorites-filter.js';
import { readRecent, writeRecent } from './recent-releases.js';
import { RELEASES_CHANGED } from '../shortlist.js';
import { readFavoritesOut, writeFavoritesOut } from './favorite-emphasis.js';

const NO_PANEL = Object.freeze({ bottom: 0, right: 0 });
const NONE = Object.freeze([]);
const middle = (e) => ({ x: (e.minX + e.maxX) / 2, y: (e.minY + e.maxY) / 2 });

export { focusedNodeIds, homeNodeIds } from './atlas-layers.js';

const PANEL_TYPES = new Set(['artist', 'label', 'tag', 'album']);
/** On the Mac the header is the top bar (place-card.js). */
const MAC = !PHONE;
/** How near Info's edge a look or the selection counts as under it, px (room for its name). */
const CLEAR_PX = 80;
const skinIsDark = () => Boolean(globalThis.document?.documentElement.classList.contains('skin-dark'));
const raf = (fn) => (globalThis.requestAnimationFrame || ((f) => setTimeout(() => f(performance.now()), 16)))(fn);

/** Info's drawer over the map's right side, px (place-card.css). */
const INFO_WIDTH = 376;
/** The id of the mark a hit is on: a node, an outside mark, an album or track dot, the playing ring. */
const hitId = (hit) => (hit?.kind === 'link' || hit?.kind === 'area' ? null : hit?.node?.id || hit?.album?.id || hit?.id || null);

/** The "why" line on the hover card: the strongest readable reason. */
export function whyLine(reasons) {
    // Tune's preview names its pair's two strongest signals as one line (tuner.js whyFocus).
    for (const r of reasons || []) { const line = r?.line || reasonLine(r); if (line) return line; }
    return '';
}

/** The play context for a focus: its tracks under its name. */
export function focusPlayContext(focus) {
    const kind = PANEL_TYPES.has(focus.type) ? focus.type : 'track';
    return { key: `graph:${focus.id}`, kind, label: focus.name, route: { view: 'collection', graph: true, focus: focus.id } };
}

// A handoff older than this is not a Collection | Discover toggle.
const HANDOFF_MS = 5000;
/** How long a selection on its way may still raise Info when it lands (`riseOn`). */
const RISE_MS = 15000;

/** What a key does on the map: + = and − zoom in and out, 0 re-centres, Home shows the whole map. */
export function keyAction(key) {
    if (key === '+' || key === '=') return { zoom: 1 };
    if (key === '-' || key === '−') return { zoom: -1 };
    if (key === '0' || key === 'Home') return { whole: true };
    return null;
}

/**
 * What a wheel event does: a pinch (`ctrlKey`) or a mouse wheel zooms; a trackpad's
 * two-finger scroll pans. Events of one gesture (`last`, within wheelGestureMs) keep its
 * kind, so a scroll that drifts never flips to a zoom. A trackpad reports pixel deltas
 * with `wheelDeltaY` = −3 × `deltaY` (−2 to −4.5 × at a browser zoom of 67–150 %, which
 * scales `deltaY` only); a wheel reports lines, or notches of 120.
 */
export function wheelIntent(e, last = null, now = 0) {
    if (e.ctrlKey) return 'zoom';
    if (last && now - last.at < ATLAS.wheelGestureMs) return last.kind;
    if (e.deltaMode === 1) return 'zoom';
    if (e.deltaX) return 'pan';
    if (e.wheelDeltaY) {
        if (e.wheelDeltaY === -3 * e.deltaY) return 'pan';
        if (e.wheelDeltaY % 120 === 0) return 'zoom';
        const ratio = -e.wheelDeltaY / e.deltaY;
        return ratio >= 2 && ratio <= 4.5 ? 'pan' : 'zoom';
    }
    return Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 50 ? 'zoom' : 'pan';
}

/**
 * How much one zooming wheel event zooms. A pinch reports small deltas (a few per event), so
 * it has its own, faster rate, capped per event so a ctrl-turned mouse wheel never leaps.
 */
export function wheelFactor(deltaY, pinch = false) {
    if (!pinch) return Math.pow(ATLAS.wheelStep, -deltaY);
    const f = Math.pow(ATLAS.pinchStep, -deltaY);
    return Math.min(ATLAS.pinchMaxStep, Math.max(1 / ATLAS.pinchMaxStep, f));
}

/** The atlas node Info's top entry is about (an entity, a track or its artist), or null. */
export function infoNodeId(entry, has) {
    if (!entry) return null;
    if (entry.kind === 'track') {
        const t = entry.track;
        if (t?.id != null && has(`track:${t.id}`)) return `track:${t.id}`;
        return artistNodeIds(t?.artist).find(has) || null;
    }
    const e = entry.entity;
    const id = e?.id && has(e.id) ? e.id : entityId(e?.type, e?.name);
    return id && has(id) ? id : null;
}

/**
 * What a press is, from how it went down: a finger moves `touchSlop` before it pans (a mouse
 * `dragThreshold`), and a press that stopped a coasting pan only stops it (no tap on lifting).
 */
export function pressOf({ x, y, hit = null, pointerType = 'mouse', coasting = false }) {
    const touch = pointerType === 'touch';
    return { x, y, hit, moved: false, stopped: Boolean(coasting), slop: touch ? ATLAS.touchSlop : ATLAS.dragThreshold };
}

/** Does this pointer show the hover card? A finger never hovers: its moves are pans, pinches or what is left of one. */
export const hovers = (pointerType) => pointerType !== 'touch';

/** What a press past the drag threshold does: a mouse on a node pulls it; a finger, reduced motion, a crowded spot and empty ground pan. */
export function dragKind(hit, { reduced = false, touch = false } = {}) {
    return hit?.kind === 'node' && hit.n && !hit.crowded && !reduced && !touch ? 'node' : 'pan';
}

const KIND_WORDS = Object.fromEntries(SHOW);
const wordList = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`);
const kindOf = (type) => (type === 'release' ? 'album' : type);

/** The node kinds Random draws from, each only while Show draws it. */
const RANDOM_KINDS = new Set(['artist', 'label', 'tag']);

/** The phone bar's Filter, on the map and on a table (modes.js keeps its count). */
const PHONE_FILTER = `<button type="button" class="atlas-chip atlas-icon bar-filter" id="atlasFilterButton" data-phone-filter aria-label="Filter" aria-expanded="false">${ICONS.filter}<span class="n" hidden></span></button>`;

/**
 * Random: any node of a kind Show draws (artists, labels and tags; only lit ones, with a lit
 * set), each as likely as the next whatever its kind or track count; never the current focus.
 * Only ones with links enough to fill a first ring, so it opens on a neighbourhood, unless
 * none has. With every node kind off in Show there is nothing to pick (null).
 */
export function coreFocus(atlas, random = Math.random, exclude = null, lit = null, show = null, kinds = RANDOM_KINDS) {
    const all = (atlas?.nodes || []).filter((n) => kinds.has(n.type) && shows(show, n.type) && (!lit?.size || lit.has(n.id)) && n.id !== exclude)
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const minLinks = ATLAS.randomLinks;
    const linked = atlas?.adjacency ? all.filter((n) => (atlas.adjacency.get(n.i)?.length || 0) >= minLinks) : all;
    const pool = linked.length ? linked : all;
    if (!pool.length) return null;
    const i = Math.min(pool.length - 1, Math.max(0, Math.floor((Number(random()) || 0) * pool.length)));
    return pool[i].id;
}

/**
 * What a graph route opens on: its `focus`; else the home (Collection: the whole map; Discover:
 * its Favorites home). Collection's map opening with no focus looks at the playing track, and with
 * nothing playing is the whole map with nothing selected; it makes no subgraph. Discover's opening
 * centres on the playing track (the URL is replaced with it).
 */
export function openingFocus(route, { playingId = null, openedOnce = false, discover = false } = {}) {
    if (route?.focus) return { focus: route.focus };
    if (openedOnce) return { home: true };
    if (discover) return playingId ? { redirect: playingId } : { home: true };
    return playingId ? { home: true, look: playingId } : { home: true };
}

/**
 * Does selecting put Info on the node? A pick on the map never opens it: Info that is open, empty or on
 * something the map follows, takes it, and `want` (an Info control, a long press) asks for it. An
 * automatic opening pick (Random or the playing track) never does, and in Discover the
 * Discover tab keeps the panel.
 */
export function panelOnSelect({ auto = false, listing = false, want = false, infoShowing = true, panelOpen = false, panelKind = null } = {}) {
    if (auto || listing) return false;
    return Boolean(want || (infoShowing && panelOpen && [null, 'entity', 'track', 'release', 'outside'].includes(panelKind)));
}

/** A Discover home with nothing outside: a viewer snapshot that dropped them to fit its budget. */
export const hasOutside = (home) => Array.isArray(home?.outside) && home.outside.length > 0;


export default class AtlasView extends AtlasCanvas {
    constructor({ app, data = app?.atlasData?.() || new AtlasData() } = {}) {
        super();
        this.app = app; this.data = data;
        this.cleared = new ClearedSelection(this); // a cleared selection is a step for ⌘Z
        this._active = false; this._generation = 0; this.route = null;
        this.focus = null; this.hover = null; this.kbIndex = -1; this.wantPanel = false;
        // The look (atlas-peek.js): { id, type, name, host }, `host` the node that holds an album or
        // track with no mark of its own. In Discover, the node Info shows beside the selection.
        this.peek = null;
        this.motion = new CameraMotion();
        this.mode = 'collection';
        this.layer = new DiscoverLayer(this);
        // Discover's walk outward: the outline clicked last ({ id, name, x, y }), and the
        // step each outside focus was reached from.
        this.show = readShow();
        this.night = false; // Night sky
        this.ring = null;
        this.homeGraph = null;
        // ☆ and the Filter band: the lit node ids, or null with neither on.
        this.lit = null; this._litKey = null;
        this.viz = new AtlasVisualizer(this);
        // Bottom left: the trail, the selection with Info, and ways to listen.
        this.bar = new SelectionBar(this);
        // Tune (tuner.js): desktop only, Collection only; in the viewer only on a visitor's own map with a table. Its preview outlives the panel and the toggle.
        this.tuner = null;
        // The atlas as the server laid it out; `this.atlas` is the tuner's preview while one is on.
        this.savedAtlas = null;
    }

    /** Does this map offer Tune? */
    get tunable() { return offersTune({ phone: PHONE, discover: this.discover, viewer: VIEWER, backend: visitorTuneBackend() }); }

    /** The table follows the selected mark, then the last visible table kind. */
    picked() {
        if (this.discover) return null;
        const kinds = this._kinds().filter((key) => this.shows(key));
        const last = kindOfView(this.route?.view || MAP_HOME);
        return [this.focus?.type, last, ...kinds].find((key) => kinds.includes(key)) || null;
    }

    /** The kinds this map has nodes of, in the kind menu's order. */
    _kinds() {
        if (!this._kindsList || this._kindsOf !== this.atlas) {
            this._kindsOf = this.atlas;
            const seen = new Set((this.atlas?.nodes || []).map((n) => n.type));
            this._kindsList = ['track', 'artist', 'album', 'label', 'tag'].filter((k) => !this.atlas || seen.has(k));
        }
        return this._kindsList;
    }

    /**
     * Show's switches change (`patch`: a kind or Links → on). The layout and a pick's marks take the kinds
     * shown at once. A pick whose own kind goes off is cleared with its lines, as a step Back undoes
     * with the switches as they were. `restoring`: a place coming back sets them; nothing is cleared.
     */
    _setShow(patch, { restoring = false } = {}) {
        const before = this.show, f = this.focus, wasOn = Boolean(f && this.shows(f.type));
        this.show = writeShow({ ...before, ...patch }, undefined, { discover: this.discover });
        this._kindMenu()?.sync(); this.settings?.sync();
        this._syncRandom?.();
        this._redraw?.();
        const keys = Object.keys(patch);
        if (keys.every((k) => k === 'links')) return;
        if (wasOn && !restoring && !this.shows(f.type)) {
            // The place being left keeps the switches it had, so Back brings the pick and its kind back together.
            this._showLeft = before;
            if (this.docked || this.gig) this._clearFocus(); else this._go({ focus: null });
            if (!this.focus) this._showLeft = null;
            this._retarget();
            return;
        }
        // The layout and a selection's rings take the kinds shown: they are laid out and picked again.
        if (f) this._refreshRing(); else this._retarget();
        // Albums and Tracks change the selection's dots: the room made round them follows.
        if (f && keys.some((k) => k === 'album' || k === 'track')) this._makeRoom();
    }

    /** The kinds a note offers to add (its button): switched on because it was pressed, never by themselves. */
    addKinds(kinds) { this._setShow(Object.fromEntries(kinds.filter((k) => this._kinds().includes(k)).map((k) => [k, true]))); }

    /** The kind menu (show-menu.js): the Mac's in the top bar (the app's), else the map's own. */
    _kindMenu() { return this._showMenu || (MAC ? this.app._kindMenu : null); }

    /**
     * Is a node of this type drawn? Show's switches alone say (a gig's map draws its own): no pick, look,
     * connection or playing track draws a kind that is off. One of those stands out on the first shown
     * thing that holds it (_holder, _lookIndex, playingRing), and Info has the rest.
     */
    shows(type) {
        if (this.gig) return true;
        return shows(this.show, type);
    }

    get discover() { return this.mode === 'discover'; }
    /** Discover's outside counts: more round a selection than round the home. */
    get step() { return ATLAS.hoodSteps[this.focus ? 1 : 0]; }
    /** The route view this graph lives on: Discover, or the Collection tab it is the Graph view of. */
    _view() { return this.discover ? 'discover' : this.route?.view || 'collection'; }

    /** The focus neighbourhood's ids in score order (the detail panel's Discogs "near" list). */
    get neighbourIds() { return (this.focus?.payload?.neighbours || []).map((n) => n.id); }

    // ---- lifecycle ----

    async render(route) {
        this._cleanup();
        this._active = true; this._suspended = false;
        this._openedOnce = false; this._placed = false; this._autoPick = null;
        this.lit = null; this._litKey = null; this._litPending = null; this._baseKey = null; this._litFailed = false;
        this.homeGraph = null;
        const mode = route?.view === 'discover' ? 'discover' : 'collection';
        // Each map starts on its own kinds; the ones chosen are the same on both.
        if (mode !== this._showMode) { this._showMode = mode; this.show = readShow(undefined, { discover: mode === 'discover' }); }
        this.mode = mode;
        this.route = route;
        this.layer.reset();
        // The viewer's map keeps one title; its Collection | Discover toggle names the mode.
        this._title();
        document.getElementById('viewSubtitle').textContent = '';
        // The map's own host beside the page (view-stage.js): the table and the grids never overwrite it.
        const host = this.host = atlasHost(document);
        host.classList.add('is-atlas');
        this._stage();
        // The worker starts now, beside the map's data: made at the first need, it held the first layout back while its modules loaded.
        this._spreadWorker();
        // What you look at, then the map's own controls (map-strip.js), in one order: two cards on the
        // Mac, one bar on a phone, where zoom is a pinch. The published viewer's are the same.
        const litNote = '<span class="atlas-lit-note" id="atlasLit" role="status" hidden>Nothing matches</span>';
        const lines = `<div class="atlas-note" id="atlasNote" role="status" hidden></div>${PHONE ? litNote : ''}<div class="atlas-status" id="atlasStatus" role="status" hidden></div>`;
        host.innerHTML = `<div class="atlas-shell"><div class="atlas" id="atlas">
            <canvas class="atlas-canvas" id="atlasCanvas" aria-hidden="true"></canvas>
            <div class="atlas-dom" id="atlasDom" role="group" aria-label="Map"></div>
            <div class="atlas-top">
                <div class="atlas-group">
                    ${PHONE ? `<span class="bar-top"><button type="button" class="atlas-chip atlas-icon" id="atlasBack" aria-label="Back" title="Back" hidden>${BACK_ICON}</button><div class="atlas-pop-host bar-search" id="atlasSearch"></div><span class="atlas-table" id="atlasTable">${viewSwitchHtml(true, this.discover ? {} : { charts: false })}</span></span><span class="bar-line"><div class="atlas-pop-host" id="atlasShowMenu"></div>${PHONE_FILTER}<span class="bar-count" data-bar-count></span>${this.discover ? freshSwitchHtml(false, 'atlas-chip atlas-icon') : ''}${infoButtonHtml()}</span><span class="bar-row">${stripHtml({ phone: true })}</span>` : litNote}
                </div>${PHONE ? '<div class="atlas-line" id="atlasLine" hidden></div>' : ''}
            </div>
            ${PHONE ? `<div class="atlas-lines">${lines}</div>` : lines}
            <div class="atlas-tip" id="atlasTip" hidden></div>
        </div></div>`;
        opened();
        this.el = (id) => document.getElementById(id);
        this.canvas = this.el('atlasCanvas');
        this.ctx = this.canvas.getContext('2d');
        // The nodes' shapes in WebGL under the 2D canvas (atlas-gl.js); without it the 2D canvas draws them.
        this.glLayer?.destroy();
        const glCanvas = document.createElement('canvas');
        glCanvas.className = 'atlas-canvas atlas-gl';
        glCanvas.setAttribute('aria-hidden', 'true');
        this.canvas.before(glCanvas);
        this.glLayer = new NodeLayer(glCanvas);
        if (!this.glLayer.ok) { glCanvas.remove(); this.glLayer = null; }
        this._stillAsked?.abort();
        const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
        this.reduced = Boolean(still?.matches);
        this.motion = new CameraMotion({ reduced: this.reduced });
        // Turned on or off while the map is open, it holds from then on.
        still?.addEventListener?.('change', () => { this.reduced = still.matches; this.motion.setReduced(still.matches); this._dirty(); }, { signal: (this._stillAsked = new AbortController()).signal });
        this._applySky(readSky(undefined, skinIsDark()));
        this._tellShown();
        // The playing track's arrow at the edge while its node is off screen: a press goes back to it, as the cover does.
        if (!VIEWER) { this.playingEdge ||= new PlayingEdge({ onPress: () => this.app.playerLinks?.show({ ask: true }) }); this.playingEdge.mount(this.el('atlas')); }
        // Tune is on Settings › Map (dock). A visitor's map has no Settings: Map settings' Tuner opens it over the map.
        if (this.tunable) { this.tuner ||= new AtlasTuner(this, VIEWER ? { backend: visitorTuneBackend() } : {}); this.tuner.mount(null, this.el('atlas')); }
        // The header is hidden over the phone's graph and the viewer's: the chip opens the search field over the map.
        this.app.goList?.mountChip(this.el('atlasSearch'));
        // Show › the kinds: one menu everywhere. On the Mac its chip is the kind in the top bar (place-card.js) and
        // the map's controls end that bar; on a phone it sits before Map | Table.
        const viewMap = MAC ? document.getElementById('viewMap') : null;
        if (viewMap) { viewMap.innerHTML = stripHtml(); document.getElementById('viewEnd').innerHTML = mapEndHtml(); }
        const viewPair = MAC ? document.getElementById('viewPair') : null;
        if (viewPair) { viewPair.innerHTML = mapPairHtml(); this._applySky(this.night ? 'night' : 'light'); this._syncFavoritesOut(); } // their buttons are drawn only now
        this._showMenu = MAC ? null : new ShowMenu(this.el('atlasShowMenu'), {
            show: () => this.show,
            graph: () => true,
            kind: () => this.picked(),
            kinds: () => this._kinds(),
            fresh: () => (!this.discover && hasNew() ? newChoice() : null),
        });
        this.app._kindMenu?.sync();
        this._mountSettings();
        // What Info covers as this map is built (_sheetMoved); a map built again on the camera it had (a turn, the toggle) keeps what it covered then.
        if (!this._handoff) this._sheetInset = this._panelInset();
        this._resize();
        this._readColours();
        this._wire();
        this._syncSwitch(route);
        // The viewer hides Collection | Discover when its snapshot holds nothing outside: Discover would only dim Collection.
        if (VIEWER) {
            // A visitor's map has no Discover at all.
            this._outside ||= visitorHides('discover') ? Promise.resolve(false) : fetch('/api/atlas/discover').then((r) => (r.ok ? r.json() : null)).then((home) => (home ? hasOutside(home) : true)).catch(() => true);
            this._outside.then((has) => { if (!has) document.documentElement.classList.add('no-discover'); });
        }
        if (this.full) { this.full = false; this._setFull(true, { fromBrowser: true }); }
        return this.applyRoute(route);
    }

    /** The map took or left the screen (`map-shown`): Info's phone drawer or sheet (info-sheet.js) and ⓘ follow. */
    _tellShown() { globalThis.document?.dispatchEvent?.(new CustomEvent('map-shown', { detail: { on: this._active } })); }

    /** The map on screen: alone, or docked beside Settings › Map's page. */
    _stage() { return this.docked ? showBoth() : showStage(true); }

    /**
     * Settings › Map: the Collection map beside the page, to watch Tune's sliders change it. It
     * never changes the address (`_go`) and opens on no new selection; Tune draws into `tuneHost`.
     */
    async dock(tuneHost) {
        this.docked = true;
        const route = { view: 'collection', graph: true, ...(this.route?.view !== 'discover' && this.route?.focus ? { focus: this.route.focus } : {}) };
        await (this.canResume(route) ? this.resume(route) : this.render(route));
        if (this.docked && tuneHost?.isConnected) this.tuner?.dock(tuneHost);
    }

    /** A playlist changes the lights on the same gig, never its framing. */
    async dockGig({ ids, lit, gigId = null }) {
        if (!this.gig) {
            this._beforeGig = this.discover ? {} : { frame: this.framed(), peek: this.peek, rows: this.rowsLit };
            this.app.gigPanel?.setPicked?.(null);
        }
        if (!this.gig || this.gig.gigId !== gigId) {
            this._placed = false;
            this._litKey = null;
            this.peek = null;
            clearTimeout(this._lookInfoTimer);
        }
        this.docked = true;
        this.gig = { ids, gigId, key: JSON.stringify([[...ids], [...lit]]) };
        this.setRows(new Set([...lit].map(id => 'track:' + id)));
        this._rowsFit = false;
        const route = { view: 'collection', graph: true };
        if (this._active) return this.applyRoute(route);
        return this.canResume(route) ? this.resume(route) : this.render(route);
    }

    /** Leaving Settings › Map: Tune's panel closes (its preview stays on the map) and the map waits behind the page. */
    undock() {
        if (!this.docked) return;
        this.docked = false;
        if (!this.gig) this.tuner?.undock();
        this.suspend();
        if (this.gig) {
            this.gig = null;
            const { frame, peek, rows } = this._beforeGig;
            this._beforeGig = null;
            this.peek = peek || null;
            this.setRows(rows || null);
            this._rowsFit = false;
            this._placed = Boolean(frame);
            this._refit = frame?.frame || null;
            if (frame) this.cam = { cx: frame.x, cy: frame.y, k: frame.z * this.mapK };
            this._litKey = null;
        }
    }

    /** The header's title: the section. */
    _title() {
        if (this.docked) return;
        const title = document.getElementById('viewTitle');
        if (title) title.textContent = this.discover ? 'Discover' : 'Collection';
    }

    /** Can this map come back as it was for `route`: suspended, and in the same mode (one instance serves both)? */
    canResume(route) {
        return Boolean(this._suspended && this.host?.isConnected && (route?.view === 'discover' ? 'discover' : 'collection') === this.mode);
    }

    /**
     * The table (or any other view) takes the screen: the map stays built behind it. The loop
     * pauses (no frame is drawn while inactive), the document listeners, the resize observer and
     * the player subscription go, and `.is-atlas` comes off (the phone hides its header on it). The
     * atlas, the settle state, the camera, the selection and the trail stay.
     */
    suspend() {
        if (!this._active) return;
        this._active = false; this._suspended = true; this._generation++;
        this._tellShown();
        this._tellPicked();
        this.data.cancel();
        // A glide under way ends where it was going.
        const to = this.motion.anim?.to;
        this.motion.stop();
        if (to) this.cam = { ...to };
        // A node pulled as the table took the screen is let go: it and what it tugged go home.
        if (this._drag?.node && this._drag.started) this.tug?.release(performance.now());
        this._drag = null;
        if (this.full) this._setFull(false);
        this._showMenu?.close();
        this._showMenu?.destroy();
        this.settings?.close({ focus: false });
        this.linkCard?.close();
        this._cleanup({ keepMenu: true });
        this.app.goList?.unmountChip(this.el?.('atlasSearch') || null);
        this.host?.classList.remove('is-atlas');
    }

    /** Back on screen as it was left; relit from the current ☆, filter and search, then the route's selection. */
    async resume(route) {
        if (!this._suspended) return this.render(route);
        // The phone was turned while the table had the screen: the map kept here is in the other frame.
        if (this.atlas && this._turned !== mapTurned()) { this.route = route; this._suspended = false; return this._turnMap(); }
        this._active = true; this._suspended = false;
        this.route = route;
        this._title();
        this.host.classList.add('is-atlas');
        this._stage();
        this._tellShown();
        this.app.goList?.mountChip(this.el('atlasSearch'));
        this._showMenu?.attach();
        this._applySky(readSky(undefined, skinIsDark()));
        this._readColours();
        this._wire();
        this._resize();
        // Relight from what changed behind the table (a filter, a tag edit); the camera stays.
        this._litKey = null;
        this._dirty();
        return this.applyRoute(route);
    }

    _cleanup({ keepMenu = false } = {}) {
        this.viz?.stop({ quiet: true });
        if (!keepMenu) { this._showMenu?.destroy(); this._showMenu = null; }
        this.resizeObserver?.disconnect(); this._coverObserver?.disconnect();
        for (const [target, type, fn, opts] of this._listeners || []) target.removeEventListener(type, fn, opts);
        this._listeners = [];
        this._unsubscribePlayer?.(); this._unsubscribePlayer = null;
        this._unsubscribeJobs?.(); this._unsubscribeJobs = null;
        this._unsubscribeSlot?.(); this._unsubscribeSlot = null;
        clearTimeout(this._clickTimer); clearTimeout(this._settleTimer);
        this.layer.stop();
        this.host?.classList.remove('is-atlas');
    }

    teardown() {
        this._active = false; this._suspended = false; this._generation++;
        this._tellShown();
        this._tellPicked();
        this.data.cancel();
        this.settings?.destroy(); this.settings = null;
        this.linkCard?.close(); this.linkCard = null; this._litLink = null; this._linkCurves = [];
        this._cleanup();
        this.tuner?.unmount(); this.savedAtlas = null;
        this.focus = null; this.hover = null; this.atlas = null; this.peek = null;
        clearTimeout(this._lookInfoTimer);
        this.homeGraph = null;
        // A camera move, a drag or an ease under way: none of it outlives the graph.
        this._stillAsked?.abort();
        this.motion.stop(); this.settle = null; this.tug = null; this.ring = null; this._drag = null;
        this._keep = null; this._dimKeep = null; this._dimLevel = undefined; this._keptCam = false;
        this.layer.reset();
        this.app.discoverPanel?.clear();
        this.app.goList?.unmountChip(this.el?.('atlasSearch') || null);

        // Full screen stays through the Collection | Discover toggle (a teardown and a render); leaving the graph ends it.
        clearTimeout(this._fullTimer);
        this._fullTimer = setTimeout(() => { if (!this._active) this._setFull(false); }, 250);
    }

    /** Route changed in place (the selection): select or clear without remounting. */
    async applyRoute(route) {
        if (!this._active) return;
        this.route = route;
        this._syncSwitch(route);
        this._kindMenu()?.sync(); // another tab picks another kind
        const generation = ++this._generation;
        this._keptCam = false;
        // The map's data is asked for now, as the tracks are; making the map waits for both.
        if (!this.atlas) this.data.prefetch?.();
        const alive = () => this._active && generation === this._generation;
        // ☆ or the filter changed under the same focus: relight, nothing else moves.
        const state = this.app.filterEngine?.state ?? null;
        const litKey = `${this.gig?.key || ''}|${favParam(route?.fav)}|${JSON.stringify(state)}`;
        // Typed text alone changed: the camera stays where it is.
        const baseKey = `${this._view()}|${favParam(route?.fav)}|${JSON.stringify(state ? { ...state, search: '' } : null)}`;
        const typed = baseKey === this._baseKey;
        this._baseKey = baseKey;
        // Another graph tab lights another kind; Show › New narrows what it lights.
        const key = `${this._view()}|${this._narrowKey()}|${litKey}`;
        // A relight a newer route overtook never lit anything: that one relights in its place.
        const relight = key !== this._litKey || this._litPending === key;
        const inPlace = relight && this._litKey !== null && this.atlas && (route?.focus || null) === (this.focus?.id || null);
        this._litKey = key;
        try {
            if (relight) {
                this._litPending = key;
                await this._syncLit(alive);
                if (alive()) this._litPending = null;
            }
            // The scope changed: a subgraph's rings are built again within it.
            if (relight && alive() && this.atlas) { if (this.focus) this._refreshRing(); else this._retarget(); }
            if (!alive()) return;
            // A lit set with no focus is what the graph is about: the camera fits it.
            if (inPlace) { if (this.peek?.kept) this._takeKeptLook(); else if (!this.focus && !typed) this.home(); return; }

            if (!this.atlas) {
                const out = await this.data.load({ isAlive: alive, onBuilding: (pct) => this._note(buildingText(pct)) });
                if (!out || !alive()) return;
                if (out.failed) return this._failed();
                this._setAtlas(this._withTune(out.atlas));
            }
            const playing = this.app.audioPlayer?.isPlaying ? this._playingId() : null;
            // Collection opens on a look somewhere new each time (none docked in Tune); Discover keeps its recommendations home.
            // Rows selected in the table light their artists: nothing is picked for them.
            const open = this.rowsLit && !route?.focus ? { home: true } : openingFocus(route, { playingId: this.docked ? null : playing, openedOnce: this._openedOnce, discover: this.discover });
            this._openedOnce = true;
            // Discover opening with no selection centres on the playing track; Info stays as it is.
            if (open.redirect && !this.docked) { this._autoPick = open.redirect; return this._go({ focus: open.redirect }, { replace: true }); }
            const focusId = open.focus;
            if (!focusId) {
                const left = Boolean(this.focus) && !this.discover && !this.docked && !this.peek?.kept && !this.rowsLit;
                this._clearFocus();
                if (open.home) await this._loadHome(alive);
                // Leaving a pick goes back out to the map round it; a place come back to has its own camera (frameTo).
                if (left && alive()) this.home();
                const pick = alive() && this.discover ? this._takePick() : null;
                if (pick) this.layer.open(this.layer.find(pick));
                if (alive() && this.peek?.kept) this._takeKeptLook();
                else if (open.look && alive() && !this.peek && !this.discover) this.peekAt({ id: open.look }, { glide: true });
                if (alive()) this._startPendingViz();
                return;
            }
            const clicked = this.layer.clicked?.id === focusId ? this.layer.clicked : null;
            // The rings the map already knows draw now; the server's answer fills in the rest.
            const soon = this.discover || this.focus?.id === focusId || this.data.hasFocus?.(focusId) ? null : this.data.localFocus?.(focusId);
            if (soon) this._setFocus(soon);
            const payload = await this.data.focus(focusId, { isAlive: alive, mode: this.mode, ref: this.discover ? route?.ref : null, name: clicked?.name || null });
            if (!payload || !alive()) return;
            if (soon && this.focus?.payload?.soon && payload.focus?.id === focusId) this._fillFocus(payload); else this._setFocus(payload);
            // Another name of an artist you own (or its Discogs id): the address becomes the artist's own.
            const at = payload.focus?.id;
            if (at && at !== focusId && /^(artist|label):/.test(focusId) && !this.docked && this.route === route) {
                this.route = { ...route, focus: at, ref: undefined, ...NO_LINK };
                this.app._syncRoute?.({ focus: at, ref: undefined, ...NO_LINK }, { replace: true });
            }
            if (this.peek?.kept) this._takeKeptLook();
            // A release you don't own: the focus is what it hangs off; the release is selected.
            const pick = payload.select || this._takePick();
            if (pick) this.layer.open(this.layer.find(pick));
            this._startPendingViz();
        } catch (err) {
            if (!alive()) return;
            if (err?.status === 404 && route?.focus) {
                this._clearFocus();
                this._placed = true;
                const release = this.discover ? err.body?.release : null;
                if (release) this.app.panel?.show('release', { release: releaseFromNode(release) }, { focus: false });
                // A focus that names nothing here makes no Around token: the note alone says so.
                this.missingFocus = route.focus;
                this.app._repaintCollectionHeader?.();
                if (err.body?.limit === 'snapshot') return this._note('Not in the snapshot');
                return this._note(release ? 'Nothing in your library near this yet.' : 'Not in your library.');
            }
            this._note('Map unavailable.', VIEWER ? null : () => this.applyRoute(this.route));
        }
    }

    /**
     * The visualizer, asked for from the player (app.openVisualizer): it starts once the Collection
     * graph has its selection, now if it has one already. `onExit` runs when it is left.
     */
    visualize({ onExit = null } = {}) {
        this._vizPending = { onExit, at: Date.now() };
        if (this._active && this.atlas && this.focus) this._startPendingViz();
    }

    /** The row whose Show on map opened this map, once. */
    _takePick() { const id = this.discover ? this.app._discoverPick : null; if (id) this.app._discoverPick = null; return id || null; }

    _startPendingViz() {
        const pending = this._vizPending;
        if (!pending || !this._active || this.discover || this.viz.on) return;
        this._vizPending = null;
        // A request the graph never got to (a load that failed) is dropped, not started later.
        if (Date.now() - pending.at > 30000) return;
        this.viz.onExit = pending.onExit;
        this.viz.start();
    }

    /** Escape's first steps on a map: the open menu, Map settings, then a look (not while Info is open: it closes first). True when one went. */
    dismiss({ look = true } = {}) { return Boolean(this.linkCard?.close() || this._kindMenu()?.close({ restoreFocus: true }) || this.settings?.close() || (look && !this.discover && this.endPeek())); }

    handleEscape(e) {
        if (!this._active || e.key !== 'Escape' || e.defaultPrevented) return false;
        if (e.target?.closest?.('input,textarea,select,[contenteditable="true"]')) return false;
        if ([...document.querySelectorAll('.enrich-backdrop,.bte-root.bte-open,.tr-root.tr-open,[aria-modal="true"]')].some((el) => el.getClientRects().length)) return false;
        if (this.dismiss()) { e.preventDefault(); return true; }
        if (this.viz.on) { this.viz.stop(); e.preventDefault(); return true; }
        if (this.full) { this._setFull(false); e.preventDefault(); return true; }
        // With the right-hand slot, the first Esc already collapsed it (app.js); then the look ends, then the subgraph is left.
        if (!this.app.rightSlot && this.app.panel?.isOpen) { this.app.panel.close({ restoreFocus: false }); if (this.discover) this.endPeek(); e.preventDefault(); return true; }
        if (this.route?.focus) { this.cleared.clear(); e.preventDefault(); return true; }
        if (!this.gig && this.rowsLit) { this.setRows(null); this._retarget(); e.preventDefault(); return true; }
        return false;
    }

    // ---- state ----

    _setAtlas(atlas) {
        this.atlas = atlas;
        // A smaller map (e.g. a visitor snapshot) may lack every saved kind.
        const available = this._kinds();
        if (!this.gig && available.length && !available.some((key) => this.shows(key))) {
            this.show = { ...this.show, [available[0]]: true };
        }
        this._turned = Boolean(atlas.turned); // the frame every spot kept here is in
        this._syncRandom();
        const refK = this._refK();
        // A node's room where nodes make room: its room in the one layout (atlas-spread.js), at the zoom it is spread for.
        this._mapR = (i) => spreadRoom(atlas.nodes[i].weight, atlas.nodes[i].type, refK, this._layoutZoom || 1, this._spreadCfg());
        this._layouts = new Map(); this._layoutKey = null; this._layoutZoom = 1;
        this._homeLayout = Float32Array.from(atlas.nodes.flatMap((n) => [n.x, n.y]));
        this.settle = new Settle(atlas.nodes.length);
        this.apart = new ScreenApart(atlas.nodes.length);
        this.tug = new Tug(this.settle, (i) => this._roomR(i), { slack: this._slack() });
        // Drawn light to heavy, so the heaviest sit on top; named heaviest first.
        this._drawOrder = atlas.nodes.map((n) => n.i).sort((a, b) => (atlas.nodes[a].weight || 0) - (atlas.nodes[b].weight || 0) || a - b);
        this._byWeight = [...this._drawOrder].reverse();
        this._kindLit();
        this._kindMenu()?.sync(); // the kinds this map has
        this._colourNodes();
        this._syncLitNote();
        this.home(false);
        this._retarget(false);
        this._note(atlas.nodes.length ? null : 'Nothing on the map yet');
        this._readRecorded();
        this._loadRecent();
        this._loadListed();
        if (this.discover) this.layer.setNear(this.app.gigFits?.nearIds() || null);
        this.app._repaintCollectionHeader?.(); // the subgenre swatches
    }

    _failed() {
        if (VIEWER) { this._note('Map layout failed.'); return; }
        this._note('Map layout failed.', async () => {
            try { await fetch('/api/similarity/rebuild', { method: 'POST' }); } catch (_) { /* the retry below reports it */ }
            this.atlas = null;
            this.applyRoute(this.route);
        });
    }

    /** The selection clears: its arcs draw back in, everything returns to full strength, the camera stays. */
    _clearFocus() {
        const had = Boolean(this.focus);
        this._lowerLift();
        // A look outlives the subgraph (× leaves the subgraph only); Discover's peek goes with its selection.
        this.focus = null; this.hover = null; this.kbIndex = -1; this.ring = null; this._ringState = null; this._showLeft = null;
        if (this.discover) this.peek = null;
        this.layer.reset();
        if (had) this._retarget();
        this._note(null);
        this.layer.status(null);
        this._buildDom();
        this.bar.onClear();
        if (had && !this.discover && !this.docked && this._active) this.app._repaintCollectionHeader?.();
        // On a phone Info is the selection's sheet: it goes with the selection.
        if (had && PHONE && this._active) this.app.panel?.clear?.();
        this._tellPicked();
    }

    _setFocus(payload) {
        payload = this._tunedPayload(payload.base || payload);
        const atlas = this.atlas, f = payload.focus;
        this.homeGraph = null;
        const host = f.outside ? null : hostFor(f, payload, atlas);
        const clicked = this.layer.clicked?.id === f.id ? this.layer.clicked : null;
        const pos = f.outside ? outsideFocusPosition(atlas, { clicked, neighbours: payload.neighbours, previous: this.focus?.pos })
            : focusPosition(atlas, f, { neighbours: payload.neighbours, parent: host });
        const hood = this._hoodOf(payload), linkedIds = linkedIdsOf(payload);
        const previous = this.focus;
        this.rowsLit = null; this._rowsFit = false;
        if (previous && previous.id !== f.id) this._lowerLift();
        const startedAt = previous?.id === f.id ? previous.startedAt : performance.now();
        // A new subgraph ends the look (it became the subgraph, or another place's came back); Info, if it shows, follows the centre.
        // A look kept for the map (the table's, Back's) waits for it.
        if (previous?.id !== f.id && !this.peek?.kept && (previous || this.peek?.id === f.id)) { this.peek = null; clearTimeout(this._lookInfoTimer); }
        this.cleared?.focused(f.id);
        this.focus = { ...f, payload, pos, host, hood, linkedIds, startedAt, subgenre: this._compilationSubgenre(f, host, payload) };
        if (this.atlas?.tuned) this.tuner?.whyFocus();
        this.hover = null; this.kbIndex = -1;
        this.layer.apply(payload);
        // A new selection opens on Focus: it comes to the middle, everything round it on screen. The camera
        // handed over by the Collection | Discover toggle stays, and a double-click's close view wins.
        const moved = previous?.id !== f.id, close = moved && this._closeUpId === f.id;
        this._closeUpId = null;
        if (moved && pos && !this._keptCam) this._refit = close ? null : 'focus';
        this._refreshRing();
        this._noteFocus();
        this._syncLitNote();
        if (this._keptCam) this._keptCam = false;
        else if (close) this._ease(this._closeCamera(f.id, Math.max((this.motion.anim?.to || this.cam)?.k || 0, this.mapK * ATLAS.albumZoom)));
        this._placed = true;
        this._afterFocus(previous);
        this._tellPicked();
    }

    /**
     * The server's answer for a focus drawn from the atlas alone (`soon`): its reasons, what it links
     * to and what it holds. Nothing moves unless that changes the rings or adds nodes to them.
     */
    _fillFocus(answer) {
        const atlas = this.atlas, f = this.focus, payload = this._tunedPayload(answer.base || answer);
        const host = hostFor(f, payload, atlas);
        Object.assign(f, { payload, host, hood: this._hoodOf(payload), linkedIds: linkedIdsOf(payload), pos: focusPosition(atlas, f, { neighbours: payload.neighbours, parent: host }), subgenre: this._compilationSubgenre(f, host, payload) });
        if (atlas.tuned) this.tuner?.whyFocus();
        this.layer.apply(payload);
        const was = this.ring?.set, ring = this._ringNow();
        const same = was && ring.set.size === was.size && [...ring.set].every((i) => was.has(i));
        const grows = [...this._heldIndices()].some((i) => !this._near?.set.has(i)); // on the map or not, they gather about it
        if (!same || grows) this._refreshRing();
        else {
            this.ring = ring; // the same marks, now with why each is there
            this._keep = this._keepIds(); this._labels = null; this._domPending = true;
            this.bar.render();
            if (this._albumRoom) this._makeRoom(); // its album dots are here now
        }
        // The answer may be that there is nothing to draw: the line says so now.
        this._noteFocus();
        this._dirty();
    }

    /** A focus's neighbours on the map, by id, with what it links to. */
    _hoodOf(payload) {
        const atlas = this.atlas, neighbours = payload.neighbours || [];
        const hood = new Map(neighbours.filter((n) => atlas.byId.has(n.id)).map((n) => [n.id, n]));
        for (const id of payload.linkedIds || []) if (!hood.has(id) && atlas.byId.has(id)) hood.set(id, { id, score: null, linked: 1, reasons: [] });
        return hood;
    }

    // ---- Tune (tuner.js) ----

    /** The atlas to show for the one just loaded: the tuner's preview over it, if one is on. */
    _withTune(saved) {
        this.savedAtlas = saved;
        return (this.tunable && this.tuner?.atlasFor(saved)) || saved;
    }

    /**
     * The tuner's preview (an atlas from previewAtlas), or null for the saved map: the links swap
     * and every moved node takes one ease; the selection, its rings and the camera stay.
     */
    tunePreview(atlas) {
        if (!this._active || !this.tunable || !this.savedAtlas || !this.atlas) return;
        const next = atlas || this.savedAtlas;
        if (next !== this.atlas) this._swapAtlas(next);
    }

    /**
     * Tune's Neighborhood and Display on the map: `v` (view-settings.js) while they are tried on the docked
     * map, null for what is saved. Rendering and the starting choices only: the camera, the selection and
     * the layout stay, and no session choice is written.
     */
    applyView(v) {
        const saved = this.app?._savedView || VIEW_DEFAULTS, { neighborhood: n, display: d } = v || saved, was = startingLayers();
        const linked = was.places !== n.places || was.layers.join() !== n.layers.join(), step = v ? d.density : readDensity();
        const more = this._drawsMore(step);
        setStartingLayers(n);
        this.density = step;
        this.webInk = d.links / 100; this.nameLevel = d.names;
        this._labels = null; this._domPending = true;
        if ((linked || more) && this._active && this.focus) this._refreshRing(); else this._dirty();
    }

    /** Does Density step `step` draw another number of a pick's connections than the one now? */
    _drawsMore(step) { return drawnPlaces(STEPS[0], step) !== drawnPlaces(STEPS[0], this.density); }

    /** Map settings' Density, kept for the tab: the same relationship round a pick, more or less of it. */
    _setDensity(n) {
        const step = writeDensity(n), more = this._drawsMore(step);
        this.density = step;
        this._labels = null; this._domPending = true;
        if (more && this.focus) this._refreshRing(); else this._dirty();
    }

    /** Tune kept `view`: it is what a new exploration and this tab's density start from. */
    viewSaved(view, patch) {
        if (this.app) this.app._savedView = view;
        setStartingDensity(view.display.density);
        if (patch?.display?.density) forgetDensity();
        if (!this.docked) this.applyView(null);
    }

    /** How many places the selection has under each of `views`, from the connections read so far; null with none selected. */
    connectionsUnder(views) {
        const f = this.focus;
        if (!f || f.outside || f.payload?.soon || !this.savedAtlas) return null;
        const { kept } = this.explored(), eligible = this._eligible;
        if (!kept || !eligible) return null;
        const held = idsHeldBy(eligible);
        return views.map(({ neighborhood: n }) => chooseMembers({ evidence: kept.evidence, eligible: (id) => held.has(id), layers: oneLayer(n.layers), limits: Object.fromEntries(GROUPS.map((g) => [g, n.places])) }).members.length);
    }

    /** The map as the server serves it now, eased into if it changed (after Keep); the selection stays. Resolves the atlas. */
    async reloadSaved() {
        const out = await this.data.load({ isAlive: () => true });
        if (!out?.atlas) return null;
        if (out.atlas !== this.savedAtlas && this.tunable) {
            const next = this._withTune(out.atlas);
            if (this._active && this.atlas) this._swapAtlas(next);
        }
        return out.atlas;
    }

    /**
     * Another atlas over the same map (a preview, or the saved one back): an ease, not a fresh map.
     * One over other nodes (a stale render's) opens as a new map, without the ease; the selection stays.
     */
    _swapAtlas(next) {
        const same = this.atlas && this.settle && next.nodes.length === this.atlas.nodes.length && next.nodes.every((n, i) => n.id === this.atlas.nodes[i].id);
        const f = this.focus, keep = f && !f.outside;
        if (!same) {
            if (keep) this.ring = null; // its indices are the old map's
            this._setAtlas(next);
            if (!keep) return;
        } else {
            this.atlas = next;
            this._syncRandom();
        }
        if (keep) {
            const payload = this._tunedPayload(f.payload.base || f.payload);
            f.payload = payload;
            f.hood = this._hoodOf(payload);
            if (next.tuned) this.tuner?.whyFocus();
            f.pos = focusPosition(next, f, { neighbours: payload.neighbours, parent: f.host });
            if (same) this._refreshRing();
            else { this.ring = this._ringNow(); this._retarget(false); this.bar.render(); }
        } else this._retarget();
        this._syncLitNote();
    }

    /**
     * A focus payload under the preview: its neighbours the preview's ranking (reasons and links
     * kept where the saved list has the same neighbour), `base` the server's. Else as given.
     */
    _tunedPayload(base) {
        const t = this.atlas?.tuned, f = base?.focus;
        const node = t && f && !f.outside ? this.atlas.byId.get(f.id) : null;
        if (!node) return base;
        const prior = new Map((base.neighbours || []).map((n) => [n.id, n])), neighbours = [];
        for (let r = 0; r < t.topCount[node.i]; r++) {
            const m = this.atlas.nodes[t.top[node.i * t.k + r]], was = prior.get(m.id);
            neighbours.push({ id: m.id, type: m.type, name: m.name, score: Math.round(t.topScore[node.i * t.k + r] * 1000) / 1000, linked: was?.linked ?? 0, reasons: was?.reasons ?? [] });
        }
        const groups = base.evidence?.groups;
        if (!groups) return { ...base, neighbours, base };
        // The recorded reasons stay the library's; Similar follows the preview.
        const alike = groupEvidence({ neighbours, linked: new Set(base.linkedIds || []), head: (id) => this.atlas.byId.get(id) || null }).alike;
        return { ...base, neighbours, base, evidence: { ...base.evidence, counts: undefined, groups: withAlike(groups, alike) } };
    }

    _afterFocus(previous) {
        const f = this.focus, panel = this.app.panel;
        this.layer.picked = null;
        // The Around pill names the subgraph (app/header.js).
        if (!this.discover && !this.docked) this.app._repaintCollectionHeader?.();
        const auto = this._autoPick === f.id;
        this._autoPick = null;
        // In Discover, the Discover tab keeps the side panel: Info fills when it is asked for.
        const slot = this.app.rightSlot, listing = this.discover && slot?.shows('discover');
        // On a phone every selection fills Info behind its closed drawer, so a swipe has it at once.
        const open = PHONE && slot ? !listing : panelOnSelect({
            auto, listing, want: this.wantPanel,
            infoShowing: slot ? slot.shows('details') : true, panelOpen: panel?.isOpen, panelKind: panel?.kind,
        });
        this.wantPanel = false;
        if (open) this._openPanel(f, previous);
        this.bar.onFocus(previous);
        // Opened by its address, one you don't own is named only now: Back and the trail say it too.
        if (f.outside && !this.docked && this.app._route?.focus === f.id) { this.app._describePlace?.(); this.app._repaintCollectionHeader?.(); }
        // A selection made to be read (a name tapped elsewhere, a page's address) raises Info.
        const rise = this._rise;
        this._rise = null;
        if (rise?.id === f.id && Date.now() - rise.at < RISE_MS) slot?.open?.('details', { raise: true, to: rise.full ? 'full' : null });
        if (canEdit()) this.app.discogsQueue?.focus?.({ focus: [f.id, ...(this.discover ? this.layer.discogs?.missing || [] : [])], visible: this.discover ? this.layer.visibleReleases() : [], near: this.neighbourIds.slice(0, 20) });
        this._dirty();
    }

    /**
     * Info on `f`, Why near `previous`. A name followed in Info is a look (in Discover it moves the
     * selection, or while a peek is open peeks at it); on a look (`peek`) Info's Focus here makes it the subgraph.
     */
    _openPanel(f, previous = null, { peek = false } = {}) {
        const panel = this.app.panel;
        if (!panel) return;
        const context = previous && previous.id !== f.id ? { id: previous.id, type: previous.type, name: previous.name } : null;
        // A name followed in Info: on Collection's map a look at it; in Discover a step, or a peek while one is open.
        const onFocusEntity = (e) => (this.discover ? this.focusOn(e.id) : this.peekAt(e));
        const onFocusHere = peek ? () => this.stepToPeek() : null;
        if (f.outside) return this.layer.open(this.layer.focusNode);
        if (f.type === 'track') {
            const track = this._track(f.id.replace(/^track:/, ''));
            if (track) panel.open(track, null, { focus: false, context, onFocusEntity, onFocusHere });
            return;
        }
        if (PANEL_TYPES.has(f.type)) panel.openEntity({ id: f.id, type: f.type, name: f.name }, { context, focus: false, onFocusEntity, onFocusHere });
    }

    /** Info rises on `id` (a phone): now when it is the selection, else once it becomes it (`full`: to full). */
    riseOn(id, { full = false } = {}) {
        if (!id) return;
        if (this._active && (this.focus?.id === id || (!this.discover && this.peek?.id === id && !this.peek.kept))) {
            this._rise = null;
            this.showInfo();
            if (full) this.app.rightSlot?.open?.('details', { to: 'full' });
            return;
        }
        this._rise = { id, full, at: Date.now() };
    }

    /** A thing named off the map's own Info (a phone): the map looks at it and Info rises on it. */
    selectAndShow(node, { full = false } = {}) {
        if (!this._active || !node?.id) return;
        if (this.discover) {
            if (this.atlas && !this.atlas.byId.has(node.id)) { this.peekAt(node); if (full) this.app.rightSlot?.open?.('details', { to: 'full' }); return; }
            this.riseOn(node.id, { full });
            if (this.focus?.id !== node.id) this.focusOn(node.id);
            return;
        }
        this.peekAt(node, { info: true });
        this.app.rightSlot?.open?.('details', { raise: true, to: full ? 'full' : null });
    }

    /** Info on what the card shows (the look, else the subgraph's centre), or back to it from a name followed there. */
    showInfo() {
        const panel = this.app.panel, shown = this.discover ? this.focus : this.peek || this.focus;
        if (!this._active || !panel) return;
        // An outside release picked on Discover's map: Info is on it.
        const release = this.discover && this.layer.picked;
        if (release) { this.layer.open(release); this.app.rightSlot?.open?.('details', { raise: true }); return; }
        if (!shown) return;
        if (this.discover && this.peek) { this.peek = null; this._settled(); }
        this.app.rightSlot?.open?.('details', { raise: true });
        if (panel.isOpen && panel.current?.id === shown.id && (panel.history?.length || 1) === 1) return;
        if (shown === this.peek) this._openPanel(shown, this.focus, { peek: true }); else this._openPanel(shown);
    }

    /** Info came into view: show the peeked node or the current focus there, unless it already does. */
    refreshPanel() {
        const panel = this.app.panel, shown = this.peek || this.focus;
        if (!this._active || !shown || !panel || panel.current?.id === shown.id) return;
        this._openPanel(shown, this.peek ? this.focus : null, { peek: Boolean(this.peek) });
    }

    /** Is Info showing (the slot's Info tab, or the panel where there is no slot)? */
    _infoShowing() {
        const slot = this.app.rightSlot;
        return Boolean(slot ? (slot.reads ? slot.reads('details') : slot.shows?.('details')) : this.app.panel?.isOpen);
    }

    /**
     * A look at `node` ({ id, type?, name?, host? }): its ring and name, the card and, while Info
     * shows, Info; the subgraph, the address, the table, the queue and the dim stay. `glide`:
     * the camera centres it at the current zoom when it is out of view (a look made off the map's
     * own click). `info`: Info opens on it. `soon`: Info follows after the double-click time (a
     * click). `quiet`: put back as it was (a double-click), Info untouched. In Discover, a peek.
     */
    peekAt(node, { info = false, glide = true, soon = false, quiet = false } = {}) {
        if (!this._active || !node?.id) return;
        if (this.discover) { if (info) this.riseOn(node.id); return node.id === this.focus?.id ? this.showInfo() : this.focusOn(node.id); }
        if (node.id === this.focus?.id) { this.endPeek({ quiet }); if (info) this.showInfo(); return; }
        const look = this._lookOf(node);
        if (!look) return;
        clearTimeout(this._lookInfoTimer);
        const same = this.peek?.id === look.id;
        this.peek = look;
        this._lookDrawn();
        this.bar.render();
        if (glide && !same) this._glideToLook();
        if (quiet) return;
        if (info) { this.app.rightSlot?.open?.('details', { raise: true }); this._openPanel(look, this.focus, { peek: true }); return; }
        if (!this._infoShowing() || this.app.panel?.current?.id === look.id) return;
        const fill = () => { if (this._active && this.peek?.id === look.id && this._infoShowing()) this._openPanel(look, this.focus, { peek: true }); };
        if (soon) this._lookInfoTimer = setTimeout(fill, ATLAS.dblClickMs); else fill();
    }

    /**
     * A look made off the map, or kept with a place (place-state.js): drawn now while the map is up,
     * else kept until it is (`kept`). Null ends it.
     */
    setLook(node) {
        if (this.discover && this._active) return;
        if (!node?.id) { if (this._active) this.endPeek({ quiet: true }); else this.peek = null; return; }
        if (this._active && this.atlas) { this.peekAt(node, { glide: true, quiet: true }); return; }
        this.peek = { id: node.id, type: node.type || null, name: node.name || '', host: node.host || null, kept: true };
    }

    /** The kept look, now that the map has its atlas. */
    _takeKeptLook() {
        const p = this.peek;
        this.peek = null;
        if (p?.id && p.id !== this.focus?.id) this.peekAt({ id: p.id, type: p.type || undefined, name: p.name || undefined, host: p.host }, { glide: true, quiet: true });
        else this.bar.render();
    }

    /** The look ends (Esc, empty ground, the centre clicked): its ring goes; Info, if it shows, goes back to the centre. True when there was one. */
    endPeek({ quiet = false } = {}) {
        clearTimeout(this._lookInfoTimer);
        if (!this.peek) return false;
        this.peek = null;
        this._lookDrawn();
        this.bar.render();
        if (!quiet && !this.discover && this.focus && this._infoShowing() && this.app.panel?.current?.id !== this.focus.id) this._openPanel(this.focus);
        return true;
    }

    /** A look's full shape: its kind and name from the atlas or the track list, and the node that holds one with no mark of its own. */
    _lookOf(node) {
        const atlas = this.atlas, own = atlas?.byId.get(node.id);
        const track = !own && String(node.id).startsWith('track:') ? this._track(String(node.id).slice(6)) : null;
        const type = node.type || own?.type || (track ? 'track' : String(node.id).split(':')[0]);
        const name = node.name || own?.name || track?.title || '';
        if (!type || !name) return null;
        let host = null;
        if (!own && atlas) {
            const has = (id) => atlas.byId.has(id);
            host = (node.host && has(node.host) ? node.host : null)
                || (type === 'album' ? albumArtistId(node.id, has) : null)
                || (type === 'track' ? artistNodeIds((track || this._track(String(node.id).slice(6)))?.artist).find(has) || null : null);
        }
        return { id: node.id, type, name, host };
    }

    _tellPicked() {
        if (this.discover || this.docked) return;
        const id = this._active && (this.peek || this.focus)?.id;
        this.app?.gigPanel?.setPicked?.(id && id.startsWith('track:') ? id.slice(6) : null);
    }

    /** The look changed: names and targets follow. */
    _lookDrawn() {
        const i = this._lookIndex(), s = this.settle;
        const missing = i != null && s && !s.want[i];
        if (missing || this._lookGrown) { this._lookGrown = missing ? i : null; this._retarget(); }
        else this._settled();
        this._showTip(this.hover);
        this._tellPicked();
    }

    /** A look made off the map's own click: the camera centres it at the current zoom, only when it is out of view. */
    _glideToLook() {
        const i = this._lookIndex(), s = this.settle, cam = this.motion.anim?.to || this.cam;
        if (i == null || !cam || !this.atlas) return;
        const node = this.atlas.nodes[i], at = s?.live[i] ? { x: s.lx[i], y: s.ly[i] } : { x: node.x, y: node.y };
        const p = toScreen(cam, this.W, this.H, at.x, at.y), inset = this._panelInset(), pad = 24;
        if (p.x > pad && p.y > pad && p.x < this.W - inset.right - pad && p.y < this.H - inset.bottom - pad) return;
        this._refit = null;
        this._ease(this._clampCam(shiftForPanel({ ...cam, cx: at.x, cy: at.y }, inset)));
    }

    /** A new selection off screen: the camera glides to centre it at the zoom it has (clear of Info on a phone). On screen, nothing moves. */
    _glideToSelection() {
        const f = this.focus, cam = this.motion.anim?.to || this.cam;
        const at = f && this._nodeSpot(f.id);
        if (!at || !cam || !this.atlas) return;
        const p = toScreen(cam, this.W, this.H, at.x, at.y), inset = this._panelInset(), pad = 24;
        if (p.x > pad && p.y > ATLAS.fitInsetTop && p.x < this.W - inset.right - pad && p.y < this.H - inset.bottom - pad) return;
        this._refit = null;
        this._ease(this._clampCam(shiftForPanel({ ...cam, cx: at.x, cy: at.y }, inset)));
    }

    /** Discover: a peek at a node beside the selection, Info showing it; it ends when Info closes. */
    /** Focus here, or Enter: the look becomes the subgraph, a step on the trail. */
    stepToPeek() {
        const p = this.peek;
        if (!this._active || !p) return false;
        if (p.id !== this.focus?.id) this.bar.markStep(this.focus?.id);
        clearTimeout(this._lookInfoTimer);
        this.peek = null;
        this.focusOn(p.id);
        return true;
    }

    /** Select a node: the URL updates; Info follows only if it is showing. */
    focusOn(id) {
        return this._go({ focus: id });
    }

    /** Info's Map button on a map: a look at the thing (in Discover it becomes the selection); the centre again, the camera glides back to it. */
    showOnMap(id) {
        // An upright phone's drawer covers the map: it closes to show it.
        const slot = this.app.rightSlot;
        if (PHONE && slot && !slot.atLine && !this._panelInset().right) slot.collapse?.({ restoreFocus: false });
        if (this.discover) {
            if (this.peek?.id === id) return this.stepToPeek();
            if (this.focus?.id !== id) return this.focusOn(id);
        } else if (this.focus?.id !== id) { this.peekAt({ id }, { glide: true }); return true; }
        this._follow();
        return true;
    }

    /** A step back on the trail is Back: to the nearest earlier step that is that selection on
     *  this graph. With no such step in the record it selects, as a jump does. */
    stepBack(id) {
        const places = this.app._places;
        const n = places ? trailStepsBack(places, this.app._route, id) : 0;
        if (n) return places.go(-n);
        return this.focusOn(id);
    }

    /** A fresh Random pick (coreFocus), or null. */
    randomId(random = Math.random) {
        const not = this.peek?.id || this.focus?.id || null;
        if (this.discover) return coreFocus(this.atlas, random, not, this.lit, this.show);
        // Any other result of the kind picked that the filter lets through, near the centre or not.
        const { input } = this.explored(), kind = this.picked();
        const { marks } = marksOf(wholeResult({ ...input, kind, snapshot: null }), (id) => Boolean(this.atlas?.byId.has(id)));
        return marks.size ? coreFocus(this.atlas, random, not, marks, null, new Set([kind])) : null;
    }

    /** Random: a fresh pick becomes the centre, its subgraph round it. */
    randomFocus() {
        const id = this.randomId();
        if (!id) return;
        this.focusOn(id);
    }

    /** Random is greyed while Show leaves it nothing to pick. */
    _syncRandom() {
        const random = this.el?.('atlasRandom');
        if (!random) return;
        const none = !this.atlas || !this.randomId(() => 0);
        random.disabled = none;
        random.title = none ? 'Random: nothing else matches' : 'Random';
    }

    /** What every graph route keeps: ☆, the filter and which connections are on. A new centre starts with the first places of each. */
    _kept() { return { ...(this.route?.filterScope ? { filterScope: this.route.filterScope } : {}), fav: this.route?.fav || undefined, filter: this.app.filterEngine?.state, layers: this.route?.layers }; }

    /** Navigate within this graph: `patch` is the focus (none clears it). */
    _go(patch, opts) {
        if (this.gig && patch?.focus) return this.app.navigate({ view: 'collection', graph: true, focus: patch.focus }, opts);
        if (this.docked) return undefined;
        return this.app.navigate({ view: this._view(), ...(this.discover ? {} : { graph: true }), ...this._kept(), ...patch }, opts);
    }

    // ---- lit nodes ----

    /** Read ☆ and the filter into the lit set, and draw the header (☆, the Filter band). */
    /**
     * The set: the view's tracks and which of them ☆ (`favorites`), the filter and the view's
     * narrowing let through (`passing`, null for all). What the map lights, the table lists and
     * a walk plays from. Null when `alive` went false or there is no filter yet.
     */
    async _setPool(alive = () => true) {
        const app = this.app, engine = app.filterEngine;
        if ((!engine && !this.gig) || !app._allTracks) return null;
        // Collection's rows: stashed tracks light nothing, but under the pinned Stashed filter.
        const all = await app._allTracks();
        if (!alive()) return null;
        if (this.gig) {
            const eligible = all.filter(t => this.gig.ids.has(String(t.id)));
            return { all, tracks: all, eligible, passing: new Set(eligible.map(t => String(t.id))), failed: false };
        }
        // Collection's map: Show › New narrows its tracks (shownTracks), and what they light below.
        const tracks = this.discover ? withoutStashed(all) : shownTracks(all, { includeStashed: !!app._stashedOnly?.() });
        await app._prepareRulesPass?.();
        let favorites = null, failed = false;
        if (app._favOnly?.()) {
            // A failed read is never "Nothing matches": ☆ lights nothing until it is read.
            try { favorites = (await app.integrationManager.database.listMarks(app._favRoute())) || []; } catch (_) { failed = true; }
        }
        if (!alive()) return null;
        // What passes ☆ and the filter, track by track, as the tables have it: a node shows while one of its tracks does.
        const isFav = favorites ? favoriteTrackFilter(favorites) : null;
        const starred = isFav ? tracks.filter((t) => isFav(t)) : tracks;
        let eligible = starred;
        if (engine.hasActiveFilters()) eligible = engine.applyFilters(eligible);
        if (!this.discover && this.route?.view === 'collection') eligible = app._healthTracks?.(eligible, tracks) || eligible;
        const passing = isFav || eligible !== tracks || this._narrowKey() ? new Set(eligible.map((t) => String(t.id))) : null;
        return { all, tracks, starred, eligible, passing, failed };
    }

    async _syncLit(alive = () => this._active) {
        const app = this.app, engine = app.filterEngine;
        const pool = await this._setPool(alive);
        if (!pool) return;
        const { all, tracks, starred = tracks, eligible, passing, failed } = pool;
        this._newIds = this._newNodes(all);
        // On a phone and in the viewer, Artists, Labels and Tags light only their own kind (once the atlas
        // is here); the Mac has one map for Collection, lit by the filter and ☆ alone. ☆ lights every favorite.
        this._litBase = failed ? null : litSet({ tracks, passing });
        this._eligible = failed ? [] : eligible;
        this._library = all;
        this._kindLit();
        this._litFailed = failed;
        // The merged tracks (one per song, duplicates folded in), as the table shows them: what nodes play and act on.
        this._tracks = tracks;
        this._syncShuffle(tracks, passing, failed);
        this._readFavorites();
        if (this.gig && this.peek && !this.lit?.has(this.peek.id)) this.endPeek({ quiet: true });
        if (!this.gig) app._renderCollectionHeader?.(this._view(), { ...this._counted(starred), options: engine.getNarrowedOptions(starred) });
        this._syncLitNote();
        this._redraw();
        this.bar.render();
    }

    /** Emphasize favorites (☆ on the line, Map settings): on or off for this browser, apart from the ☆ filter. */
    _setFavoritesOut(on) { this._favoritesOut = writeFavoritesOut(on); this.settings?.sync(); this._syncFavoritesOut(); return this._readFavorites(); }

    /** ☆ among the map's tools is the same switch. */
    _syncFavoritesOut() { this.el?.('atlasFavorites')?.setAttribute('aria-pressed', String(Boolean(this._favoritesOut ??= readFavoritesOut()))); }

    /** What ☆ holds, while favorites are emphasized; their marks then take the stronger shade (_inkFavorites). A failed read emphasizes nothing. */
    async _readFavorites() {
        const read = this._favoritesRead = {}; // the latest reading alone is used
        let marks = null;
        if (this._favoritesOut ??= readFavoritesOut()) {
            try { marks = await this.app.integrationManager?.database?.listMarks?.(true); } catch (_) { /* none, until it is read again */ }
        }
        if (this._favoritesRead !== read || !this._active || (!marks && !this._favorites)) return;
        this._favorites = marks || null;
        this._inkFavorites();
        this._dirty();
    }

    /**
     * The header's count, as the table's: ☆ narrows the total, the filter and search
     * narrow within it, and what is left is the tracks the graph lights. A count, not
     * rows: the Gigs foot line reads none from a graph.
     * Discover keeps the subtitle blank; the band's foot still counts the lit tracks (`bandCount`).
     */
    _counted(tracks) {
        const count = this._litTracks?.length || 0;
        if (this.discover) return { allTracks: tracks, subtitle: '', bandCount: count, ...(this.app._discoverHeader?.() || {}) };
        return { allTracks: tracks, ...this.counted() };
    }

    /** What the header counts: the results, and the tracks they come to. Nothing when Favorites could not be read. */
    counted() {
        if (this._litFailed) return { count: null, result: null, subtitle: '' };
        const { result } = this.explored();
        return { count: result.tracks.length, result };
    }

    /** The tracks drawn as rings (atlas-draw.js): New in Collection, whatever Show › New picks. Collection's map only. */
    _newNodes(all) {
        if (this.discover || !hasNew()) return null;
        if (this._newMemo?.all !== all) this._newMemo = { all, ids: newNodeIds(withoutStashed(all)) };
        return this._newMemo.ids;
    }

    /** The nodes with nothing that can be played here (unplayable.js), or null for none: a song, and an artist, album, label or tag all of whose songs are. */
    _lostNodes() {
        const tracks = this.app._tracksCache, version = lostVersion(), memo = this._lostMemo;
        if (!supports('playback') || !tracks?.length) return null;
        if (memo?.tracks !== tracks || memo.version !== version) {
            const lost = new Set(), plays = new Set();
            for (const t of tracks) for (const id of trackNodeIds(t)) (isLocalPlayable(t) ? plays : lost).add(id);
            for (const id of plays) lost.delete(id);
            this._lostMemo = { tracks, version, ids: lost.size ? lost : null };
        }
        return this._lostMemo.ids;
    }

    /** Show › New's Hide or Only on Collection's map (not under Stashed), for the relight key; '' for All. */
    _narrowKey() {
        if (this.gig || this.discover || this.app._stashedOnly?.()) return '';
        const choice = newChoice();
        return choice === 'all' ? '' : choice;
    }

    /** What a node plays and acts on, and what the header counts: the lit tracks, playable or not. */
    _syncShuffle(tracks, passing, failed) {
        this._litTracks = failed ? [] : shufflePool({ tracks, passing });
    }

    /** A node plays as a table row does: its lit tracks, or a track through the lit ones, in table order. */
    async playNode(node) {
        if (VIEWER || !node?.id) return false;
        const app = this.app;
        const { start, queue } = nodeQueue({
            node, lit: this._litTracks || [], tracks: this._tracks || [], playable: isLocalPlayable,
            order: (list) => (app._sortLikeTable ? app._sortLikeTable(list) : list),
        });
        if (!start) return false;
        const name = node.name || (node.type === 'track' ? start.title : '') || 'Map';
        return app.playLocalTrack(start, queue, focusPlayContext({ ...node, name }));
    }

    /**
     * The selection's live neighbourhood (neighbourhood.js): its name, the node ids it shows
     * and the ids of the tracks they hold. Null with no owned selection on screen.
     */
    neighbourhood() {
        const f = this.focus;
        if (!this._active || !f?.payload || f.outside || !this.atlas) return null;
        const { result } = this.explored(), memo = this._hoodMemo;
        if (memo?.result === result) return memo.value;
        const value = { name: f.name || '', nodeIds: new Set([f.id, f.host, ...result.members.map((m) => m.id)].filter(Boolean)), trackIds: result.trackIds };
        this._hoodMemo = { result, value };
        return value;
    }

    /** ⤨ on the selection's card and its `s`: the walk from `node` (walk-from.js). */
    walk(node) { return walkFrom(this.app, node); }

    /** Play the subgraph round `node` (play-around.js): a double-click on the Mac. */
    playRound(node) { return playAround(this.app, this, node); }

    /** The atlas a walk steps over: the map's, loaded if the map was never opened. */
    async walkAtlas() {
        if (this.atlas) return this.atlas;
        const out = await this.data.load({ isAlive: () => true }).catch(() => null);
        return out?.atlas && !out.failed ? out.atlas : null;
    }

    /**
     * The tracks a walk may play: the set the map lights and the table lists (☆, the filter and
     * what the view narrows by), playable and not stashed. The map's own while it is up and lit;
     * else worked out as _syncLit works it out. Discover's map walks the whole collection.
     */
    async walkPool() {
        const playable = (t) => isLocalPlayable(t) && !isStashedTrack(t);
        if (this.discover) return withoutStashed(await this.app._allTracks()).filter(playable);
        if (this._active && this._litTracks && this._tracks) return this._litTracks.filter(playable);
        const pool = await this._setPool();
        if (!pool || pool.failed) return [];
        return shufflePool({ tracks: pool.tracks, passing: pool.passing, playable });
    }

    /** A walk started: the map follows its music (its look moves with each track) until it is touched. */
    walkStarted() {
        if (this.discover) return;
        this.withMusic = true;
        this._walkFollow = true;
        if (!this._active) return;
        const id = this._playingId();
        if (id && id !== this.focus?.id) this.peekAt({ id }, { glide: true, quiet: true });
    }

    // ---- the mirror (graph-mirror.js) ----

    /** A node's map colour, for its rows marked in the table; null off the map. */
    nodeColour(id) {
        const n = this.atlas?.byId.get(id) || (this.focus?.id === id && this.focus.host ? this.atlas?.byId.get(this.focus.host) : null)
            || (this.peek?.id === id && this.peek.host ? this.atlas?.byId.get(this.peek.host) : null);
        return (n && this.fills?.[n.i]) || null;
    }

    /** Rows from the table, none of them on screen: the camera centres on them (or the first), keeping its zoom. */
    _glideToRows() {
        const cam = this.motion.anim?.to || this.cam;
        const spots = [...(this.rowsLit || [])].map((id) => this._nodeSpot(id)).filter(Boolean);
        if (!cam || !spots.length) return;
        const inset = this._panelInset();
        const seen = (c) => spots.some((at) => { const p = toScreen(c, this.W, this.H, at.x, at.y); return p.x > 0 && p.y > 0 && p.x < this.W - inset.right && p.y < this.H - inset.bottom; });
        if (seen(cam)) return;
        const at = (cx, cy) => this._clampCam(shiftForPanel({ ...cam, cx, cy }, inset));
        // Their middle, or the first when they lie too far apart for the middle to show any.
        const mid = at(spots.reduce((a, p) => a + p.x, 0) / spots.length, spots.reduce((a, p) => a + p.y, 0) / spots.length);
        this._ease(seen(mid) ? mid : at(spots[0].x, spots[0].y));
    }

    /** Rows selected in the table light these nodes (their tracks) until the map's own selection moves. */
    setRows(ids) {
        this.rowsLit = ids?.size ? ids : null;
        this._rowsFit = Boolean(this.rowsLit);
    }

    /** Keyboard focus to a node's name on the map, else the selection bar's name, once it is drawn. */
    keyFocus(id, tries = 12) {
        if (!this._active || !id) return;
        const hit = [...(this.host?.querySelectorAll('.atlas-hit') || [])].find((b) => b.dataset.id === id)
            || null;
        if (hit) { hit.focus({ preventScroll: true }); return; }
        if (tries > 0) setTimeout(() => this.keyFocus(id, tries - 1), 50);
    }


    /** The node a hit plays: an album or track dot, the playing ring's track, or the node. */
    _hitNode(hit) {
        if (!hit) return null;
        if (hit.kind === 'album') return hit.album?.outside ? null : hit.album;
        if (hit.kind === 'ring') return hit.id ? { id: hit.id, type: 'track' } : null;
        return hit.kind === 'node' ? hit : null;
    }

    /** What the row keys and the row menu act on: the focused name, else the hovered node, else the look, else the subgraph's centre. */
    actionTarget() {
        // The viewer acts on nothing.
        if (VIEWER || !this._active || !this.atlas) return null;
        const b = this._keyFocus();
        let node = null;
        if (b && !b.dataset.outside) node = this._lastView?.byId.get(b.dataset.id) || null;
        const look = this.peek && !this.discover ? this._lastView?.byId.get(this.peek.id) || this.peek : null;
        node ||= this._hitNode(this.hover) || look || (this.focus?.outside ? null : this.focus);
        if (!node?.id) return null;
        const ids = nodeTracks({ node, lit: this._litTracks || [], tracks: this._tracks || [] }).map((t) => String(t.id));
        return { node, ids };
    }

    _kindLit() {
        this.lit = this._litBase;
        this._litIsDefault = !this._litBase;
        this.scopeRev = (this.scopeRev || 0) + 1;
    }

    /**
     * Collection's scope: the node ids ☆, the filter and search keep (a node is in scope when one
     * of its tracks matches), or null when they keep everything. Nothing else is drawn; Discover
     * keeps its own dim.
     */
    scope() { return this.lit && !this._litIsDefault && !this.discover ? this.lit : null; }

    /** "Nothing matches" beside the graph's controls, when ☆ and the filter light no node. */
    _syncLitNote() {
        const el = this.el?.('atlasLit');
        if (!el) return;
        const none = nothingLit(this.lit, this.atlas);
        // A focus with no lit neighbour stays bright on its own.
        const alone = !none && Boolean(this.lit && this.focus?.hood.size) && ![...this.focus.hood.keys()].some((id) => this.lit.has(id));
        const off = this._litFailed || none || alone ? 0 : this._offScreen();
        el.textContent = this._litFailed ? 'Favorites unavailable' : alone ? 'Nothing matches near this.' : none ? 'Nothing matches' : `${off.toLocaleString()} more off screen`;
        el.hidden = !(this._litFailed || none || alone || off);
    }

    /** The focus, what holds it, and its neighbourhood: drawn as ever, lit or not. */
    _inFocus(id) {
        const f = this.focus;
        return Boolean(f) && (id === f.id || id === f.host || f.hood.has(id));
    }

    // ---- Discover ----

    /** Search marks the centre in its list. */
    _syncSwitch(route) {
        this.app.goList?.markActive(route?.focus || null);
        // One map serves Collection and Favorites on a phone: Charts is Collection's alone.
        const charts = this.el?.('atlasTable')?.querySelector('[data-view-switch="charts"]');
        if (charts) charts.hidden = !hasCharts(route);
    }

    /**
     * No focus: Collection is the whole map, even, nothing picked out; Discover keeps its
     * recommendations home (recent favorites and the music round them you don't own).
     */
    async _loadHome(alive) {
        if (!this.discover) {
            this.homeGraph = null;
            this.layer.reset(); this._note(null); this.layer.status(null);
            this._retarget();
            if (this._keptCam) this._keptCam = false;
            else if (!this._placed) this.home(false);
            // Rows from the table: none on screen, the camera glides to them at its zoom, once.
            if (this._rowsFit) { this._rowsFit = false; this._glideToRows(); }
            this._placed = true;
            return;
        }
        const payload = await this.data.discover({ per: ATLAS.hoodSteps[0].outside + ATLAS.outsideMore, isAlive: alive });
        if (!payload || !alive()) return;
        this.homeGraph = payload;
        this._retarget();
        this.layer.setAnchors(payload);
        this.app._syncDiscoverHeader?.();
        this.app.discoverPanel?.update(this);
        const anchors = (payload.anchors || []).filter((a) => this.atlas.byId.has(a.id));
        const empty = anchorsNote(anchors);
        if (empty) { this._note(empty); this.layer.status(null); }
        else {
            this._note(null);
            this.layer.status(this.layer.line());
            const missing = payload.discogs?.missing || [];
            if (canEdit() && missing.length) this.app.discogsQueue?.focus?.({ focus: missing });
        }
        // The opening fits the home; a cleared selection keeps the camera, as does the Collection | Discover toggle.
        if (this._keptCam) this._keptCam = false;
        else if (!this._placed) this.home(false);
        this._placed = true;
        this._labels = null; this._domPending = true;
        this._dirty();
    }

    /**
     * The next track plays: a look at the one that just played moves to it, panning only when
     * it is out of view; the visualizer's centre travels with it. The subgraph, the address and
     * any other look stay. (Discover: a selection on the one that just played moves to it.)
     */
    _followPlaying(from, to) {
        if (!this._active || from === 'null' || to === 'null' || !from || !to) return;
        if (this.viz?.on && !this.discover) { this.vizCentre(to); return; }
        // After the player's own subscribers (player-links.js expects the move), so Info's follow knows it.
        // While a walk plays and the map follows, the look moves on to each track wherever it was.
        if (!this.discover) {
            const walking = this.withMusic === true && this._walkFollow && isWalkKey(this.app.audioPlayer?.queue?.context?.key);
            if (this.withMusic !== false && (this.peek?.id === from || walking)) queueMicrotask(() => { if (this._active && (this.peek?.id === from || walking) && this.focus?.id !== to) this.peekAt({ id: to }, { glide: true }); });
            return;
        }
        if ((this.route?.focus || this.focus?.id) !== from) return;
        this.wantPanel = Boolean(this.app.panel?.isOpen);
        this._go({ focus: to }, { replace: true });
    }

    /**
     * The visualizer's own centre (`id`): it travels the network round it, while the address's
     * `focus`, the pill and the trail stay as they were. Leaving it (vizLeft) brings back the
     * subgraph it started from, or none.
     */
    async vizCentre(id) {
        if (!this._active || !id || this.focus?.id === id) return;
        this._vizFrom ||= { trail: this.bar.trail.map((t) => ({ ...t })) };
        const generation = this._generation;
        const payload = await this.data.focus(id, { isAlive: () => this._active && generation === this._generation, mode: this.mode }).catch(() => null);
        if (!payload?.focus || !this._active || generation !== this._generation || !this.viz?.on) return;
        this._autoPick = id; // Info is not opened for it
        this._setFocus(payload);
    }

    /** The visualizer was left: the map goes back to the address's subgraph, or none, with its trail. */
    vizLeft() {
        const from = this._vizFrom;
        this._vizFrom = null;
        if (!from || !this._active) return;
        if ((this.focus?.id || null) === (this.route?.focus || null)) return;
        this.bar.restoreTrail(this.route?.focus || null, from.trail);
        this.applyRoute(this.route);
    }

    _playingId() {
        const t = this.app.audioPlayer?.currentTrack;
        return t?.id != null ? `track:${t.id}` : null;
    }

    /** The pulsing ring's node ({ id }): the playing track's, as Show draws it (playingNodeId). */
    _ring() {
        const player = this.app.audioPlayer;
        return playingRing({ isPlaying: Boolean(player?.isPlaying), track: player?.currentTrack, atlas: this.atlas, shows: (type) => this.shows(type) });
    }

    /** The Filter's subgenre swatches for this atlas (lower-case facet value → colour). */
    swatches() {
        if (this._swatchesFor !== this.atlas) { this._swatchesFor = this.atlas; this._swatches = subgenreSwatches(this.atlas); }
        return this._swatches;
    }

    /** A compilation's subgenre (an album with no artist): albumSubgenre over its tracks. */
    _compilationSubgenre(f, host, payload) {
        if (f.type !== 'album' || host || f.outside || !this.atlas) return null;
        const ids = new Set((payload.satellites || []).flatMap((s) => s.trackIds || []).map(String));
        return albumSubgenre(this.atlas, (this.app._tracksCache || []).filter((t) => ids.has(String(t.id))));
    }

    _track(id) { return (this.app._tracksCache || []).find((t) => String(t.id) === String(id)) || null; }

    /**
     * What the address asks for (explore/results.js), from the connections read so far: the same result
     * the table lists. { result, marks, unplaced }, `marks` the atlas ids that stand for its items.
     */
    explored() {
        const f = this.focus, app = this.app, payload = f && !f.outside ? f.payload : null;
        const eligible = this._eligible || this._tracks || NONE, view = this._view();
        const input = app._exploreInput?.(view, { library: this._library, eligible }) || { eligible, layers: layersOf(this.route), limits: limitsOf(this.route) };
        const kind = this.picked() || 'artist';
        const kept = payload ? this.scopes.keep(payload) : null;
        const groups = kept ? Object.values(kept.evidence.groups).map((g) => g.items.length).join() : '';
        const key = `${kind}|${[...input.layers].join()}|${JSON.stringify(input.limits)}|${startingLayers().places}|${input.snapshot?.ref || ''}|${groups}`, was = this._exploredMemo;
        if (was?.key === key && was.eligible === eligible && was.payload === payload && was.atlas === this.atlas) return was.value;
        const anchor = payload ? { id: f.id, type: f.type, name: f.name } : null;
        // Before the tracks are here everything is eligible: the members show, the count waits.
        const result = selectResults({ ...input, kind, anchor, evidence: kept?.evidence || null, ...(this._eligible ? {} : { anyone: true }) });
        const value = { result, kept, input, ...marksOf(result, (id) => Boolean(this.atlas?.byId.has(id))) };
        this._exploredMemo = { key, eligible, payload, atlas: this.atlas, value };
        return value;
    }

    /** The results with no mark on this map, by name: Info lists them (their kind, id and name). */
    unplacedNames() {
        const { result, unplaced } = this.explored(), left = new Set(unplaced), type = result.kind;
        if (result.items) return result.items.filter((it) => left.has(it.id)).map((it) => ({ id: it.id, type, name: it.name, reasons: [] }));
        return unplaced.map((id) => ({ id, type, name: this._track(id.slice(6))?.title || '', reasons: [] })).filter((m) => m.name);
    }

    /** Around's connections, shared with the table and Info. */
    get scopes() { return this.app?.aroundScope?.() || (this._scopes ||= new AroundScope({ data: this.data })); }

    /**
     * Which of the pick's connections the map draws, and what it leaves out and why (connectionSets): of each relationship that is on, the
     * strongest that have a mark, as many as the Density step takes. The result (table, Info) keeps its places.
     */
    _drawnMembers() {
        const f = this.focus, { kept, input } = this.explored();
        if (!kept) return { members: [], wants: [], input };
        // A pick of a kind that is off draws no mark and no line, so none of its connections either.
        if (!this.shows(f.type)) return { members: [], wants: [], input, off: true };
        const held = this._eligible ? idsHeldBy(this._eligible) : null, passes = (id) => !held || held.has(id);
        const own = new Set((f.payload.satellites || []).map((s) => s.id));
        const sets = connectionSets({
            evidence: kept.evidence, layers: input.layers, limits: input.limits, density: this.density, passes, shows: (type) => this.shows(type),
            has: (id) => this.atlas.byId.has(id), mapKinds: this._kinds(),
            // Until the server answers, an album or track may be the pick's own: it waits.
            mine: (m) => own.has(m.id) || Boolean(f.payload.soon && /^(album|track):/.test(m.id)),
        });
        return { members: sets.members, wants: sets.wants, sets, drawable: (id) => passes(id) && this.shows(kindOfId(id)), input: { ...input, limits: sets.limits } };
    }

    /** The marks round the selection now; a group with places left reads its next page, then draws them. */
    _ringNow() {
        const f = this.focus, { kept } = this.explored(), drawn = this._drawnMembers(), { members, wants, input, drawable, sets } = drawn;
        const reads = Boolean(kept && wants.length && this._eligible && !f.payload?.soon);
        // One reading at a time for a pick; one that failed waits for Retry, so nothing asks in a loop.
        if (reads && f._reading !== kept && f._failed !== kept) {
            const generation = this._generation, alive = () => this._active && generation === this._generation && this.focus === f;
            f._reading = kept;
            this.scopes.fill(kept, { ...input, layers: sets.on, can: drawable, isAlive: alive })
                .then((done) => { if (f._reading === kept) f._reading = null; if (done && alive()) { this._refreshRing(); this.app._repaintConnections?.(); } })
                .catch(() => { if (f._reading === kept) f._reading = null; f._failed = kept; if (alive()) { this._refreshRing(); this.app._repaintConnections?.(); } });
        }
        const failed = reads && f._failed === kept;
        this._ringState = { state: failed ? 'failed' : reads || f.payload?.soon ? 'loading' : members.length ? 'ready' : drawn.off ? 'off' : sets?.hidden ? 'hidden' : sets?.unplaced ? 'unplaced' : 'none', drawn: members.length, hidden: sets?.hidden || 0, unplaced: sets?.unplaced || 0, kinds: sets?.hiddenKinds || [], ...(sets ? { sets } : {}) };
        return selectionRing({ atlas: this.atlas, focus: f, members, at: f.pos, kinds: (type) => this.shows(type) });
    }

    /**
     * Why the pick's marks are as they are: `ready`; `loading` (more is being read); `failed` (a page didn't
     * come: what was read stays); `off` (the pick's own kind is off); `hidden` (it has connections, all of kinds Show has off); `unplaced`
     * (they have no place on this map); `none` (it has none). `drawn`, `hidden` and `unplaced` count them.
     */
    ringState() { return this._ringState || { state: 'none', drawn: 0, hidden: 0, unplaced: 0, kinds: [] }; }

    /** The map's line for a pick ({ text, retry, add }), or null once anything is drawn round it: why nothing is, and what changes it. */
    ringNote() {
        const f = this.focus, s = this.ringState();
        if (!f || f.outside || s.state === 'loading') return null;
        if (s.state === 'failed') return { text: 'Couldn’t read its connections.', retry: () => { f._failed = null; this._refreshRing(); } };
        // A kind this map has no marks of has no switch: what holds it stands out, and Info has the rest.
        if (s.state === 'off') return this._kinds().includes(kindOf(f.type)) ? { text: `${KIND_WORDS[kindOf(f.type)]} are off.`, retry: null, add: [kindOf(f.type)] } : null;
        if (s.sets && !s.sets.on.length) {
            // Its own music, asked for: drawn beside it (nothing to say), of kinds Show has off, or none.
            if (this._heldIndices().size || this._albumList().length) return null;
            const own = new Set((f.payload?.satellites || []).map((m) => kindOf(m.type))), add = this._kinds().filter((k) => own.has(k) && !this.shows(k));
            return add.length ? { text: `${wordList(add.map((k) => KIND_WORDS[k])).replace(' or ', ' and ')} are off.`, retry: null, add } : { text: 'No albums or tracks here.', retry: null };
        }
        const note = connectionNote(s.sets);
        return note && { ...note, retry: null };
    }

    /**
     * The map's line under a pick: that it has no place yet, and why nothing is drawn round it (ringNote),
     * with Retry after a failed read and a button that adds the kinds left out.
     */
    _noteFocus() {
        const f = this.focus;
        if (!f) return;
        const notes = [], ring = this.ringNote();
        if (!f.pos || f.pos.unplaced) notes.push('Not placed yet.');
        // Discover's outlines round a pick are something close: it says what it found on its own line.
        const quiet = ring && this.ringState().state === 'none' && this.discover && this.layer.nodes?.length;
        if (ring && !quiet) notes.push(ring.text);
        const add = ring && !quiet && ring.add?.length ? { label: `Show ${wordList(ring.add.map((k) => KIND_WORDS[k].toLowerCase())).replace(' or ', ' and ')}`, run: () => this.addKinds(ring.add) } : null;
        this._note(notes.join(' ') || null, (ring && !quiet && ring.retry) || add);
    }

    /** The header's count follows the members once per change, not once per page read. */
    _recount() {
        if (this.discover || this.docked || this._recounting) return;
        this._recounting = true;
        queueMicrotask(() => { this._recounting = false; if (this._active) this.app._repaintCollectionHeader?.(); });
    }

    /** The selection's members, drawn again. */
    _refreshRing() {
        const f = this.focus, atlas = this.atlas;
        if (!f || !atlas) { this.ring = null; return this._retarget(); }
        this.ring = this._ringNow();
        this._retarget();
        this._steer();
        this.bar.render();
        this._recount();
        if (this.docked) this.tuner?.recount();
        if (this._placed) this._noteFocus();
    }

    /**
     * What keeps full strength while the rest dims (atlas indices), or null when nothing is
     * picked out: a selection's rings, what holds one with no mark, its own music while that is
     * asked for (and Discover's bright ids); else ☆, the filter and search; else the Favorites home.
     */
    _keepIds() {
        const atlas = this.atlas, f = this.focus, out = new Set();
        const add = (ids) => { for (const id of ids || []) { const n = atlas.byId.get(id); if (n) out.add(n.i); } };
        if (this.gig) { add(this.rowsLit); return out; }
        if (!f && this.rowsLit) { add(this.rowsLit); if (out.size) return out; }
        if (f) {
            for (const i of this.ring?.set || []) out.add(i);
            for (const i of this._heldIndices()) out.add(i);
            add([f.id, this._holder(), ...(this.layer.bright?.lit || []), ...(this.layer.bright?.near || [])]);
            return out;
        }
        // The scope: what it keeps is all that is drawn, so it dims nothing (`scope`); it still frames Home.
        if (this.scope()) { add(this.lit); out.scope = true; return out; }
        add(homeNodeIds(this.homeGraph, this.lit) || []);
        // Discover's home stands on the whole collection: it frames what it gathered and dims nothing.
        if (this.discover) { add([...(this.layer.bright?.lit || []), ...(this.layer.bright?.near || [])]); out.scope = true; }
        return out.size ? out : null;
    }

    /**
     * What a selected artist or label holds that is a node of its own (its albums and tracks,
     * the kinds Show draws, in scope): drawn beside it while it is asked for (_ownAsked).
     */
    _heldIndices() {
        const f = this.focus, atlas = this.atlas, out = new Set();
        if (!f || this.discover || !this._ownAsked() || (f.type !== 'artist' && f.type !== 'label')) return out;
        const scope = this.scope();
        for (const s of f.payload?.satellites || []) {
            const n = atlas.byId.get(s.id);
            if (n && this.shows(n.type) && (!scope || scope.has(n.id))) out.add(n.i);
        }
        return out;
    }

    /**
     * Show every node of the kinds shown in scope, the rings, what the selection holds and the
     * look, in one short ease: new nodes grow in where they belong, leaving ones fade, and nodes
     * whose spot changes (the one layout for the kinds shown, making room) ease once, starting from
     * the middle of the view outward (a selection's rings in order). Reduced motion snaps.
     */
    _retarget(animate = !this.reduced) {
        const atlas = this.atlas;
        if (!atlas || !this.settle) return;
        this._keep = this._keepIds();
        // The look is drawn with the subgraph's rings.
        const look = this._lookIndex(), ring = look != null && !this.ring?.set.has(look) ? new Set([...(this.ring?.set || []), look]) : this.ring?.set;
        const scope = this.scope(), nodes = atlas.nodes, kinds = this._shownKinds();
        const now = performance.now(), was = this._near, layout = this._withNear(this._layout(kinds));
        const held = this._heldIndices();
        // Only the kinds shown: the rings and the look hold nothing else (selectionRing, _lookIndex). In scope, or brought in by the pick.
        const want = (i) => kinds.has(nodes[i].type) && (!scope || scope.has(nodes[i].id) || Boolean(ring?.has(i)) || held.has(i));
        const cam = this.cam, reach = Math.hypot(this.W, this.H) / 2 || 1;
        const far = (i) => {
            if (this.ring?.depth.has(i)) return this.ring.depth.get(i) / 3;
            if (!cam) return 0;
            const p = toScreen(cam, this.W, this.H, atlas.nodes[i].x, atlas.nodes[i].y);
            return Math.min(1, Math.hypot(p.x - this.W / 2, p.y - this.H / 2) / reach);
        };
        this.settle.retarget({ want, layout, home: (i) => [atlas.nodes[i].x, atlas.nodes[i].y], radius: (i) => this._roomR(i),
            now, delay: (i) => ATLAS.waveMs * far(i), animate, slack: this._slack(), glide: this._near || was ? { ms: this._travelMs(), ease: smooth } : null });
        this._makeRoom(animate);
        this._labels = null; this._domPending = true;
        this._dirty();
    }

    // ---- Fit all and Focus (framing.js) ----

    /** The part of the map nothing covers: below the controls over its top edge, clear of Info and of the player. */
    _freeRect() {
        const inset = this._panelInset();
        return freeRect(this.W, this.H, { top: this._coverTop(), right: inset.right, bottom: MAC ? ATLAS.fitInsetBottom + inset.bottom : Math.max(ATLAS.fitInsetBottom, inset.bottom) });
    }

    /** How far down the controls over the map's top edge reach, px: the cards, the shared line, a phone's bar. Read again when names are placed again. */
    _coverTop() {
        if (this._coverRead) return this._coverRead;
        const box = this.host?.getBoundingClientRect?.();
        let top = ATLAS.fitInsetTop;
        if (box?.height) for (const el of document.querySelectorAll('.top-bar, .place-line > *, .atlas-top > *')) {
            const r = el.getBoundingClientRect(), y = r.bottom - box.top;
            if (r.width && r.height && r.top - box.top < box.height * 0.3 && y < box.height * 0.4) top = Math.max(top, y);
        }
        return (this._coverRead = top);
    }

    /** The controls over the map's top changed height: a framed map is framed again in what is left. */
    _coverMoved() {
        const was = this._coverRead ?? this._coverWas;
        this._coverRead = null; this._chromeBoxes = null;
        if (!this._active || !this.atlas) return;
        if ((this._coverWas = this._coverTop()) < was) this._homeAgain();
        if (this.focus && (this._refit === 'focus' || this._refit === 'whole')) { this._retarget(); this._steer(); }
        this._labels = null; this._dirty();
    }

    /** Where the selection stands in the layout (`layout`, else the one shown), in map units; null with none placed. */
    _centreAt(layout = this._layoutXY) {
        const f = this.focus, atlas = this.atlas;
        if (!f || !atlas) return null;
        const place = (n) => (layout && !Number.isNaN(layout[2 * n.i]) ? { x: layout[2 * n.i], y: layout[2 * n.i + 1] } : { x: n.x, y: n.y });
        const own = this._ownMark(), host = atlas.byId.get(this._holder()) || null;
        if (own) return place(own);
        // A pick of a kind that is off is framed on what stands for it.
        if (host && (!this.shows(f.type) || atlas.byId.has(f.id))) return place(host);
        if (host) { const at = place(host), d = this._softDistance(host.i); return { x: at.x + d * Math.SQRT1_2, y: at.y - d * Math.SQRT1_2 }; }
        return f.pos ? { x: f.pos.x, y: f.pos.y } : null;
    }

    /**
     * What Focus keeps on screen round the selection, at `layout`'s spots: its members with room for their names (`rx`),
     * its own music (`held`; before it is placed about the pick, left out), in Discover the outlines that are its own
     * (DiscoverLayer.roundPick), and the lines to them all where they bow. Empty when nothing is drawn round it.
     */
    _framed(layout = this._layoutXY, held = true) {
        const nodes = this.atlas.nodes, own = this.atlas.byId.get(this.focus?.id)?.i, out = [];
        const spot = (i) => (layout && !Number.isNaN(layout[2 * i]) ? { x: layout[2 * i], y: layout[2 * i + 1] } : { x: nodes[i].x, y: nodes[i].y });
        for (const i of this.ring?.set || []) if (i !== own) out.push({ ...spot(i), rx: this._nameWidth(nodes[i].name, 1) / 2 });
        const members = out.length;
        if (held) {
            for (const i of this._heldIndices()) if (i !== own) out.push(spot(i));
            // Its album dots stand close about it: as near as Focus comes.
            const at = !this.discover && this._albumList().length ? this._centreAt(layout) : null;
            if (at) out.push(at);
        }
        const at = this._centreAt(layout), end = (i) => (i < 0 || i === own ? { id: this.focus.id, ...at } : { id: nodes[i].id, ...spot(i) });
        const lines = (this.ring?.edges || []).filter(([, , depth]) => depth === 0).map(([a, b]) => [end(a), end(b)]);
        if (this.discover) for (const n of this.layer.roundPick?.() || []) {
            // The step an outside pick was reached from stands with it.
            const via = n.via && this.atlas.byId.get(n.via);
            if (via && this.shows(via.type)) out.push({ ...spot(via.i), rx: this._nameWidth(via.name, 1) / 2 });
            if (n.via) continue;
            out.push({ x: n.x, y: n.y, reach: n.reach });
            if (n.line) lines.push([n, end(-1)]);
        }
        return at && lines.length ? [...out, ...this._bows(at, lines, out.slice(0, members))] : out;
    }

    /** Points along `lines` (pairs of { id, x, y }) as they are drawn, in map units: a line bends away from the middle of the pick and its `members` (curveOf), past both its ends. */
    _bows(at, lines, members) {
        const all = [at, ...members], centre = [all.reduce((s, p) => s + p.x, 0) / all.length, all.reduce((s, p) => s + p.y, 0) / all.length];
        return lines.flatMap(([a, b]) => {
            const [cx, cy, dx, dy] = curveOf(a.x, a.y, b.x, b.y, { centre, ...linkHashes(a.id, b.id) });
            return [0.25, 0.5, 0.75].map((s) => ({ x: cubicAt(a.x, cx, dx, b.x, s), y: cubicAt(a.y, cy, dy, b.y, s), line: true }));
        });
    }

    /** How far a pick reaches round its spot, px: its name, and the dots of its own music. */
    _pickReach() {
        const f = this.focus, i = this._ownMark()?.i, list = i == null ? [] : this._albumList(), rx = this._nameWidth(f.name || '', 0) / 2;
        const dots = list.length ? Math.max(...albumSpots(list, 0, 0, this._radiusOf(i, ATLAS.focusZoomMax) * ATLAS.liftScale + 14).map((s) => Math.hypot(s.x, s.y) + s.r)) + 6 : 0;
        return { rx: Math.max(rx, dots), ry: dots };
    }

    /** A name's width by its letters, px: near enough to leave it room. */
    _nameWidth(name, tier) { return labelText(name).length * ATLAS.nameSizes[tier] * 0.56 + 8; }

    /** The selection's marks where they were last placed (_withNear), else the layout. */
    _nearXY() { return (this.focus && this._near?.id === this.focus.id && this._near.xy) || this._layoutXY; }

    /** Is the selection by itself, with nothing drawn round it? */
    _standsAlone() { return Boolean(this.focus && this._centreAt()) && !this._framed(this._nearXY()).length; }

    /** The camera for a pick with nothing round it: as it is, but for a pick out of sight, which comes to the middle at the same zoom. */
    _aloneCamera(at, free) {
        const cam = this.motion?.anim?.to || this.cam || this._homeCamera(), p = toScreen(cam, this.W, this.H, at.x, at.y), m = ATLAS.wholePad;
        const seen = p.x >= free.x0 + m && p.x <= free.x1 - m && p.y >= free.y0 + m && p.y <= free.y1 - m;
        return seen ? { cx: cam.cx, cy: cam.cy, k: cam.k } : centredOn(at, cam.k, { free, W: this.W, H: this.H });
    }

    /** The corners of what Fit all holds: the whole collection, or what ☆ and the filter keep of it. */
    _wholeCorners() {
        const scope = this.scope(), nodes = this.atlas.nodes;
        const list = scope ? nodes.filter((n) => scope.has(n.id)) : null, e = list?.length ? extentOf(list) : this.atlas.extent;
        return [{ x: e.minX, y: e.minY }, { x: e.maxX, y: e.maxY }];
    }

    /**
     * The camera of a framing ('focus' or 'whole') as the map is now. Focus fits the selection and what is drawn round it
     * as a group in the free part of the map; with nothing there the camera stays. Fit all has the selection
     * in the middle, and with nothing selected fits the collection itself.
     */
    _frameCamera(frame = this._refit, layout = this._nearXY(), held = true) {
        const { W, H, mapK } = this, free = this._freeRect(), pad = { x: ATLAS.wholePad, y: ATLAS.wholePad };
        const at = this._centreAt(layout), points = at && frame === 'focus' ? this._framed(layout, held) : [];
        if (points.length) return frameGroup({ ...at, ...this._pickReach() }, points, { free, W, H, pad: { x: ATLAS.focusPad[0], y: ATLAS.focusPad[1] }, min: mapK * ATLAS.focusZoomMin, max: mapK * ATLAS.focusZoomMax });
        if (at && frame === 'focus') return this._aloneCamera(at, free);
        const corners = this._wholeCorners(), [a, b] = corners;
        return frameOn(at || { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, corners, { free, W, H, pad, min: mapK * ATLAS.zoomMin, max: mapK * ATLAS.focusZoomMax });
    }

    /**
     * The layout with the marks round a selection in their places: from the saved spots every time, each a small step off
     * where it would sit on another at the scale it is framed at (stepApart), and what an artist
     * or label holds close about it. `_near` is those marks ({ set, k, xy }), or null with no selection.
     */
    _withNear(layout) {
        const f = this.focus, ring = this.ring, was = this._near;
        this._near = null;
        const at = layout && f && ring && !f.outside && this.mapK && this.W ? this._centreAt(layout) : null;
        if (!at) return layout;
        const own = this.atlas.byId.get(f.id)?.i ?? -1, held = [...this._heldIndices()].filter((i) => !ring.set.has(i));
        const frame = this._refit === 'whole' ? 'whole' : 'focus';
        // Under the hand the marks stay as they were framed last. Its own music has no spot yet: with that alone round it, as close as Focus comes.
        const music = frame === 'focus' && held.length && !this._framed(layout, false).length;
        const free = this._freeRect(), { W, H } = this, kept = this._refit !== frame && was?.id === f.id ? was.cam : null;
        const cam = kept || (music ? centredOn(at, this.mapK * ATLAS.focusZoomMax, { free, W, H }) : this._frameCamera(frame, layout, false)), k = cam.k || this.mapK, zoom = k / this.mapK;
        const radius = (i) => (i < 0 ? 5 : Math.min(this._radiusOf(i, zoom) * ATLAS.liftScale, this.atlas.nodes[i].type === 'tag' ? ATLAS.tagMax : Infinity));
        const members = [...ring.set].filter((i) => i !== own), xy = Float32Array.from(layout);
        const room = (members.length <= ATLAS.apartFew && frame === 'focus' ? ATLAS.apartWide : ATLAS.apartClose) / 2;
        const centre = { i: own, x: at.x, y: at.y, r: radius(own) + ATLAS.selectRing, room, fixed: true }, marks = [centre];
        const named = frame === 'focus' && members.length <= ATLAS.apartNamed;
        const width = (i, tier) => (named ? this._nameWidth(i < 0 ? f.name : this.atlas.nodes[i].name, tier) : 0);
        centre.name = width(own, 0);
        const base = centre.r + 10;
        // Room for half a name inside the edge, so the frame comes no farther out for it and what stepped apart stays apart.
        const rx = (i) => (named ? Math.max(ATLAS.focusPad[0], this._nameWidth(this.atlas.nodes[i].name, 1) / 2) : 0);
        for (const [n, i] of held.entries()) {
            const r = radius(i), a = n * 2.39996 + 0.4, d = (base + 8 * Math.sqrt(n)) / k;
            marks.push({ i, x: at.x + Math.cos(a) * d, y: at.y + Math.sin(a) * d, r, room: r + 1 });
        }
        for (const i of members) marks.push({ i, x: layout[2 * i], y: layout[2 * i + 1], r: radius(i), room, name: width(i, 1), rx: rx(i) });
        for (const m of marks) if (Number.isNaN(m.x)) { const n = this.atlas.nodes[m.i]; m.x = n.x; m.y = n.y; }
        // The free part of the screen at that camera, in map units; Fit all's is the collection's, twice that about the pick.
        const mid = frame === 'focus' ? { x: cam.cx + (free.x - W / 2) / k, y: cam.cy + (free.y - H / 2) / k } : at, wide = frame === 'focus' ? 1 : 2;
        const hw = Math.max(12, (free.x1 - free.x0) / 2 - 19) / k * wide, hh = Math.max(12, (free.y1 - free.y0) / 2 - (named ? ATLAS.focusPad[1] : 19)) / k * wide;
        stepApart(marks.slice(0, ATLAS.apartMarks), { k, passes: ATLAS.apartPasses * (named ? 5 : 1), box: { x0: mid.x - hw, x1: mid.x + hw, y0: mid.y - hh, y1: mid.y + hh } });
        for (const m of marks) if (m.i >= 0) { xy[2 * m.i] = m.x; xy[2 * m.i + 1] = m.y; }
        this._near = { id: f.id, cam, xy, set: new Set([...ring.set, ...held]) };
        return xy;
    }

    /** How long marks take to their new spots: as long as the camera on its way to the same frame. */
    _travelMs() {
        const to = this.focus && this._refit ? this._frameCamera() : null;
        return to && this.cam ? travel(this.cam, to, this.W).ms : ATLAS.travelMs[0];
    }

    /** While a framing holds (a hand hasn't moved the map), the camera goes where it stands now: members come and go, Info opens, the screen turns. */
    _steer() {
        if (!this.focus || !this.cam || this._keptCam || (this._refit !== 'focus' && this._refit !== 'whole')) return;
        const to = this._frameCamera(), at = this.motion.anim?.to || this.cam;
        if (Math.abs(to.k / at.k - 1) < 1e-4 && Math.hypot(to.cx - at.cx, to.cy - at.cy) * to.k < 0.5) return;
        this._ease(to);
    }

    /** The connections the whole map's faint lines draw. */
    _webLayers() { return restLayersOf(this.route); }

    /** The recorded lines come once the map is up; without them it draws the alike ones alone. */
    _readRecorded() {
        this.data.recordedLinks?.().then((rows) => { if (rows?.length && rows !== this._recordedLinks) { this._recordedLinks = rows; this._dirty(); } }).catch(() => { /* asked again as the map next opens */ });
    }

    /** The node kinds Show draws now. */
    _shownKinds() {
        return new Set(this._kinds().filter((k) => this.shows(k)));
    }

    /**
     * The one layout for these kinds (atlas-spread.js): kept per set of kinds for this atlas. A
     * small set is laid out at once; a large one on a worker, the nodes at their map spots
     * meanwhile, eased into the answer when it comes.
     */
    _layout(kinds) {
        const atlas = this.atlas, key = [...kinds].sort().join('+');
        let done = this._layouts.get(key);
        if (!done) {
            const shown = [];
            for (const n of atlas.nodes) if (kinds.has(n.type)) shown.push(n.i);
            if (shown.length <= ATLAS.spreadSyncMax || !this._spreadWorker()) {
                done = spreadLayout(atlas.nodes, shown, this._refK(), this._spreadCfg());
                this._layouts.set(key, done);
            } else {
                this._layouts.set(key, done = { xy: this._homeLayout, zoom: 1, pending: true });
                this._spreading = { key, atlas };
                this._spreadWorker().postMessage({ key, x: Float64Array.from(atlas.nodes, (n) => n.x), y: Float64Array.from(atlas.nodes, (n) => n.y),
                    weight: Float64Array.from(atlas.nodes, (n) => n.weight || 0), type: atlas.nodes.map((n) => n.type), shown, refK: this._refK(), cfg: this._spreadCfg() });
            }
        }
        this._layoutKey = key;
        this._layoutZoom = done.zoom;
        this._layoutXY = done.xy;
        return done.xy;
    }

    /** The layout's marks as this page draws them (spreadConfig), kept while the whole-map scale holds. */
    _spreadCfg() {
        if (this._spreadCfgK !== this.mapK) { this._spreadCfgK = this.mapK; this._spreadCfgOf = spreadConfig(ATLAS, this.mapK || null); }
        return this._spreadCfgOf;
    }

    _spreadWorker() {
        if (this._spreadFailed || typeof globalThis.Worker !== 'function') return null;
        if (!this._spreader) {
            try {
                this._spreader = new globalThis.Worker(new URL('./atlas-spread-worker.js', import.meta.url), { type: 'module' });
                this._spreader.onmessage = (e) => this._spreadBack(e.data);
                this._spreader.onerror = () => { this._spreadFailed = true; this._spreader = null; if (this._spreading) { this._layouts.delete(this._spreading.key); this._spreading = null; this._retarget(); } };
            } catch (_) { this._spreadFailed = true; return null; }
        }
        return this._spreader;
    }

    /** The worker's layout: kept for its kinds, and eased into while those kinds are still the ones shown. */
    _spreadBack({ key, xy, zoom }) {
        const w = this._spreading;
        if (!w || w.key !== key || w.atlas !== this.atlas) return;
        this._spreading = null;
        this._layouts.set(key, { xy, zoom });
        // A selection framed on the spots before it is framed again on these.
        if (this._active && this._layoutKey === key) { this.tug && (this.tug.index = null); this._retarget(); this._steer(); }
    }

    // ---- camera ----

    _fitExtent() {
        if (this.gig && this.lit) {
            const nodes = this.atlas.nodes.filter(n => this.lit.has(n.id));
            return nodes.length ? extentOf(nodes) : this.atlas.extent;
        }
        const keep = this.focus ? null : this._keepIds();
        if (!keep?.size) return this.atlas.extent;
        return extentOf([...keep].map((i) => this.atlas.nodes[i]));
    }

    /** The whole-map fit scale: zoom (depth, every threshold) is measured against it. */
    _mapK() { return fitCamera(this.atlas.extent, this.W, this.H - (MAC ? this._panelInset().bottom : 0)).k; }

    /** Home's camera: the shown set fitted, never closer than `fitZoomMax` × the whole map (one lit node would fill the screen); nothing lit, the map view. */
    _homeCamera(extent = this._fitExtent()) {
        if (extent === this.atlas.extent) return this._mapCamera();
        const { W, H, mapK } = this, free = this._freeRect(), share = 1 - 2 * ATLAS.fitMargin;
        const k = Math.min((free.x1 - free.x0) * share / extent.w, (free.y1 - free.y0) * share / extent.h);
        return centredOn(middle(extent), Math.min(mapK * ATLAS.fitZoomMax, Math.max(mapK * ATLAS.zoomMin, k)), { free, W, H });
    }

    /** The map view: the whole map in the free part of the window, as Fit all frames it. */
    _mapCamera() {
        const e = this.atlas.extent, { W, H } = this, k = this._mapK(), pad = { x: ATLAS.wholePad, y: ATLAS.wholePad };
        return frameOn(middle(e), [{ x: e.minX, y: e.minY }, { x: e.maxX, y: e.maxY }], { free: this._freeRect(), W, H, pad, min: k * ATLAS.zoomMin, max: k * ATLAS.focusZoomMax });
    }

    home(ease = true) {
        if (!this.atlas) return;
        this.mapK = this._mapK();
        // Home frames its own set (the lit set, the Favorites home).
        const fit = this._homeCamera();
        // The Collection | Discover toggle keeps the camera: the other mode's view picks it up.
        const handoff = this._handoff;
        this._handoff = null;
        if (handoff && performance.now() - handoff.at < HANDOFF_MS) { this.cam = resizeCamera(handoff.cam, handoff.mapK, this.mapK); this._refit = handoff.refit; this._keptCam = true; this._settled(); return; }
        if (ease && this.cam) this._ease(fit); else { this.motion.stop(); this.cam = fit; this._settled(); }
        this._refit = 'home';
    }

    /** What covered the opening map went: it comes back to the middle of what is free. Something opening over it, or a map moved by hand, moves nothing. */
    _homeAgain() {
        if (this.focus || this.peek || this._refit !== 'home' || !this.cam || !this.mapK) return;
        const to = this._homeCamera(), at = this.motion.anim?.to || this.cam;
        if (Math.abs(to.k / at.k - 1) > 1e-4 || Math.hypot(to.cx - at.cx, to.cy - at.cy) * to.k > 1) this._ease(to);
    }

    /** Lit nodes the map draws outside the view, while the search lights them (the camera does not follow it). */
    _offScreen() {
        const atlas = this.atlas, s = this.settle, cam = this.cam;
        if (!atlas || !cam || !this.lit || this._litIsDefault || !this.app.filterEngine?.state?.search) return 0;
        let n = 0;
        for (const id of this.lit) {
            const node = atlas.byId.get(id);
            if (!node || (s && !s.want[node.i])) continue;
            const live = s?.live[node.i];
            const p = toScreen(cam, this.W, this.H, live ? s.lx[node.i] : node.x, live ? s.ly[node.i] : node.y);
            if (p.x < 0 || p.y < 0 || p.x > this.W || p.y > this.H) n++;
        }
        return n;
    }

    /** The camera goes back to its Focus. */
    _follow() { this.focusFrame(); }

    /** A node's spot on the map now (where it settled; an album or track selection at its soft dot, anything else off the atlas at its placed spot), or null. */
    _nodeSpot(id) {
        const i = this.atlas?.byId.get(id)?.i, s = this.settle;
        if (i != null && s?.live[i]) return { x: s.lx[i], y: s.ly[i] };
        if (i != null) return { x: this.atlas.nodes[i].x, y: this.atlas.nodes[i].y };
        if (this.focus?.id !== id || !this.focus.pos) return null;
        const at = this._softSpot() || this.focus.pos;
        return { x: at.x, y: at.y };
    }

    /** A close view centred on a node, at `k` (never past zoomMax), clear of Info on a phone. */
    _closeCamera(id, k) {
        const at = this._nodeSpot(id);
        if (!at || !this.mapK) return null;
        const inset = this._panelInset();
        return this._clampCam(shiftForPanel({ cx: at.x, cy: at.y, k: Math.min(this.mapK * ATLAS.zoomMax, k) }, inset));
    }

    /** Fit all, 0 and Home: the whole collection in view, a selection in the middle of it. */
    fitAll() { this._frameTo('whole'); }

    /** Focus: the selection in the middle and everything round it in view (with none, a look and what it connects to; with neither, all of it). */
    focusFrame() {
        if (!this.atlas || !this.cam) return;
        const look = this.focus ? null : this._lookIndex(), s = this.settle;
        if (look == null) { this._frameTo(this.focus ? 'focus' : 'whole'); return; }
        const spot = (i) => (s.live[i] ? { x: s.lx[i], y: s.ly[i] } : { x: this.atlas.nodes[i].x, y: this.atlas.nodes[i].y });
        const points = this._linksShown(look).map(([j]) => spot(j));
        if (!points.length) { this._frameTo('whole'); return; }
        this._handsOn();
        this._ease(frameOn(spot(look), points, { free: this._freeRect(), W: this.W, H: this.H, pad: { x: ATLAS.focusPad[0], y: ATLAS.focusPad[1] }, min: this.mapK * ATLAS.zoomMin, max: this.mapK * ATLAS.focusZoomMax }));
        this._refit = 'focus';
    }

    _frameTo(frame) {
        if (!this.atlas || !this.cam) return;
        this._handsOn();
        this._refit = frame;
        if (this.focus) this._retarget(); // the marks round it take their places at that scale
        // Asked for by hand, a pick with nothing round it comes to the middle, at the zoom there is.
        const alone = frame === 'focus' && this._standsAlone(), { W, H } = this;
        this._ease(alone ? centredOn(this._centreAt(), (this.motion.anim?.to || this.cam).k, { free: this._freeRect(), W, H }) : this._frameCamera(frame));
    }

    /** Which framing the camera is on: 'whole' (Fit all), 'focus', 'home' as a map opens, or null once a hand has moved it. */
    get _refit() { return this._framing ?? null; }
    set _refit(frame) { if (this._framing !== frame) { this._framing = frame; this._syncFraming(); } }

    /** Fit all and Focus are lit while the camera is on their frame. */
    _syncFraming() {
        const frame = this._refit;
        for (const [id, on] of [['atlasFit', frame === 'whole'], ['atlasFocus', frame === 'focus']]) this.el?.(id)?.setAttribute('aria-pressed', String(on));
    }

    /** A double-click: zoom in about the pointer (⇧ or ⌥: out); on a node, a close view centred on it. */
    _doubleClick(p, hit, out = false) {
        if (!this.cam || !this.atlas) return;
        this._refit = null;
        const from = this.motion.anim?.to || this.cam;
        if (!out && hit?.kind === 'node' && hit.id) {
            // A first click that selected it glides to its rings when the focus lands: this view wins.
            if (hit.id !== this.focus?.id) this._closeUpId = hit.id;
            const cam = this._closeCamera(hit.id, Math.max(from.k * ATLAS.dblZoom, this.mapK * ATLAS.albumZoom));
            if (cam) return this._ease(cam);
        }
        this._ease(this._clampCam(zoomAt(from, this.mapK, out ? 1 / ATLAS.dblZoom : ATLAS.dblZoom, p.x, p.y, this.W, this.H)));
    }

    /**
     * A tap on a named area: the camera glides to fit it (its nodes round its name, atlas-areas.js),
     * at least `areaGlideZoomMin` × the whole map, where its own names show. Nothing is selected.
     */
    _glideToArea(area) {
        if (!area?.extent || !this.atlas || !this.cam || !this.mapK) return;
        this._handsOn();
        const inset = this._panelInset(), fit = fitCamera(area.extent, this.W - inset.right, this.H - inset.bottom);
        const k = Math.min(this.mapK * ATLAS.fitZoomMax, Math.max(this.mapK * ATLAS.areaGlideZoomMin, fit.k));
        this._ease(this._clampCam(shiftForPanel(refitAt(fit, k), inset)));
        this._refit = null;
    }

    /** Every programmatic camera move: one shared ease (instant under reduced motion). */
    _ease(target) {
        if (!target) return;
        if (!this.cam) { this.cam = target; this._settled(); return; }
        this.motion.easeTo(this.cam, target, performance.now(), this.W);
        this._moving();
    }

    /** The wheel or a trackpad pinch: an eased zoom about the cursor. */
    _zoom(factor, sx = this.W / 2, sy = this.H / 2) {
        this._refit = null; this._handsOn();
        this.motion.wheel(this.cam, factor, sx, sy, { mapK: this.mapK, W: this.W, H: this.H, now: performance.now() });
        this._moving();
    }

    /** A trackpad scroll: the map moves with the fingers, by screen px. */
    _panBy(dx, dy) {
        if (!this.cam) return;
        this.motion.stop();
        this._refit = null; this._handsOn();
        this.cam = this._clampCam({ ...this.cam, cx: this.cam.cx + dx / this.cam.k, cy: this.cam.cy + dy / this.cam.k });
        this._moving();
    }

    /** Zoom out and in: a glide by `zoomStep` about the middle of the view. */
    _zoomBy(dir) {
        if (!this.cam || !this.atlas) return;
        this._refit = null; this._handsOn();
        const from = this.motion.anim?.to || this.cam;
        this._ease(zoomAt(from, this.mapK, Math.pow(ATLAS.zoomStep, dir), this.W / 2, this.H / 2, this.W, this.H));
    }

    /** Never pan past the map (clampCamera): at the whole map it stays centred. */
    /** The shown nodes on screen now, by kind (in-view.js), for Map → Table; null at the whole map or off a Collection map. */
    inView({ all = false } = {}) {
        const s = this.settle, cam = this.cam;
        if (!this._active || !this.atlas || !s || !cam || (this.discover && !all)) return [];
        const marks = all ? null : this.explored().marks, inset = this._panelInset(), at = new Map((this._lastView?.list || []).filter((it) => it.scale > 0.5).map((it) => [it.i, it]));
        const box = this.host?.getBoundingClientRect?.();
        const covers = box ? [...document.querySelectorAll('.top-bar, .place-line > *, .atlas-top > .atlas-group, .right-slot, .working-strip, .atlas-pop:not(.map-settings)')].map((el) => el.getBoundingClientRect())
            .filter((r) => r.width && r.height).map((r) => ({ left: r.left - box.left, right: r.right - box.left, top: r.top - box.top, bottom: r.bottom - box.top })) : [];
        const clear = (primary) => primaryInView({ nodes: this.atlas.nodes, primary, drawn: (i) => at.has(i), covers,
            spot: (i) => { const it = at.get(i); return { x: it.sx, y: it.sy }; }, free: { left: 0, top: 0, right: this.W - (inset.right || 0), bottom: this.H - (inset.bottom || 0) } });
        return all ? clear(null) : clear(marks).flatMap((id) => marks.get(id));
    }

    /** The camera as a place keeps it: its middle, its zoom against the whole map, and which framing it is. */
    framed() {
        const cam = this.motion?.anim?.to || this.cam;
        if (!cam || !this.mapK) return null;
        // With the switches and density the place had: they come back with its camera and centre.
        // A pick alone has no frame to work out again: its camera is kept as it stood.
        const frame = this._refit === 'focus' && this._standsAlone() ? null : this._refit || null;
        return { x: cam.cx, y: cam.cy, z: cam.k / this.mapK, frame, turned: this._turned, show: { ...(this._showLeft || this.show) }, density: this.density };
    }

    /** That camera again (Back, In view's name). A framing is worked out for the map as it is now; one of the other way up is left. */
    frameTo(at) {
        if (!at || !this._active || !this.atlas || !this.mapK) return false;
        this._restoreSwitches(at);
        if (at.frame === 'whole') { this.fitAll(); return true; }
        if (at.frame === 'focus' && this.focus) { this.focusFrame(); return true; }
        if (Boolean(at.turned) !== Boolean(this._turned) || ![at.x, at.y, at.z].every(Number.isFinite)) return false;
        this._refit = null;
        this._ease(this._clampCam({ cx: at.x, cy: at.y, k: at.z * this.mapK }));
        return true;
    }

    /** A place's switches and density, as it was left: set again only where they differ. */
    _restoreSwitches(at) {
        const now = this.show || {}, patch = {};
        for (const [key, on] of Object.entries(at.show || {})) if ((typeof on === 'boolean' || key === 'new') && now[key] !== on) patch[key] = on;
        if (Object.keys(patch).length) this._setShow(patch, { restoring: true });
        if (Number.isFinite(at.density) && at.density !== this.density) this._setDensity(at.density);
    }

    // ---- Map settings (map-settings.js) ----

    /** The Shortlist, for the bookmark on Discover's marks: read as the map opens and as a release is added. */
    async _loadListed() {
        const db = this.app.integrationManager?.database;
        if (!this.discover || VIEWER || !db?.listShortlist) return;
        const items = await db.listShortlist().catch(() => null);
        if (items && this.discover) this.layer.setListed(items);
    }

    /** Recent releases on Discover's map (recent-releases.js), read as it opens and as the switch turns; off, none. A failed read says so. */
    async _loadRecent() {
        const read = this._recentRead = {}, live = () => this._recentRead === read && this._active && this.discover;
        if (!this.discover || !(this._recentOn ??= readRecent())) { if (this.layer.recentData) this.layer.setRecent(null); return; }
        try {
            const res = await fetch('/api/discover/new-releases');
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            if (!live()) return;
            this.layer.setRecent(data);
            if (!this.shows('release')) this._note('Albums are off.', { label: 'Show albums', run: () => this.addKinds(['album']) });
        } catch (_) { if (live()) this._note('New releases could not be loaded.', () => { this._note(null); this._loadRecent(); }); }
    }

    _mountSettings() {
        this.applyView(null);
        this.settings = new MapSettings({
            host: this.el('mapSettings'), button: this.el('atlasSettings'), phone: PHONE, sheets: this.app.sheets,
            read: () => ({
                kinds: this._kinds() || [], show: this.show,
                layers: this.discover ? null : layersOf(this.route), changed: Boolean(this.route?.layers || this.route?.limits),
                density: this.density, marks: this.inView({ all: true }).length, inView: this.discover ? null : this.inView().length, tuner: this.tunable,
                favorites: (this._favoritesOut ??= readFavoritesOut()),
                recent: this.discover ? (this._recentOn ??= readRecent()) : null,
            }),
            on: {
                layer: (key, on) => this.app._setLayer?.(key, on),
                favorites: (on) => this._setFavoritesOut(on),
                recent: (on) => { this._recentOn = writeRecent(on); this.settings?.sync(); this._loadRecent(); },
                reset: () => this.app._resetLayers?.(),
                density: (n) => this._setDensity(n),
                zoom: (dir) => this._zoomBy(dir),
                listInView: () => this.app._listInView?.(),
                tuner: () => (VIEWER ? this.tuner?.open() : this.app.navigate({ view: 'settings', section: 'map' })),
                preview: (key) => { if (this._previewLayer !== key) { this._previewLayer = key; this._dirty(); } },
            },
        });
    }

    /** What Info covers of the map (the Mac's open card, a phone's sheet or side panel), read now (it changes off the graph too). */
    _panelInset() { return PHONE || MAC ? panelInset() : NO_PANEL; }

    /** How far the camera at scale `k` may go: the map, and far enough past its edge that the selection can stand in the middle. */
    _extentNow(k) {
        const e = this.atlas.extent, at = this.focus && this._centreAt();
        if (!at) return e;
        const w = this.W / k, h = this.H / k;
        return { minX: Math.min(e.minX, at.x - w), maxX: Math.max(e.maxX, at.x + w), minY: Math.min(e.minY, at.y - h), maxY: Math.max(e.maxY, at.y + h) };
    }

    _clampCam(cam) {
        const inset = this._panelInset();
        return this.atlas && cam ? clampCamera(cam, this._extentNow(cam.k), this.W, this.H, { bottom: ATLAS.fitInsetBottom + inset.bottom, right: inset.right }) : cam;
    }

    /** One frame of camera motion and a drag; true while either still moves. */
    _stepMotion(now) {
        let moving = false;
        if (this.motion.active) {
            this.cam = this.motion.step(now, this.cam, { mapK: this.mapK, W: this.W, H: this.H });
            if (!this.motion.active && !this._drag) this._settled();
            moving = this.motion.active;
        }
        if (this._drag?.started) {
            this.tug.step(1 / this.cam.k);
            moving = true;
        }
        this.cam = this._clampCam(this.cam);
        return moving;
    }

    /** Anything moving that the name targets should wait for. */
    _busy() { return this.motion.active || Boolean(this._drag) || Boolean(this.settle?.movers.size); }

    /** The camera moved: hide the DOM layer until it settles, then re-place names. */
    _moving() {
        this.el('atlasDom')?.classList.add('is-moving');
        this.el('atlasTip').hidden = true;
        clearTimeout(this._settleTimer);
        this._settleTimer = setTimeout(() => { if (!this._busy()) this._settled(); }, 140);
        this._dirty();
    }

    _settled() {
        this._labels = null; this._chromeBoxes = null; this._coverRead = null; // read again on the next frame
        this._apartDue = true; // and the marks in view get their space at this zoom (atlas-room.js)
        this._dirty();
        this._domPending = true;
        this._syncLitNote();
    }

    _resize() {
        const box = this.el('atlas');
        if (!box) return;
        // A size of zero is the host hidden (a crossfade, the table on screen), not a real size: keep the last.
        if (this.W && (!box.clientWidth || !box.clientHeight)) return;
        if (this.atlas && this._active && this._turned !== mapTurned()) { this._turnSoon(); return; }
        const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
        this.W = Math.max(1, box.clientWidth || 0); this.H = Math.max(1, box.clientHeight || 0); this.dpr = dpr;
        this.canvas.width = this.W * dpr; this.canvas.height = this.H * dpr;
        this.canvas.style.width = `${this.W}px`; this.canvas.style.height = `${this.H}px`;
        this.glLayer?.resize(this.W, this.H, dpr);
        if (this.atlas) {
            // Zoom stays relative to the whole-map fit, including an ease under way.
            const oldMapK = this.mapK;
            this.mapK = this._mapK();
            // A fitted map refits (the player appearing, full screen); otherwise z holds.
            // A glide under way keeps going, to the resized target.
            this._coverRead = null;
            const framed = this._refit === 'whole' || (this._refit === 'focus' && this.focus && !this._standsAlone());
            if (framed && this.focus) this._retarget(false);
            const refit = framed ? this._frameCamera() : this._refit === 'home' ? this._homeCamera() : null;
            const anim = this.motion.anim;
            if (anim) { anim.from = resizeCamera(anim.from, oldMapK, this.mapK); anim.to = refit || resizeCamera(anim.to, oldMapK, this.mapK); }
            this.motion.rescale(oldMapK, this.mapK);
            if (this.cam) this.cam = (!anim && refit) || resizeCamera(this.cam, oldMapK, this.mapK);
        }
        this._settled();
    }

    // ---- frame ----

    _dirty() {
        this._full = true;
        this._pulse();
    }

    /** A frame for the playing ring's pulse alone: the last full frame is redrawn from its copy. */
    _pulse() {
        if (this._queued || !this._active) return;
        this._queued = true;
        raf((now) => { this._queued = false; if (this._active) this._frame(now ?? performance.now()); });
    }

    // ---- DOM layer: name hit targets, keyboard focus ----

    _buildDom(view = null) {
        const dom = this.el('atlasDom');
        if (!dom) return;
        dom.classList.remove('is-moving');
        if (!this.atlas || !this.cam) { dom.innerHTML = ''; this._domTargets = []; return; }
        view ||= this._visible(performance.now());
        // A name the keys moved to keeps its focus through the rebuild.
        const kf = this._keyFocus(), kept = kf ? kf.dataset?.id || kf.dataset?.outside : null;
        const targets = [];
        const f = this.focus;
        // Tab walks the selection, then every ring in order.
        const rings = f && this.ring ? [...this.ring.depth].filter(([, d]) => d > 0).sort((a, b) => a[1] - b[1]).map(([i]) => this.atlas.nodes[i].id) : [];
        // Each target covers the node and, when it is drawn, its name.
        const button = (it, { tab = false, name } = {}) => {
            const r = Math.max(8, (it.r || 0) + 3), box = this._labels?.get(it.id);
            let x0 = it.sx - r, x1 = it.sx + r, y0 = it.sy - r, y1 = it.sy + r;
            if (box) { x0 = Math.min(x0, box.x0); x1 = Math.max(x1, box.x1); y0 = Math.min(y0, box.y0); y1 = Math.max(y1, box.y1); }
            const why = f ? whyLine(f.hood.get(it.id)?.reasons) : '';
            const label = `${name || it.name}, ${it.type}${why ? `, ${why}` : ''}`;
            const style = `left:${Math.round(x0)}px;top:${Math.round(y0)}px;width:${Math.round(x1 - x0)}px;height:${Math.round(y1 - y0)}px`;
            targets.push({ id: it.id, x: it.sx, y: it.sy });
            return `<button type="button" class="atlas-hit" data-hint="off" data-id="${escapeHtml(it.id)}" style="${style}" tabindex="${tab ? 0 : -1}" aria-label="${escapeHtml(label)}"></button>`;
        };
        const parts = [];
        if (f) {
            const own = view.byId.get(f.id) || (view.focusScreen && { id: f.id, type: f.type, name: f.name, sx: view.focusScreen.x, sy: view.focusScreen.y, r: view.focusScreen.r });
            if (own) parts.push(button(own, { tab: true }));
            for (const id of rings) { const it = view.byId.get(id); if (it) parts.push(button(it, { tab: true })); }
        }
        for (const a of this.homeGraph?.anchors || []) { const it = view.byId.get(a.id); if (it) parts.push(button(it, { tab: true })); }
        if (this.discover) {
            for (const o of this.layer.screen.filter((x) => (x.fade ?? 1) >= 0.5).sort((a, b) => (b.node.rank ?? b.node.score ?? 0) - (a.node.rank ?? a.node.score ?? 0))) {
                const label = `${o.name}, ${(OUTSIDE_TYPE_WORD[o.type] || '').toLowerCase()}, ${this.layer.stateWords(o.node)}`;
                const r = Math.max(8, o.r + 3), box = this._labels?.get(o.id);
                let x0 = o.sx - r, x1 = o.sx + r, y0 = o.sy - r, y1 = o.sy + r;
                if (box) { x0 = Math.min(x0, box.x0); x1 = Math.max(x1, box.x1); y0 = Math.min(y0, box.y0); y1 = Math.max(y1, box.y1); }
                targets.push({ id: o.id, outside: true, x: o.sx, y: o.sy });
                parts.push(`<button type="button" class="atlas-hit" data-hint="off" data-outside="${escapeHtml(o.id)}" style="left:${Math.round(x0)}px;top:${Math.round(y0)}px;width:${Math.round(x1 - x0)}px;height:${Math.round(y1 - y0)}px" tabindex="0" aria-label="${escapeHtml(label)}"></button>`);
            }
        }
        for (const id of (this._labels || new Map()).keys()) {
            const it = view.byId.get(id);
            if (it && !rings.includes(id) && id !== f?.id && !(this.homeGraph?.anchors || []).some((a) => a.id === id)) parts.push(button(it));
        }
        dom.innerHTML = parts.join('');
        this._domTargets = targets;
        if (kept) [...dom.querySelectorAll('.atlas-hit')].find((b) => (b.dataset.id || b.dataset.outside) === kept)?.focus({ preventScroll: true });
    }

    /** The name the keys moved to; a name a click focused (Chrome focuses buttons on click) is not one. */
    _keyFocus() {
        const dom = this.el('atlasDom'), b = document.activeElement;
        if (!dom || !b || !dom.contains(b)) return null;
        return b.matches?.(':focus-visible') === false ? null : b;
    }

    /** An arrow key: focus the nearest name that way, from the focused name, the hovered node, the selection or the centre. */
    _arrow(key) {
        const dom = this.el('atlasDom'), targets = this._domTargets || [];
        if (!dom || !targets.length) return false;
        const b = this._keyFocus();
        const at = (id) => targets.find((t) => t.id === id);
        const from = (b && at(b.dataset.id || b.dataset.outside))
            || (this.hover && { id: this.hover.id, x: this.hover.sx, y: this.hover.sy })
            || (this.focus && at(this.focus.id))
            || { id: null, x: this.W / 2, y: this.H / 2 };
        const id = arrowTarget(from, targets.filter((t) => t.id !== from.id), key);
        const next = id && [...dom.querySelectorAll('.atlas-hit')].find((x) => (x.dataset.id || x.dataset.outside) === id);
        if (!next) return false;
        next.focus({ preventScroll: true });
        return true;
    }

    // ---- hover card ----

    /** The hover card: the hovered node's name, kind and why it is near the subgraph's centre. */
    _showTip(target) {
        const tip = this.el('atlasTip');
        if (!target) { tip.hidden = true; return; }
        const f = this.focus;
        const outside = target.kind === 'outside' ? target.node : null;
        // Only the first ring has reasons: only it gets the why line.
        const why = outside ? whyLine(outside.reasons) : f && target.id !== f.id ? whyLine(f.hood.get(target.id)?.reasons) : '';
        const type = outside ? OUTSIDE_TYPE_WORD[outside.type] || '' : TYPE_WORD[target.type] || '';
        const html = `<div class="atlas-tip-name">${escapeHtml(target.name)}${type ? ` <span>${escapeHtml(type)}</span>` : ''}</div>${why ? `<div class="atlas-tip-why">${escapeHtml(why)}</div>` : ''}`;
        if (tip.innerHTML !== html) tip.innerHTML = html;
        tip.hidden = false;
        const left = Math.min(target.sx + 12, this.W - 270), top = Math.max(8, target.sy - 10);
        tip.style.left = `${Math.max(8, left)}px`; tip.style.top = `${top}px`;
    }

    // ---- hit-testing ----

    /** What is under a screen point. `touch`: a finger, whose nearest node wins outright (no ranking by selection or name). */
    _hitAt(sx, sy, { touch = false } = {}) {
        if (!this.atlas || !this.cam) return null;
        for (const s of [...(this._albumSpots || [])].reverse()) {
            if (Math.hypot(s.x - sx, s.y - sy) <= s.r + 4) return { kind: 'album', album: s.album, id: s.album.id, type: s.album.type || 'album', name: s.album.name, sx: s.x, sy: s.y, r: s.r };
        }
        if (this.discover) { const o = this.layer.hitAt(sx, sy); if (o) return o; }
        // A named area's word, over the marks it names.
        const area = this._areaAt(sx, sy);
        if (area) return area;
        const link = this._linkAt(sx, sy, touch);
        const view = this._lastView || this._visible(performance.now());
        // Just outside the playing artist's mark, its ring: the playing track.
        const ring = this._ring(), ringed = ring && view.byId.get(ring.id);
        if (ringed) {
            const d = Math.hypot(ringed.sx - sx, ringed.sy - sy);
            if (d > ringed.r + ATLAS.ringHitInner && d <= ringed.r + ATLAS.ringHitOuter) return { kind: 'ring', id: this._playingId(), sx: ringed.sx, sy: ringed.sy };
        }
        // An off-atlas selection's soft dot counts as the selection.
        const fs = view.focusScreen, f = this.focus;
        const soft = f && fs && !fs.item ? { id: f.id, type: f.type, name: f.name, sx: fs.x, sy: fs.y, r: fs.r } : null;
        // Ranked, then nearest: the selection and its rings, then the named, then the rest.
        // A finger covers several marks at once, so a tap takes the nearest mark, whatever its rank;
        // a name counts only off every mark.
        const named = new Set((this._placedNames || []).map((p) => p.id));
        const tier = (c) => (c === soft || (f && (c.id === f.id || c.id === f.host || this.ring?.set.has(c.i))) ? 0 : named.has(c.id) ? 1 : 2);
        const all = soft ? [...view.list, soft] : view.list;
        const hit = pickNearest(all, sx, sy, { pad: ATLAS.hitPad, minPx: ATLAS.hitMinPx, tier: touch ? () => 0 : tier });
        // Three or more about equally near: a crowded spot (a tap there zooms in, a press pans). The selection and its rings never are.
        const crowded = Boolean(hit && tier(hit) > 0 && crowdAt(all, sx, sy) >= 3);
        // An end of the lines wins over them; any other mark only where the pointer is on it, or nearer it than a line.
        const mark = hit ? { kind: 'node', ...hit, crowded } : null, end = Boolean(hit && tier(hit) === 0);
        if (hit && (touch || end)) return markOrLink(mark, link, sx, sy, { end });
        // A shown name picks its node.
        for (const p of this._placedNames || []) {
            const b = p.box;
            if (sx < b.x0 || sx > b.x1 || sy < b.y0 || sy > b.y1) continue;
            const it = view.byId.get(p.id) || (soft && p.id === soft.id ? soft : null);
            if (it) return { kind: 'node', ...it };
        }
        return markOrLink(mark, link, sx, sy);
    }

    /** The pick's line under a screen point (link-hit.js), of those drawn in the last frame and not under a card; or null. */
    _linkAt(sx, sy, touch = false) {
        if (!this.focus || this.viz?.on || !this._linkCurves?.length) return null;
        return hitLink(this._linkCurves, sx, sy, { touch, bounds: { x0: 0, y0: 0, x1: this.W, y1: this.H }, covers: this._chrome() });
    }

    /** A line pressed: why the pair connects, by the spot. The pick, the camera, the trail and the music stay as they are. */
    _openLink(hit) {
        const f = this.focus, node = this.atlas.byId.get(hit.id), record = node && this.ring?.of.get(node.i);
        const curve = this._linkCurves.find((c) => c.id === hit.id);
        if (!f || !record || !curve) return;
        this.linkCard ||= new LinkSummary({ host: this.el('atlas'), onInfo: (id) => this._linkInfo(id), onClose: () => this._dirty() });
        this._linkSpot = { of: f.id, s: hit.s };
        const colour = (id) => { const n = this.atlas.byId.get(id); return n ? this.fills?.[n.i] || null : null; };
        this.linkCard.show({ from: { type: f.type, name: f.name || '', colour: colour(f.id) }, to: { type: node.type, name: node.name, colour: colour(node.id) }, record, ...this._linkPlace(curve.q, hit.s) });
        this._linkHover?.point(null); // the summary lights its own line
        this._dirty();
    }

    /** Where the summary stands for a spot `s` of the line `q`: in the clear part of the map, on an upright phone along the top of the map's tools. */
    _linkPlace(q, s) { const { bottom, right } = this._panelInset(); return { at: curvePoint(q, s), ends: [curvePoint(q, 0), curvePoint(q, 1)], free: this._freeRect(), bottom, docked: PHONE && !right && bottom > 0 }; }

    /** Each frame while it is up: the summary stays by its line, and goes with it (another pick, a relationship or Links off). */
    _placeLinkCard() {
        if (!this.linkCard?.open) return;
        const curve = this._linkSpot.of === this.focus?.id && this._linkCurves.find((c) => c.id === this.linkCard.id);
        if (curve) this.linkCard.place(this._linkPlace(curve.q, this._linkSpot.s)); else this.linkCard.close();
    }

    /** Every reason of the pair: the pick's own Info, its connection open with the keys on it. */
    _linkInfo(id) {
        if (this.peek) this.endPeek({ quiet: true });
        this.showInfo();
        this.app.panel?.showConnection?.(id, this.focus?.id);
    }

    /**
     * A selection's album or track dot clicked: it becomes the selection. The viewer holds no
     * track's own map (its snapshot leaves them out), so there a track opens in Info instead.
     */
    _satellite(item) {
        if (VIEWER && item.type === 'track') {
            const track = this._track(String(item.id).replace(/^track:/, ''));
            if (track) this.app.panel?.open(track, null, { focus: false });
            return undefined;
        }
        return this.focusOn(item.id);
    }

    _setHover(hit) {
        const before = this.hover?.id;
        this.hover = hit && (hit.kind === 'node' || hit.kind === 'outside' || hit.kind === 'album') ? hit : null;
        this._linkHover ||= linkHover((id) => { this._litLink = id; this._dirty(); this.app.panel?.markConnection?.(id || this.hover?.id || null); });
        this._linkHover.point(hit?.kind === 'link' ? hit.id : null);
        this.canvas.style.cursor = hit ? 'pointer' : '';
        this._showTip(this.hover);
        if (before !== this.hover?.id) { this._labels = null; this._dirty(); this.app.panel?.markConnection?.(this.hover?.id || null); if (this.discover) this.app.discoverPanel?.point?.(this.hover?.id || null); }
    }

    /** Something named off the map (a search match under the cursor) pointed out where it is, as a hover does; the camera stays. */
    hint(id) {
        const n = id && this.atlas ? this.atlas.byId.get(id) : null;
        const it = n ? (this._lastView?.byId.get(id) || null) : null;
        if (!it && !this._hinting) return;
        this._hinting = Boolean(it);
        this._setHover(it ? { kind: 'node', ...it } : null);
    }

    // ---- actions ----

    /** A click on Discover's map, Info open or not: a node is a step of the walk, the centre opens Info, empty ground clears. */
    _activateDiscover(hit, { info = MAC } = {}) {
        if (!hit) { if (this.route?.focus) this.cleared.clear(); return undefined; }
        // Any click to another node is a step on the map: the selection bar's trail keeps it.
        if (hit.id && hit.id !== this.focus?.id) this.bar.markStep(this.focus?.id);
        if (hit.kind === 'node' && hit.id === this.focus?.id) return this.showInfo();
        const id = hitId(hit);
        if (info && id) this._infoOn(id);
        if (hit.kind === 'outside') this.layer.walkTo(hit);
        else if (id) return this.focusOn(id);
        // A release you don't own is picked, not walked to: nothing lands later, so Info opens now.
        if (info && this.layer.picked?.id === id) { this._rise = null; this.wantPanel = false; this.showInfo(); }
        return undefined;
    }

    /** The look a hit makes: a node, an album or track dot (held by the centre it hangs off), or the playing ring's track. */
    _hitLook(hit) {
        if (hit.kind === 'album') return hit.album?.outside ? null : { id: hit.album.id, type: hit.album.type || 'album', name: hit.album.name, host: this.focus?.id || null };
        if (hit.kind === 'ring') return hit.id ? { id: hit.id, type: 'track', host: this._ring()?.id || null } : null;
        return hit.kind === 'node' && hit.id ? { id: hit.id, type: hit.type, name: hit.name } : null;
    }

    /** What a click on Collection's map does (lookClick), for `hit` (null: empty ground). */
    _lookAct(hit) {
        const look = hit ? this._hitLook(hit) : null;
        return lookClick({ hitId: look?.id || null, centreId: this.focus?.id || null, lookId: this.peek?.id || null, phone: PHONE });
    }

    // ---- wiring ----

    _on(target, type, fn, opts) { target.addEventListener(type, fn, opts); this._listeners.push([target, type, fn, opts]); }

    _wire() {
        const root = this.el('atlas');
        this._wirePointer(root);
        this._wireDom();
        this._wireControls();
        this._wireUpdates();
        if (globalThis.ResizeObserver) { this.resizeObserver = new ResizeObserver(() => { this._resize(); this._dirty(); }); this.resizeObserver.observe(root); }
        // The line under the search card (the filter's words, the trail) grows and goes: the free part of the map with it.
        const line = document.getElementById('filterLine');
        if (globalThis.ResizeObserver && line) { this._coverObserver = new ResizeObserver(() => this._coverMoved()); for (const el of [line, document.getElementById('atlasLine')]) if (el) this._coverObserver.observe(el); }
        // Info's card, sheet or side panel settled at a new size: frame the selection in what is left.
        // A peek keeps the camera where it is.
        if (PHONE || MAC) this._on(document, 'info-inset', () => this._sheetMoved());
        if (PHONE) {
            this._on(document, 'phone-back', () => this._syncBack());
            this._syncBack();
        }
    }

    /**
     * A pinch or a mouse wheel zooms, a trackpad scroll pans; drag empty ground to pan (a flick coasts), a node to pull it and
     * its links; hover; click to select or clear, double-click a node to play it (elsewhere, to zoom in); right-click a node for its menu; + = − for more or
     * less, [ ] to zoom, 0 to re-centre, Home for the whole map, and p for the playing track;
     * arrows move between names, Space on one does what a click does, Enter what a double-click does.
     */
    _wirePointer(root) {
        const local = (e) => localPoint(e, root);
        // Pointer events come from the canvas and the name targets above it; the controls keep their own.
        const onMap = (e) => !e.target.closest?.('.atlas-top, .atlas-note, .atlas-tip');
        const pointers = new Map();
        let lastWheel = null, gesture = null;
        this._on(root, 'wheel', (e) => {
            if (!this.cam || !onMap(e)) return;
            e.preventDefault();
            // Safari pinches through gesture events; a ctrl-wheel during one is the same pinch.
            if (gesture !== null && e.ctrlKey) return;
            const now = performance.now(), kind = wheelIntent(e, lastWheel, now), unit = e.deltaMode === 1 ? 16 : 1;
            lastWheel = { kind, at: now };
            if (kind === 'pan') return this._panBy(e.deltaX * unit, e.deltaY * unit);
            const p = local(e);
            this._zoom(wheelFactor(e.deltaY * unit, e.ctrlKey), p.x, p.y);
        }, { passive: false });
        // Safari's trackpad pinch (a touch pinch is the pointers' own, below).
        this._on(root, 'gesturestart', (e) => { e.preventDefault(); gesture = 1; });
        this._on(root, 'gesturechange', (e) => {
            e.preventDefault();
            if (!this.cam || gesture === null || pointers.size) return;
            const p = local(e);
            this._zoom(e.scale / gesture, p.x, p.y);
            gesture = e.scale;
        });
        this._on(root, 'gestureend', (e) => { e.preventDefault(); gesture = null; });
        let pinch = null, down = null;
        // A pulled node and what it tugged ease back to their spots on release.
        const endDrag = (drag) => {
            if (drag?.node && drag.started) { this.tug.release(performance.now()); this._settled(); }
        };
        // What is drawn under the pointer wins; a name target counts only off every shape.
        const hitFor = (e, p) => {
            const hit = this._hitAt(p.x, p.y, { touch: e.pointerType === 'touch' });
            if (hit) return hit;
            const b = e.target.closest?.('.atlas-hit');
            const o = b?.dataset.outside && this.layer.screen.find((x) => x.id === b.dataset.outside);
            if (o) return { kind: 'outside', ...o };
            const it = b && this._lastView?.byId.get(b.dataset.id);
            return it ? { kind: 'node', ...it } : null;
        };
        this._on(root, 'pointerdown', (e) => {
            if (!this.cam || !onMap(e) || e.button > 0) return;
            root.setPointerCapture?.(e.pointerId);
            // Any input takes over from a glide or a coast where it is; a press that stops a coast is no tap.
            const coasting = Boolean(this.motion.fling);
            if (this.motion.anim) this._refit = null; // held on its way, it is on no framing
            this.motion.stop();
            pointers.set(e.pointerId, local(e));
            // A second finger makes it a pinch: it can no longer end in a click or a drag.
            if (pointers.size > 1) {
                const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y);
                endDrag(this._drag); this._drag = null; down = null;
                return;
            }
            const p = local(e), hit = hitFor(e, p), touch = e.pointerType === 'touch' || e.pointerType === 'pen';
            down = { ...pressOf({ x: p.x, y: p.y, hit, pointerType: e.pointerType, coasting }), touch, edge: touch && this._edgeOpens(p.x) };
            this._drag = this._dragFor(hit, p, touch);
            // A long press on a node: Info on it (it becomes the selection). Not on a press that stopped a coast.
            clearTimeout(this._longTimer);
            const pressed = down;
            if (!VIEWER && !down.stopped && hit && (hit.kind === 'node' || hit.kind === 'album') && !(hit.crowded && touch)) this._longTimer = setTimeout(() => {
                if (down !== pressed || pressed.moved || pointers.size !== 1) return;
                pressed.long = true;
                this._longPress(hit);
            }, ATLAS.longPressMs);
        });
        this._on(root, 'pointermove', (e) => {
            const p = local(e);
            if (!pointers.size && !onMap(e)) return;
            if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
            if (pinch && pointers.size === 2) {
                const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
                this._refit = null; this._handsOn();
                this.cam = zoomAt(this.cam, this.mapK, d / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2, this.W, this.H);
                pinch = d; this._moving(); return;
            }
            const drag = this._drag;
            if (down?.swiped) return;
            if (drag && down) {
                if (!down.moved && pastThreshold(down, p, down.slop)) { down.moved = true; clearTimeout(this._longTimer); }
                if (!down.moved) return;
                // In from the right edge: Info's drawer, not a pan. Any other way it is the map's.
                if (down.edge) {
                    const way = edgeSwipe(p.x - down.x, p.y - down.y);
                    if (way === 'open') { down.swiped = true; this._drag = null; this.app.infoButton?.open(); return; }
                    if (way === 'wait') return;
                    down.edge = false;
                }
                if (drag.node) { this._dragNode(drag, p); return; }
                this._refit = null; this._handsOn();
                this.cam = this._clampCam({ ...drag.cam, cx: drag.cam.cx - (p.x - drag.x) / this.cam.k, cy: drag.cam.cy - (p.y - drag.y) / this.cam.k });
                drag.samples.push({ x: p.x, y: p.y, t: performance.now() });
                if (drag.samples.length > 8) drag.samples.shift();
                this._moving();
                return;
            }
            if (!hovers(e.pointerType)) return;
            if (!this._hoverQueued) {
                this._hoverQueued = true;
                raf(() => { this._hoverQueued = false; if (this._active) this._setHover(hitFor(e, p)); });
            }
        });
        const up = (e) => {
            pointers.delete(e.pointerId);
            const pinching = pinch !== null;
            if (pointers.size < 2) pinch = null;
            if (pointers.size) {
                // The finger left of a pinch pans on from where it is; lifting it is no tap.
                if (pinching && pointers.size === 1) {
                    const p = [...pointers.values()][0];
                    down = { ...pressOf({ x: p.x, y: p.y }), moved: true };
                    this._drag = this._dragFor(null, p);
                }
                return;
            }
            // The last finger of a pinch only ends it.
            if (!down) return;
            clearTimeout(this._longTimer);
            const drag = this._drag; this._drag = null;
            endDrag(drag);
            // A press the browser cancelled (it took the gesture over) is no click; a long press was Info.
            if (down.long) { down = null; return; }
            if (!down.moved) { if (e.type === 'pointerup' && !down.stopped) this._tap(down, e); }
            else {
                // A flick keeps the map going, slowing to a stop.
                if (drag?.samples && e.type === 'pointerup') this.motion.flingAt(releaseVelocity(drag.samples, performance.now()), performance.now());
                this._moving();
            }
            down = null;
        };
        this._on(root, 'pointerup', up);
        this._on(root, 'pointercancel', up);
        // Right-click a node: the table row's menu, on its tracks.
        if (!VIEWER) this._on(root, 'contextmenu', (e) => {
            if (!this.cam || !onMap(e)) return;
            const node = this._hitNode(hitFor(e, local(e)));
            if (!node) return;
            const ids = nodeTracks({ node, lit: this._litTracks || [], tracks: this._tracks || [] }).map((t) => String(t.id));
            if (!ids.length) return;
            e.preventDefault();
            this.app._openRowContextMenu?.({ trackIds: ids, x: e.clientX, y: e.clientY, source: 'Map' });
        });
        this._on(root, 'pointerleave', () => { if (!this._drag) this._setHover(null); });
        this._on(document, 'keydown', (e) => {
            // Chrome's autofill sends a keydown with no key.
            if (!this._active || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typeof e.key !== 'string') return;
            // Typing, the detail panel and open dialogs keep their keys, as in app.js.
            if (e.target?.closest?.('input,textarea,select,[contenteditable="true"],.detail-panel')) return;
            if (document.querySelector('.bte-open, .tr-open, .enrich-backdrop')) return;
            if (this.bar.key(e)) { e.preventDefault(); return; }
            const act = keyAction(e.key);
            if (act?.whole) { this.fitAll(); e.preventDefault(); }
            if (act?.zoom) { this._zoomBy(act.zoom); e.preventDefault(); }
            // Arrows and Enter are the map's only with focus on the page or the map, not in a list beside it.
            const here = !e.target || e.target === document.body || e.target === document.documentElement || Boolean(root.contains?.(e.target));
            if (here && e.key.startsWith('Arrow') && !e.shiftKey && this._arrow(e.key)) e.preventDefault();
            // Enter while peeking steps to the peeked node (a name a click focused counts as none).
            if (here && e.key === 'Enter' && this.peek && !e.shiftKey && !this._keyFocus() && !e.target?.closest?.('button:not(.atlas-hit), a, [role="button"]')) { e.preventDefault(); this.stepToPeek(); return; }
            // Enter with no name focused plays the selection.
            if (here && e.key === 'Enter' && !VIEWER && !e.shiftKey && this.focus && !this.focus.outside && !e.target?.closest?.('.atlas-hit, button, a, [role="button"]')) { e.preventDefault(); this.playNode(this.focus); }
        });
    }

    /** Does a finger down at `x` start Info's swipe: near the right edge, with something for Info to show? */
    _edgeOpens(x) { return PHONE && x > this.W - EDGE_PX && Boolean(this.app.infoButton && this.bar.shown()); }

    /** What a press starts: pulling a node (not under reduced motion), else a pan. */
    _dragFor(hit, p, touch = false) {
        if (dragKind(hit, { reduced: this.reduced, touch }) === 'node') {
            const w = toWorld(this.cam, this.W, this.H, p.x, p.y), i = hit.n.i;
            return { node: hit.id, i, hit, gx: w.x - this.settle.x[i], gy: w.y - this.settle.y[i] };
        }
        return { cam: { ...this.cam }, x: p.x, y: p.y, samples: [{ x: p.x, y: p.y, t: performance.now() }] };
    }

    /** A pulled node follows the pointer; its strongest shown links follow a little, and nearby nodes make room. */
    _dragNode(drag, p) {
        if (!drag.started) {
            drag.started = true;
            this.tug.start(drag.i, this._tugLinks(drag.i), performance.now());
            this._setHover(drag.hit);
            this._moving();
        }
        const w = toWorld(this.cam, this.W, this.H, p.x, p.y);
        this.tug.move(w.x - drag.gx, w.y - drag.gy);
        this._dirty();
    }

    /** A node's shown links, strongest first ([j, score]). */
    _tugLinks(i) {
        const s = this.settle, nodes = this.atlas.nodes;
        return [...(this.atlas.adjacency.get(i) || [])].sort((a, b) => b[1] - a[1] || a[0] - b[0])
            .filter(([j]) => s.live[j] && s.want[j] && this.shows(nodes[j].type));
    }

    /** The DOM layer's name targets: Enter or Space activates, focus shows the hover card. */
    _wireDom() {
        const dom = this.el('atlasDom');
        this._on(dom, 'keydown', (e) => {
            const b = e.target.closest?.('.atlas-hit');
            if (e.key !== 'Enter' || !b || b.dataset.outside || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
            // A name a click focused, while peeking: Enter steps to the peeked node, as off the names.
            if (this.peek && !this._keyFocus()) { e.preventDefault(); this.stepToPeek(); return; }
            if (VIEWER) return;
            const it = this._lastView?.byId.get(b.dataset.id);
            if (!it) return;
            e.preventDefault();
            this.playNode(it);
        });
        this._on(dom, 'click', (e) => {
            const b = e.target.closest('.atlas-hit');
            if (!b || e.detail > 0) return; // a pointer click was handled on pointerup; this is Enter or Space
            e.preventDefault();
            if (b.dataset.outside) return this.layer.walkTo(this.layer.screen.find((x) => x.id === b.dataset.outside) || this.layer.find(b.dataset.outside));
            const it = this._lastView?.byId.get(b.dataset.id) || { id: b.dataset.id };
            this._click({ kind: 'node', ...it });
        });
        this._on(dom, 'focusin', (e) => {
            const b = e.target.closest('.atlas-hit');
            // A tap focuses a name on some phones: only a keyboard's focus shows the card.
            if (!b || b.matches?.(':focus-visible') === false) return;
            const o = b?.dataset.outside && this.layer.screen.find((x) => x.id === b.dataset.outside);
            if (o) return this._setHover({ kind: 'outside', ...o });
            const it = b && (this._lastView || this._visible(performance.now())).byId.get(b.dataset.id);
            if (it) this._setHover({ kind: 'node', ...it });
        });
        this._on(dom, 'focusout', () => this._setHover(null));
    }

    /**
     * Info's sheet or side panel settled (a phone): a selection it now covers glides into what is
     * left, at the zoom it has. The sheet hides while the table has the screen and comes back at
     * the size it had: the camera stays as it was left.
     */
    _sheetMoved() {
        const inset = this._panelInset(), was = this._sheetInset;
        this._sheetInset = inset;
        if (was && was.bottom === inset.bottom && was.right === inset.right) {
            // A resumed map can frame a pick while the tools are still in their old row.
            if (PHONE && this.focus) this._steer();
            return;
        }
        // The Mac's player came or went over the map's foot: as a change of size.
        if (MAC && was && was.bottom !== inset.bottom) this._resize();
        this._coverRead = null;
        if (was && inset.bottom <= was.bottom && inset.right <= was.right) this._homeAgain();
        this._dirty(); // names keep clear of what Info now covers, or come back where it left, though the camera stays
        // On Fit all or Focus the map is framed again in what is left; moved by hand, it stays unless what matters is now covered.
        if (this.focus && (this._refit === 'focus' || this._refit === 'whole')) { this._retarget(); this._steer(); return; }
        if (inset.right > (was?.right || 0)) this._clearOfInfo();
        else if (inset.right < (was?.right || 0)) this._backFromInfo();
    }

    /** Info's drawer closed over a map moved by hand: the camera goes back to where opening it moved it from, unless it has moved since. */
    _backFromInfo() {
        const b = this._beforeInfo, cam = this.motion?.anim?.to || this.cam;
        this._beforeInfo = null;
        if (!b || !cam || cam.k !== b.to.k || Math.hypot(cam.cx - b.to.cx, cam.cy - b.to.cy) * cam.k > 1) return;
        this._ease(b.from);
    }

    /** Info came over the map (the Mac's drawer; the side panel of a phone on its side): the look, else the selection, glides
     *  clear of it at the same zoom, only when it is under it. */
    _clearOfInfo() {
        const id = (this.peek || this.focus)?.id;
        const at = id ? this._nodeSpot(id) : null, cam = this.motion?.anim?.to || this.cam;
        if (!at || !cam) return;
        const inset = this._panelInset(), p = toScreen(cam, this.W, this.H, at.x, at.y);
        // Its name sits to its right: it counts as covered a little before the edge.
        const room = inset.right ? CLEAR_PX : 0, below = inset.bottom ? CLEAR_PX / 2 : 0;
        if (p.x < this.W - inset.right - room && p.y < this.H - inset.bottom - below) return;
        this._refit = null;
        const to = this._clampCam(shiftForPanel({ ...cam, cx: at.x, cy: at.y }, inset));
        this._beforeInfo = { from: { ...cam }, to };
        this._ease(to);
    }

    /** Random, re-centre, − and + (more or less), Night sky, Show (in the Filter band), full screen, the sources line's retries and the Collection | Discover toggle. */
    /** The phone's ‹ chip shows when there is an earlier in-app page; on a visitor's map, with none, it leaves for the snapshot. */
    _syncBack() {
        const b = this.el?.('atlasBack');
        if (!b) return;
        const exit = canGoBack() ? null : snapshotExit();
        // The app's bar keeps its place, faint with nowhere to go, so the bar never shifts.
        const none = !canGoBack() && !exit;
        b.disabled = none; b.hidden = false;
        const label = exit ? exit.label : 'Back';
        b.setAttribute('aria-label', label);
        b.title = label;
    }

    _wireControls() {
        if (this.el('atlasBack')) this._on(this.el('atlasBack'), 'click', () => {
            const exit = canGoBack() ? null : snapshotExit();
            if (exit) exit.go();
            else if (this.app.back) this.app.back();
            else history.back();
        });
        // The phone's List | Map switch, as the Mac's header has it.
        this._on(this.el('atlasRandom'), 'click', (e) => {
            const b = e.currentTarget;
            b.classList.remove('is-twinkle'); void b.offsetWidth; b.classList.add('is-twinkle');
            this.randomFocus();
        });
        // The viewer has no tab strip, so its Filter chip sits on the map.
        // Show › the kinds and Links: the Show menu's checkboxes.
        this._on(document, 'change', (e) => {
            const key = e.target?.dataset?.atlasShow;
            if (key) this._setShow({ [key]: e.target.checked });
        });
        // Zoom out and in: the camera only.
        for (const [id, frame] of [['atlasFit', () => this.fitAll()], ['atlasFocus', () => this.focusFrame()]]) if (this.el(id)) this._on(this.el(id), 'click', frame);
        this._syncFraming();
        if (this.el('atlasLine')) this._on(this.el('atlasLine'), 'click', (e) => this.app._onFilterLineClick?.(e));
        if (this.el('atlasFilterButton')) this._on(this.el('atlasFilterButton'), 'click', () => this.app._toggleBand?.());
        // A phone's map has no header: its Table | Map is the one switch, the table its kind's (on Discover, New Releases).
        if (this.discover) {
            const fresh = this.host?.querySelector('[data-new-releases]');
            if (fresh) this._on(fresh, 'click', () => this.app.navigate(freshRoute(this.app._route)));
            this._on(window, RELEASES_CHANGED, (e) => { if (e.detail?.dismissed?.length) this.layer.drop(e.detail.dismissed); else this._loadListed(); });
        }
        if (this.el('atlasTable')) this._on(this.el('atlasTable'), 'click', (e) => {
            const to = e.target.closest('[data-view-switch]')?.dataset.viewSwitch;
            if (!to || to === 'graph') return;
            slideView('graph', to);
            if (this.discover) this.app?.navigate?.(discoverRoute(false, this.app._route)); else this.app?._showAs?.(to);
        });
        for (const [id, dir] of [['atlasZoomOut', -1], ['atlasZoomIn', 1]]) if (this.el(id)) this._on(this.el(id), 'click', () => this._zoomBy(dir));
        if (this.el('atlasFavorites')) this._on(this.el('atlasFavorites'), 'click', () => this._setFavoritesOut(!(this._favoritesOut ??= readFavoritesOut())));
        if (this.el('atlasFull')) this._on(this.el('atlasFull'), 'click', () => this._setFull(!this.full));
        if (this.el('atlasSky')) this._on(this.el('atlasSky'), 'click', () => this.toggleSky());
        this._on(this.el('atlasStatus'), 'click', (e) => { const b = e.target.closest('[data-retry]'); if (b) this.layer.retry(b.dataset.retry); });
        this._on(document, 'fullscreenchange', () => { if (!document.fullscreenElement && this.full) this._setFull(false, { fromBrowser: true }); });
    }

    /** A resize found the phone turned: the map is built again on the next frame, outside the resize observer's own pass. */
    _turnSoon() {
        if (this._turning) return;
        this._turning = true;
        requestAnimationFrame(() => {
            if (this._turning && this._active && this.atlas && this._turned !== mapTurned()) this._turnMap();
            this._turning = false;
        });
    }

    /** What a map built again picks up (home): the camera as it is now. */
    _carry(cam = this.motion.anim?.to || this.cam) {
        return cam ? { cam: { ...cam }, mapK: this.mapK, refit: this._refit, at: performance.now(), focusId: this.focus?.id ?? null } : null;
    }

    /**
     * The phone turned between upright and on its side (phone.js's mapTurned): the map is built
     * again in the other frame (turnAtlas), on the same selection, step and zoom against the
     * whole-map fit, the camera's centre through the same turn.
     */
    _turnMap() {
        this._turning = false;
        const route = this.route, cam = this.motion.anim?.to || this.cam;
        const carry = cam ? this._carry(turnCamera(cam, this._turned)) : null;
        this.teardown();
        this._handoff = carry;
        return this.render(route);
    }

    /** What changes under the graph: provider jobs, the skin, favorites and the player. */
    _wireUpdates() {
        if (this.discover && this.app.discogsQueue?.onJobDone) {
            this._unsubscribeJobs = this.app.discogsQueue.onJobDone((job) => {
                const watch = this.layer.watchIds();
                if ((job?.entityIds || []).some((id) => watch.has(id))) this.layer.refresh();
            });
        }
        // A skin change re-reads the colours; Night sky follows the skin only until it is chosen.
        const reskin = () => { this._applySky(readSky(undefined, skinIsDark())); this._readColours(); };
        this._on(document, 'skin-changed', reskin);
        // A star given or taken in Info: ☆ follows.
        this._on(document, 'favorites-changed', () => {
            if (this.route?.fav) this._syncLit(); else this._readFavorites();
            if (!this.focus) this.applyRoute(this.route);
        });
        const dark = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
        if (dark?.addEventListener) this._on(dark, 'change', reskin);
        // Discover: Info closed (Esc, ⓘ, `i`, ×) or turned to another tab ends the peek. A look outlives Info.
        this._unsubscribeSlot = this.app.rightSlot?.onChange?.(() => { if (this.discover && this.peek && !this._infoShowing()) this.endPeek(); }) || null;
        const player = this.app.audioPlayer;
        if (player?.subscribe) {
            const state = () => `${this._playingId()}|${Boolean(player.isPlaying)}`;
            let last = state();
            this._unsubscribePlayer = player.subscribe(() => {
                const now = state();
                if (now === last) return;
                const from = last.split('|')[0], to = now.split('|')[0];
                last = now;
                // Play, pause or a new track: the ring follows.
                if (from !== to) { this._labels = null; this._followPlaying(from, to); }
                this._dirty();
            });
        }
    }

    // ---- Night sky, full screen ----

    /** Night sky or Light: the graph's own ground and ink (`.is-night`), and the toggle's icon and title. */
    _applySky(sky) {
        this.night = sky === 'night';
        this.el?.('atlas')?.classList.toggle('is-night', this.night);
        const btn = this.el?.('atlasSky');
        if (!btn) return;
        const label = this.night ? 'Light' : 'Night sky';
        btn.setAttribute('aria-pressed', String(this.night));
        btn.setAttribute('aria-label', label); btn.title = label;
        btn.innerHTML = this.night ? SUN : MOON;
    }

    /** Night sky on or off (its button, and any other control for it). */
    toggleSky() { this._applySky(writeSky(this.night ? 'light' : 'night')); this._readColours(); }

    /** Map settings open or shut, as the sliders do. */
    toggleSettings() { return this.settings?.toggle(); }

    /** A toggle changed: what is drawn, its names and its hit targets follow (nothing moves). */
    _redraw() {
        this._albumsFor = null;
        this.hover = null;
        this._labels = null; this._domPending = true;
        this._dirty();
    }

    /** Full screen, for the visualizer: the graph takes the window (the sidebar and header step aside), in the browser's full screen when it allows it. */
    _setFull(on, { fromBrowser = false } = {}) {
        on = Boolean(on);
        if (on === Boolean(this.full)) return;
        this.full = on;
        document.body.classList.toggle('atlas-full', on);
        if (fromBrowser) return;
        const root = document.documentElement;
        if (on && !document.fullscreenElement) root.requestFullscreen?.().catch(() => { /* the window stays as it is; the layout still goes full */ });
        if (!on && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    }

    /**
     * A click. On Collection's map (lookClick) a node, an album or track dot, or the playing ring
     * becomes the subgraph's centre; the centre opens Info (ending any look); empty ground ends a
     * look and no more (on a phone, with no look up, it leaves the subgraph). Discover keeps its own
     * (_activateDiscover).
     */
    _click(hit, { info = MAC && !this._gigStays() } = {}) {
        if (hit?.kind === 'link') return this._openLink(hit);
        // A summary up: a click elsewhere puts it away, and on empty ground does no more.
        if (this.linkCard?.close() && !hit) return undefined;
        if (this.gig) {
            const look = hit && this._hitLook(hit);
            return look ? this.peekAt(look, { glide: false, info }) : this.endPeek();
        }
        if (this.discover) return this._activateDiscover(hit, { info });
        const act = this._lookAct(hit);
        if (act === 'end') return this.endPeek();
        if (act === 'leave') { if (this.peek) this.endPeek({ quiet: true }); return this.cleared.clear(); }
        // The centre: a look up ends, and Info opens on the centre.
        if (act === 'info') { if (this.peek) this.endPeek({ quiet: true }); return this._gigStays() ? undefined : this.showInfo(); }
        if (act !== 'focus') return undefined;
        // One click makes it the centre; the map stops following the music until the cover or `p`.
        const look = this._hitLook(hit);
        if (!look?.id) return undefined;
        this._handsOn();
        if (this.focus?.id) this.bar.markStep(this.focus.id);
        // The clicked node is what the card and Info name from now on: a look up (home's pick,
        // the playing track) ends, even with no subgraph before it.
        if (this.peek) this.endPeek({ quiet: true });
        if (info) this._infoOn(look.id);
        return this.focusOn(look.id);
    }

    /**
     * On the Mac a click on a mark opens Info on it, also when it was closed on purpose (U3): now, or once `id`
     * is the selection. A phone's waits to be asked for, and the gig panel keeps its place (_gigStays).
     */
    _infoOn(id) { this.wantPanel = true; this.riseOn(id); }

    /** The gig panel is open: a click selects, and the panel stays until `i` asks for Info (U3). */
    _gigStays() { return MAC && Boolean(this.app.rightSlot?.shows?.('gig')); }

    /**
     * Info is closed: it waits out the double-click time, as a double-click plays and leaves it closed (U3). The
     * selection doesn't wait. In the viewer, which plays nothing, only where Info would cover the second click.
     */
    _infoHolds(down) { return MAC && !this._gigStays() && Boolean(hitId(down.hit)) && !this._infoShowing() && (!VIEWER || down.x > this.W - INFO_WIDTH); }

    /** A long press on a node: it becomes the selection, and Info rises on it. */
    _longPress(hit) {
        if (this.gig) { const look = this._hitLook(hit); if (look) this.peekAt(look, { info: true, glide: false }); return; }
        if (this.discover) { if (hit.kind === 'node') this.selectAndShow(hit); return; }
        const look = this._hitLook(hit);
        if (!look?.id) return;
        this._handsOn();
        if (look.id === this.focus?.id) { if (this.peek) this.endPeek({ quiet: true }); this.showInfo(); return; }
        if (this.focus?.id) this.bar.markStep(this.focus.id);
        if (this.peek) this.endPeek({ quiet: true });
        this.wantPanel = true;
        this.riseOn(look.id);
        this.focusOn(look.id);
    }

    /**
     * The map follows the music (a look on the playing track moves with it) until it is touched: a
     * click on a node, a drag, a pinch, a scroll or a zoom. The cover and `p` follow it again
     * (lookAtPlaying).
     */
    _handsOn() { this.withMusic = false; this._walkFollow = false; }

    /** Does this click wait out the double-click time: Info opening, empty ground leaving the subgraph, Discover clearing? */
    _waits(hit) {
        // A line's summary waits too: a double-click there zooms, as beside it.
        if (hit?.kind === 'link' || (!hit && this.linkCard?.open)) return true;
        if (this.discover) return hit ? hit.kind === 'node' && hit.id === this.focus?.id : Boolean(this.route?.focus);
        return lookWaits(this._lookAct(hit));
    }

    /**
     * A click or tap. A second one soon after, close by, is a double-click: on a node it plays the
     * music round it (play-around.js; a phone's double tap walks from it, walk-from.js), on a release you don't own (Discover) it previews it; in the viewer, and
     * elsewhere, it zooms. A click on a node makes it the centre at once, so a double-click on one
     * selects it with its first click and walks with its second; opening Info and leaving wait out
     * the double-click time. A finger on a crowded spot zooms in. A named area glides into it.
     */
    _tap(down, e) {
        // A named area glides into it, and is no first half of a double tap.
        if (down.hit?.kind === 'area') { clearTimeout(this._clickTimer); this._clickTimer = null; this._lastTap = null; return this._glideToArea(down.hit.area); }
        // When the finger lifted, not when this ran: a slow first tap (a new centre's work) must
        // not push the second past the double-click time.
        const now = e?.timeStamp > 0 ? e.timeStamp : performance.now(), last = this._lastTap;
        const double = Boolean(last && now - last.t < ATLAS.dblClickMs && Math.hypot(down.x - last.x, down.y - last.y) < ATLAS.dblClickPx);
        this._lastTap = double ? null : { t: now, x: down.x, y: down.y, hit: down.hit };
        clearTimeout(this._clickTimer); this._clickTimer = null;
        const out = Boolean(e?.shiftKey || e?.altKey);
        const target = double ? dblTarget(last.hit, down.hit) : null;
        // Discover's things you don't own can't be played: a double tap on a release previews it.
        if (double && !out && this.discover && this._preview(target)) return undefined;
        if (double && !out && dblIntent(target, { viewer: VIEWER }) === 'play') {
            if (!MAC) return this.walk(this._hitNode(target));
            // Its first click made it the selection. Info stays as it was: one that waited never opens.
            return this.playRound(this._hitNode(target));
        }
        if (double) return this._doubleClick(down, down.hit, out);
        // A finger on a crowded spot zooms in there, so the nodes under it spread apart.
        if (down.touch && down.hit?.crowded) { this._handsOn(); return this._doubleClick(down, null); }
        const hit = down.hit;
        if (!this._waits(hit)) {
            const late = this._infoHolds(down);
            if (late) this._clickTimer = setTimeout(() => { this._clickTimer = null; if (this._active) { if (this.layer.picked) this.showInfo(); else this._infoOn(hitId(hit)); } }, ATLAS.dblClickMs);
            return this._click(hit, { info: MAC && !late && !this._gigStays() });
        }
        this._clickTimer = setTimeout(() => { this._clickTimer = null; if (this._active) this._click(hit); }, ATLAS.dblClickMs);
    }

    /** Discover: a double tap on a release you don't own previews it (preview.js). True when one started. */
    _preview(hit) {
        const node = hit?.kind === 'outside' ? hit.node : hit?.kind === 'album' && hit.album?.outside ? hit.album : null;
        if (VIEWER || !node || node.type !== 'release' || !this.app.preview) return false;
        import('../panel-release.js').then(({ normaliseRelease }) => this.app.preview.play(normaliseRelease(releaseFromNode(node)), { key: node.id }));
        return true;
    }

    /** The map's line. `action`: a function is Retry (not in the viewer), or { label, run } for a button of its own. */
    _note(text, action = null) {
        if (typeof action === 'function') action = VIEWER ? null : { label: 'Retry', run: action };
        const note = this.el?.('atlasNote');
        if (!note) return;
        note.hidden = !text;
        note.innerHTML = text ? `${escapeHtml(text)}${action ? ` <button type="button" class="atlas-link" data-retry>${escapeHtml(action.label)}</button>` : ''}` : '';
        if (text && action) note.querySelector('[data-retry]').addEventListener('click', action.run, { once: true });
    }
}
