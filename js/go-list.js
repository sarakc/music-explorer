// The one search (#searchInput, "Search"): a list under the field while it has focus.
//   Empty, it is Recent and the favourites by collection (favorites-list.js).
//   With text it is a draft. Its first row is the text itself, "Search Collection for “…”", with how
//     many results it would leave here; then the matches from command-bar.js's index: those round the
//     centre first, the rest by kind, then what a filter hides, each with the filter that hides it, and
//     the keyed actions (key-actions.js). Typing changes the list alone: not the rows, the map, the
//     filter or the address.
// Enter with nothing picked, or the first row, commits the text as the filter's (`q:`); empty, it takes
// the text off. ↓ ↑ and the mouse point a match out on the map. A pick on a Collection tab or Discover's
// map drops the draft and makes the thing the centre there, the filter kept; elsewhere it opens its page.
// What a filter hides goes in with the filter kept, or with Show match, which lets go of what hides it.
// Within results keeps the matches to what this view holds. A view or command runs; an action sends its
// key. A track row's ⏭ (or ⇧Enter) plays it next and the list stays. Esc puts the committed text back,
// then leaves the field.
// The list shares the space under the field with the paste-link row and the Listen sheet;
// one shows at a time. The phone's graph and the viewer hide the header: there the map's
// Search chip (mountChip) moves the same field and list over the map.
import { buildIndex, inIndex, search, routeForPick, readSources, visibleIndex, nodeOfHit } from './command-bar.js';
import { keyActions, pressInit } from './key-actions.js';
import { isLocalPlayable } from './player.js';
import { trackActions } from './track-actions.js';
import { FavoritesList, favoriteRoute } from './favorites-list.js';
import { headerProfile, narrows } from './header-profiles.js';
import { foldText } from './fold-text.js';
import { hasGraph } from './graph-tabs.js';
import { escapeHtml as esc } from './html.js';
import { glyphSvg } from './kind-glyph.js';
import { closeListenSheet } from './listen.js';
import { shortlistItemFromGap } from './shortlist.js';
import { VIEWER } from './viewer-profile.js';
import { supports } from './capabilities.js';

const KINDS = new Set(['artist', 'label', 'tag', 'album', 'track']);
/** How long a pause in typing is before the count is worked out. */
export const COUNT_MS = 120;

/** A hit's kind shape: an owned item's own, a cached release as an album not owned, else none. */
export function hitGlyph(hit) {
    if (hit?.release) return glyphSvg('album', { owned: false });
    return KINDS.has(hit?.route?.view) ? glyphSvg(hit.route.view) : '';
}

/** The list's rows in order: with text, the hits; empty, Recent, then the favourites. */
export function goRows(hits, favItems, { query = '' } = {}) {
    if (String(query).trim()) return (hits || []).map((hit) => ({ hit }));
    return [...(hits || []).map((hit) => ({ hit })), ...(favItems || []).map((item) => ({ item }))];
}

const NEXT_ICON = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M1.5 2v8L7 6z M7 2v8l5.5-4z" fill="currentColor" transform="scale(.9) translate(.4 .6)"/></svg>';

/** Can a hit's track be played next from the list? `playable(id)` tests its local file. */
export const nextable = (h, playable) => h?.route?.view === 'track' && !VIEWER && supports('playback') && Boolean(playable?.(String(h.route.id)));

/** `name` with the typed text marked where it matches (accents folded). */
export function markMatch(name, query) {
    const text = String(name ?? ''), q = foldText(String(query || '').trim()), folded = foldText(text);
    const at = q && folded.length === text.length ? folded.indexOf(q) : -1;
    return at < 0 ? esc(text) : `${esc(text.slice(0, at))}<mark>${esc(text.slice(at, at + q.length))}</mark>${esc(text.slice(at + q.length))}`;
}

const rowHtml = (h, i, playable, query) => {
    const tail = h.commit ? `<span class="go-sub" data-go-count>${esc(h.count || '')}</span>`
        : h.hidden ? `<span class="go-sub go-why" data-go-why="${i}"></span><button type="button" class="go-act" data-go-pick="${i}" tabindex="-1">Keep filters</button><button type="button" class="go-act" data-go-show="${i}" tabindex="-1">Show match</button>`
        : h.keyHint ? `<kbd class="go-key">${esc(h.keyHint)}</kbd>`
        : nextable(h, playable) ? `<button type="button" class="go-next" data-go-next="${i}" tabindex="-1" title="Play next (⇧Enter)" aria-label="Play next">${NEXT_ICON}</button>` : '';
    return `<div class="go-row${h.hidden ? ' is-hidden' : ''}" id="goRow${i}" data-go-idx="${i}" role="option" aria-selected="false">${hitGlyph(h)}<span class="go-name">${h.commit ? esc(h.label) : markMatch(h.label, query)}</span>${h.sub && !h.hidden ? (h.route?.view === 'track' ? `<span class="go-by">· ${esc(h.sub)}</span>` : `<span class="go-sub">${esc(h.sub)}</span>`) : ''}${tail}</div>`;
};

/** Hits under a heading each time their source changes. `from` numbers the first. */
export function hitsHtml(hits, from = 0, playable = null, query = '') {
    let last = null;
    return hits.map((h, k) => {
        const head = h.source !== last && h.source ? `<div class="go-source">${esc(h.source)}</div>` : '';
        last = h.source;
        return head + rowHtml(h, from + k, playable, query);
    }).join('');
}

export default class GoList {
    constructor({ app, input, pasteLink = null }) {
        this.app = app; this.input = input; this.pasteLink = pasteLink;
        this.container = input?.closest('.search-container') || input?.parentNode || null;
        this.isOpen = false; this.hits = []; this.rows = []; this.idx = -1; this._gen = 0; this._cache = null;
        this._timer = null; this._overlay = false; this.within = false; this.chipHost = null;
        this.favs = new FavoritesList({ app, repaint: () => this._paint(), done: () => this.input?.focus() });
        if (!input || !this.container || typeof document === 'undefined') return;
        input.placeholder = 'Search';
        input.setAttribute('aria-label', 'Search');
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-autocomplete', 'list');
        input.setAttribute('aria-controls', 'goList');
        input.setAttribute('aria-expanded', 'false');
        input.autocomplete = 'off';
        input.spellcheck = false;
        const list = document.createElement('div');
        list.className = 'go-list';
        list.id = 'goList';
        list.setAttribute('role', 'listbox');
        list.setAttribute('aria-label', 'Go');
        list.hidden = true;
        this.container.appendChild(list);
        this.list = list;
        this.favs.root = list;
        input.addEventListener('focus', () => this.open());
        // ♪ opens the Listen sheet in the same place: the list steps aside.
        this.container.querySelector('[data-listen]')?.addEventListener('click', () => this.close());
        input.addEventListener('input', () => this._onInput());
        input.addEventListener('keydown', (e) => this._key(e));
        // A press in the list keeps the focus in the field (a name being typed keeps its own).
        list.addEventListener('mousedown', (e) => { if (!e.target.closest('input')) e.preventDefault(); });
        list.addEventListener('keydown', (e) => this.favs.keydown(e));
        list.addEventListener('click', (e) => {
            const next = e.target.closest('[data-go-next]');
            if (next) { e.stopPropagation(); this._playNext(Number(next.dataset.goNext)); return; }
            if (this.favs.click(e)) return;
            if (e.target.closest('[data-go-within]')) { this.within = !this.within; this._query(); return; }
            const show = e.target.closest('[data-go-show]');
            if (show) { this._pick(Number(show.dataset.goShow), { show: true }); return; }
            const row = e.target.closest('[data-go-idx]');
            if (row) this._pick(Number(row.dataset.goIdx));
        });
        list.addEventListener('pointerover', (e) => { const row = e.pointerType === 'touch' ? null : e.target.closest('[data-go-idx]'); this._hint(row ? this.rows[Number(row.dataset.goIdx)] : null); });
        list.addEventListener('pointerleave', () => this._hint(this.rows[this.idx] || null));
        this.container.addEventListener('focusout', () => setTimeout(() => {
            if (this.isOpen && !this.container.contains(document.activeElement)) this.close();
        }, 0));
        document.addEventListener('pointerdown', (e) => {
            if ((this.isOpen || this._overlay) && !this.container.contains(e.target) && !this.chipHost?.contains(e.target)) this.close();
        }, true);
    }

    /** The route the field is on: the current view and its tab. */
    _here() { return { ...(this.app?._route || {}), view: this.app?.currentView || this.app?._route?.view }; }

    /** A view loaded: the field shows, holding the filter's text where it narrows. */
    syncView(route) {
        if (!this.container) return;
        if (!this._overlay) this.container.style.display = '';
        const listen = this.container.querySelector('[data-listen]');
        // ♪ Listen shows beside the field on the views whose profile has it.
        if (listen) listen.hidden = VIEWER || !supports('listen') || !headerProfile(route?.view)?.listen;
        this.pasteLink?.close();
        // A place redrawn under a draft leaves what is being typed.
        if (!this._draft || !this.hasFocus()) { this._draft = false; this.input.value = narrows(route) ? this.app?.filterEngine?.state?.search || '' : ''; }
        if (this.isOpen) this._query();
    }

    hasFocus() { return Boolean(this.container?.contains(globalThis.document?.activeElement)); }

    /** ⌘K and `/`: into the field, or the map's chip where the header is hidden. False when there is neither. */
    focus() {
        if (!this.input) return false;
        const shown = this._overlay || (this.input.offsetParent !== null && this.container.style.display !== 'none');
        if (!shown) return this.openOverlay();
        this.input.focus();
        this.input.select?.();
        this.open();
        return true;
    }

    open() {
        if (this.isOpen || !this.list) return;
        this.isOpen = true; this._cache = null; this.idx = -1; this.within = false;
        closeListenSheet(this.app);
        this.favs.load();
        this._query();
    }

    close() {
        this._gen++;
        clearTimeout(this._timer); this._timer = null;
        // What was typed and not entered goes; the committed text stands.
        if (this._draft && this.input) this.input.value = this._committed();
        this._draft = false;
        this._hint(null);
        this.isOpen = false; this.idx = -1;
        this.favs.reset();
        if (this.list) this.list.hidden = true;
        this.input?.setAttribute('aria-expanded', 'false');
        this.input?.removeAttribute('aria-activedescendant');
        this._endOverlay();
    }

    /** Leave the field: blur it and close the list. */
    _leave() {
        if (this.hasFocus()) globalThis.document.activeElement.blur?.();
        this.close();
    }

    /** The filter's own text, where this view has one. */
    _committed() { return narrows(this._here()) ? this.app?.filterEngine?.state?.search || '' : ''; }

    /** Esc in the field: the committed text back first, then out of the field. */
    escape() {
        if (this.input.value !== this._committed()) {
            this.input.value = this._committed();
            this._draft = false;
            this.pasteLink?.close();
            this._query();
            return;
        }
        this._leave();
    }

    /** Typing: the list alone follows it. */
    _onInput() {
        this._draft = true;
        // A pasted Bandcamp or Discogs link shows its row instead of searching.
        if (this.pasteLink?.handle(this.input.value)) { if (this.list) this.list.hidden = true; return; }
        if (!this.isOpen && this.hasFocus()) this.open();
        else this._query();
    }

    _key(e) {
        // A pasted link's row stands in for the list: the hidden rows behind it are not picked.
        if (this.pasteLink?.link && ['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) { e.preventDefault(); return; }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!this.isOpen) return this.open();
            this._move(e.key === 'ArrowDown' ? 1 : -1);
        } else if (e.key === 'Enter' && !e.isComposing) {
            e.preventDefault();
            // ⇧Enter on a track row plays it next; the list stays.
            if (e.shiftKey && this.idx >= 0 && nextable(this.rows[this.idx]?.hit, this._playable)) { this._playNext(this.idx); return; }
            this._enter();
        }
    }

    async _enter() {
        if (this.idx >= 0) return this._pick(this.idx);
        if (narrows(this._here())) return this._commit();
        // A view with nothing to narrow: Enter goes to the first match.
        if (this.input.value.trim() && this.rows.length) return this._pick(0);
        return undefined;
    }

    /** The typed text becomes the filter's: one step, and the field lets go. */
    _commit() {
        const text = this.input.value.trim();
        this._draft = false;
        this._leave();
        this.input.value = text;
        return this.app?.commitSearch?.(text);
    }

    /**
     * Read once each time the list opens: the command bar's sources, the selection's
     * neighbourhood on a graph, the index of what ☆ and the filter let through, and the actions.
     */
    _sources() {
        const app = this.app, here = this._here();
        return (this._cache ||= Promise.all([readSources(app), visibleIndex(app, here).catch(() => null), this._heldIndex()]).then(([sources, visible, held]) => {
            const ids = new Set(((app?._mergedCache || app?._tracksCache) || []).filter(isLocalPlayable).map((t) => String(t.id)));
            this._playable = (id) => ids.has(id);
            const hood = app?._atlasView?._active ? app._atlasView.neighbourhood?.() || null : null;
            return { ...sources, hood, visible, held, actions: keyActions({ viewer: VIEWER }) };
        }));
    }

    /** The index of what this view holds with the text set aside, for Within results; null with nothing to stay within. */
    async _heldIndex() {
        const app = this.app;
        if (!narrows(this._here()) || !app?.searchConstrained?.()) return null;
        try { const result = await app.draftResult(''); return result ? buildIndex(result.tracks) : null; } catch (_) { return null; }
    }

    async _query() {
        if (!this.isOpen) return;
        const gen = ++this._gen;
        const sources = await this._sources();
        if (!this.isOpen || gen !== this._gen) return;
        const text = this.input.value.trim(), here = this._here();
        this.held = sources.held;
        const held = this.within && sources.held ? new Set(sources.held.titles.map((t) => t.id)) : null;
        let hits = search(sources.index, text, sources);
        if (held && text) hits = hits.filter((h) => KINDS.has(h.route?.view) && inIndex(sources.held, h.route, held));
        const mode = here.view === 'discover' ? 'Discover' : 'Collection';
        this.hits = text && narrows(here) ? [{ commit: true, source: '', label: `Search ${mode} for “${text}”`, count: '' }, ...hits] : hits;
        this.idx = -1;
        this._paint();
        clearTimeout(this._timer);
        if (text) this._timer = setTimeout(() => this._detail(gen, text), COUNT_MS);
    }

    /** Once typing pauses: how many the text would leave, and what hides each hidden match. A newer draft drops it. */
    async _detail(gen, text) {
        const app = this.app, stale = () => !this.isOpen || gen !== this._gen, commit = this.hits[0]?.commit ? this.hits[0] : null;
        const result = commit ? await Promise.resolve(app?.draftResult?.(text)).catch(() => null) : null;
        if (stale()) return;
        if (result) {
            const n = result.counts.primary, unit = n === 1 ? result.kind : `${result.kind}s`;
            commit.count = `${n.toLocaleString('en-US')} ${unit}`;
            const el = this.list.querySelector('[data-go-count]');
            if (el) el.textContent = commit.count;
        }
        for (const [i, { hit }] of this.rows.entries()) {
            const node = hit?.hidden ? nodeOfHit(hit) : null;
            if (!node) continue;
            hit.blocked = await Promise.resolve(app?.whatHides?.(node.id)).catch(() => null);
            if (stale()) return;
            const why = this.list.querySelector(`[data-go-why="${i}"]`);
            if (why && hit.blocked) why.textContent = hit.blocked.labels.join(', ');
        }
    }

    /** Point a row's thing out on the map while it is under the cursor; nothing moves. */
    _hint(row) {
        const map = this.app?._atlasView, node = row?.hit ? nodeOfHit(row.hit) : row?.item ? { id: row.item.id } : null;
        if (map?._active) map.hint?.(node?.id || null);
    }

    _paint() {
        if (!this.isOpen || !this.list) return;
        if (this.pasteLink?.link) { this.list.hidden = true; return; }
        const query = this.input.value.trim();
        const groups = query ? [] : this.favs.groups();
        const favItems = query ? [] : this.favs.shown(groups);
        this.rows = goRows(this.hits, favItems, { query });
        if (query) {
            const within = this.held ? `<button type="button" class="go-within" data-go-within aria-pressed="${this.within}" tabindex="-1">Within results</button>` : '';
            const none = this.hits.some((h) => !h.commit) ? '' : '<p class="go-empty">No matches</p>';
            this.list.innerHTML = within + hitsHtml(this.hits, 0, this._playable, query) + none;
        } else {
            const recent = this.hits.filter((h) => h.source === 'Recent'), views = this.hits.filter((h) => h.source !== 'Recent');
            let at = recent.length;
            const favs = groups.length || this.favs.edit ? `<div class="go-source">Favorites</div><div class="go-favs">${this.favs.html(groups, { activeId: this.app?._route?.focus || null, idx: () => at++ })}</div>` : '';
            this.list.innerHTML = hitsHtml(recent) + favs + hitsHtml(views, recent.length + favItems.length);
        }
        this.list.hidden = false;
        this.input.setAttribute('aria-expanded', 'true');
        this._cursor();
        this.favs.painted();
    }

    _move(d) {
        const n = this.rows.length;
        if (!n) return;
        this.idx = this.idx < 0 ? (d > 0 ? 0 : n - 1) : (this.idx + d + n) % n;
        this._cursor();
    }

    _cursor() {
        for (const el of this.list.querySelectorAll('[data-go-idx]')) {
            const on = Number(el.dataset.goIdx) === this.idx;
            el.classList.toggle('is-cursor', on);
            el.setAttribute('aria-selected', String(on));
            if (on) el.scrollIntoView?.({ block: 'nearest' });
        }
        if (this.idx >= 0) this.input.setAttribute('aria-activedescendant', `goRow${this.idx}`);
        else this.input.removeAttribute('aria-activedescendant');
        this._hint(this.rows[this.idx] || null);
    }

    /** The graph's focus changed: the favourites list marks it. */
    markActive(id) {
        this.list?.querySelectorAll('[data-fp-id]').forEach((b) => {
            const on = b.dataset.fpId === id;
            b.classList.toggle('is-active', on);
            if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
        });
    }

    /** Go to row `i`. `show`: a match a filter hides comes in with what hides it let go. */
    async _pick(i, { show = false } = {}) {
        const row = this.rows[i];
        if (!row || this._adding) return undefined;
        const hit = row.item ? { route: favoriteRoute(row.item) } : row.hit;
        if (hit.commit) return this._commit();
        if (hit.release) return this._shortlist(hit.release);
        const app = this.app, node = row.item ? { id: row.item.id } : nodeOfHit(hit);
        const hidden = show && node ? hit.blocked || await app.whatHides?.(node.id) : null;
        this._leave();
        if (hit.run) return hit.run();
        // An action does what its key does, on the key's own target, once the field has let go.
        if (hit.press) {
            const doc = globalThis.document;
            doc?.body?.dispatchEvent(new (globalThis.KeyboardEvent || doc.defaultView.KeyboardEvent)('keydown', pressInit(hit)));
            return undefined;
        }
        if (hit.source === 'Views' && app._goViewItem) return app._goViewItem(hit.route);
        const r = app._route;
        // On a Collection tab the thing becomes the centre, on the map or in the table.
        if (node && !VIEWER && hasGraph(app.currentView) && app.exploreFrom) return app.exploreFrom(node.id, { hidden });
        return app.navigate(routeForPick(hit, { view: app.currentView, filterScope: r?.filterScope, tab: r?.tab, graph: r?.graph, fav: r?.fav, filter: app.filterEngine?.state, layers: r?.layers }));
    }

    /** ⏭ or ⇧Enter on a track row: it plays next, as `n` does; the list and its text stay. */
    _playNext(i) {
        const hit = this.rows[i]?.hit;
        if (!nextable(hit, this._playable)) return;
        trackActions(this.app, [String(hit.route.id)]).find((a) => a.id === 'play-next')?.run();
        this.input?.focus();
    }

    /** A cached release you don't own: onto the Shortlist, never to a page. A failed write keeps the list open. */
    async _shortlist(release) {
        const app = this.app, db = app?.integrationManager?.database;
        if (!db) { app?.showNotification?.('Database unavailable.', 'error'); return; }
        this._adding = true;
        try {
            const item = shortlistItemFromGap(release, 'cached-search');
            if (!await db.getShortlistItem(item.id)) await db.addToShortlist(item);
            this._leave();
            app.showNotification?.('Added to Shortlist', 'success');
            if (app._route?.view === 'discover' && app._route.tab === 'shortlist') await app.loadShortlistView?.();
        } catch (_) {
            app.showNotification?.('Could not add to Shortlist. Try again.', 'error');
        } finally { this._adding = false; }
    }

    // ---- the map's Search chip (the phone's graph and the viewer) ----

    mountChip(host) {
        if (!host || typeof document === 'undefined') return;
        this.unmountChip();
        this.chipHost = host;
        host.innerHTML = '<button type="button" class="atlas-chip" data-go-chip aria-haspopup="listbox" aria-expanded="false" aria-controls="goList" title="Search">Search</button>';
        const chip = host.querySelector('[data-go-chip]');
        chip.addEventListener('mousedown', (e) => { if (this._overlay) e.preventDefault(); });
        chip.addEventListener('click', () => { if (this._overlay) this._leave(); else this.openOverlay(); });
    }

    /** Take the chip away: from `host` only while it holds it (another card may have taken it since), else from wherever it is. */
    unmountChip(host) {
        if (host !== undefined && host !== this.chipHost) return;
        this._endOverlay();
        if (this.chipHost) this.chipHost.innerHTML = '';
        this.chipHost = null;
    }

    /** The field and its list over the map, under the chip. */
    openOverlay() {
        if (!this.chipHost?.isConnected || !this.container) return false;
        if (!this._overlay) {
            this._home = { parent: this.container.parentNode, next: this.container.nextSibling, display: this.container.style.display };
            this.chipHost.appendChild(this.container);
            this.container.style.display = '';
            this.container.classList.add('go-overlay');
            this.chipHost.classList.add('is-open');
            this.chipHost.querySelector('[data-go-chip]')?.setAttribute('aria-expanded', 'true');
            this._overlay = true;
        }
        this.input.focus();
        this.open();
        return true;
    }

    _endOverlay() {
        if (!this._overlay) return;
        this._overlay = false;
        const { parent, next, display } = this._home || {};
        if (parent) parent.insertBefore(this.container, next?.parentNode === parent ? next : null);
        this.container.style.display = display ?? '';
        this.container.classList.remove('go-overlay');
        this.chipHost?.classList.remove('is-open');
        this.chipHost?.querySelector('[data-go-chip]')?.setAttribute('aria-expanded', 'false');
    }
}
