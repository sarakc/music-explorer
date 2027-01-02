// Playing from the app: the play controls in lists, the player's commands, the queue, Up
// next and the listen links. Mixed into the app by app.js (mixin.js).
import { FILTERED_KEY, FILTERED_LABEL, WHOLE_KEY } from '../queue-sources.js';
import { readUpNextOnNewList, writeUpNextOnNewList } from '../settings.js';
import { PLAYER_ICONS, isLocalPlayable, playGlyphHtml } from '../player.js';
import { escapeHtml } from '../html.js';
import { playingSubgraph } from '../graph/subgraph.js';
import { VIEWER } from '../viewer-profile.js';
import { supports } from '../capabilities.js';
import { noPlaybackReason } from '../left-out.js';
import { isTopmostBackdrop } from './backdrop.js';
import { walkFrom, canWalk } from '../graph/walk-from.js';

export class PlaybackPart {
    localPlayControlHtml(track, { page = false } = {}) {
        if (VIEWER) return '';
        if (!isLocalPlayable(track)) return '';
        const current = this.audioPlayer?.isCurrent(track.id);
        const playing = current && this.audioPlayer.isPlaying;
        const label = playing ? 'Pause local file' : (current ? 'Resume local file' : 'Play local file');
        if (page) {
            return `<button type="button" class="lp-action lp-icon local-play-page-btn local-play-trigger${current ? ' is-current' : ''}${playing ? ' is-playing' : ''}" data-local-play-id="${escapeHtml(track.id)}" aria-label="${label}" title="${label}"><span class="local-play-glyph" aria-hidden="true">${playGlyphHtml(playing)}</span></button>`;
        }
        return `<button type="button" class="listen-icon local-play-trigger${current ? ' is-current' : ''}${playing ? ' is-playing' : ''}" data-local-play-id="${escapeHtml(track.id)}" aria-label="${label}" title="${label}"><span class="local-play-glyph" aria-hidden="true">${playGlyphHtml(playing)}</span></button>`;
    }

    _trackById(id) {
        const source = this._tracksCache;
        if (!source) return null;
        if (this._trackByIdSource !== source) {
            this._trackByIdMap = new Map(source.map((track) => [String(track.id), track]));
            this._trackByIdSource = source;
        }
        return this._trackByIdMap.get(String(id)) || this._mergedCache?.find((track) => String(track.id) === String(id)) || null;
    }

    // Boot: restore the saved queue paused. Prune ids only when the full
    // collection loaded; a failed read must never delete queue entries.
    async _restorePlayback() {
        if (VIEWER) return;
        let knownIds = null;
        try {
            const tracks = await this._rawTracks();
            if (Array.isArray(tracks)) knownIds = new Set(tracks.map((track) => String(track.id)));
        } catch (err) {
            console.warn('[player] collection unavailable, queue restored without pruning:', err?.message || err);
        }
        try {
            await this.audioPlayer?.restore({ knownIds });
        } catch (err) {
            console.error('[player] queue restore failed', err);
        }
        // The player is up, or there is none: a phone's cards above it take their place, once that is drawn (graph.css).
        requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.add('is-dock-set')));
    }

    /** The queue, shown or put away: its panel above the bar, or Now playing on a phone. */
    _toggleQueue() {
        const player = this.audioPlayer, panel = this.queuePanel;
        if (!player || !panel) return;
        if (this.nowPlaying) {
            if (this.nowPlaying.isOpen) this.nowPlaying.close();
            else { player.show(); this.nowPlaying.open(); }
        } else if (panel.open) panel.close();
        else { player.show(); panel.show(); }
    }

    playerCommands() {
        const player = this.audioPlayer;
        if (!player?.queue.current) return [];
        return [
            ...(player.host.hidden ? [{ label: 'Show player', run: () => player.show() }] : []),
            { label: 'Show queue', run: () => { if (!this.queuePanel?.open) this._toggleQueue(); } },
        ];
    }

    /**
     * Start playback from a list. `context`: { key, kind, label, route }.
     * Replacing the context while Up next holds tracks applies the
     * playback_up_next_on_new_list setting (ask | keep | clear).
     */
    async playLocalTrack(track, queue = null, context = null, { shuffle = null } = {}) {
        // A library with nothing Unified may play (capabilities.js) has no player: Enter, a double-click and the menus start nothing, and say why.
        if (!supports('playback')) { this.showNotification?.(noPlaybackReason(), 'info'); return false; }
        const player = this.audioPlayer;
        if (!player || (track && !isLocalPlayable(track))) {
            this.showNotification?.('No playable local file for this track', 'info');
            return false;
        }
        if (track && player.isCurrent(track.id) && shuffle === null) return player.toggle();
        const ctx = context || { key: 'collection', kind: 'collection', label: 'Collection', route: { view: 'collection' } };
        let clearUpNext = false;
        const replacing = shuffle !== null || player.contextKey !== ctx.key;
        if (replacing && player.queue.upNext.length) {
            const choice = await this._upNextChoice(player.queue.upNext.length);
            if (!choice) return false;
            clearUpNext = choice === 'clear';
        }
        const tracks = queue || this._tracksCache || (track ? [track] : []);
        const started = player.playFromList(track, { tracks, context: ctx, clearUpNext, shuffle });
        if (!started) this.showNotification?.('No playable local files in this list', 'info');
        return started;
    }

    /**
     * List-level Play and Shuffle next to `anchor` (inserted at `position`).
     * Renders nothing when the list has no playable local file.
     */
    mountListPlay(anchor, tracks, context, { position = 'beforebegin', chip = false } = {}) {
        if (!anchor || !(tracks || []).some(isLocalPlayable)) return;
        const cls = chip ? 'link-chip chip-sm list-play-btn' : 'lp-action lp-icon list-play-btn';
        anchor.insertAdjacentHTML(position, `<span class="list-play" role="group" aria-label="Play list"><button type="button" class="${cls}" data-list-play="play" aria-label="Play" title="Play">${PLAYER_ICONS.play}</button><button type="button" class="${cls}" data-list-play="shuffle" aria-label="Shuffle" title="Shuffle">${PLAYER_ICONS.shuffle}</button></span>`);
        const group = position === 'beforebegin' ? anchor.previousElementSibling
            : position === 'afterend' ? anchor.nextElementSibling
                : position === 'afterbegin' ? anchor.firstElementChild : anchor.lastElementChild;
        group?.querySelectorAll('[data-list-play]').forEach((button) => button.addEventListener('click', (event) => {
            event.stopPropagation();
            const playable = tracks.filter(isLocalPlayable);
            const shuffle = button.dataset.listPlay === 'shuffle';
            this.playLocalTrack(shuffle ? null : playable[0], playable, context, { shuffle });
        }));
    }

    /**
     * The play bar's source pressed: its address. A map source (Around, a walk) brings back its
     * centre (a walk's start) with the trail it had, as the phone's chip does.
     */
    _goToPlayingSource(context = this.audioPlayer?.queue?.context) {
        const r = context?.route;
        if (!r?.view) return false;
        const from = playingSubgraph(context, {});
        const map = from ? this._atlasView : null;
        if (map) {
            if (from.trail) map.bar?.restoreTrail?.(from.focus, from.trail);
        }
        const { depth: _d, trail: _t, ...route } = r;
        this.navigate(route);
        return true;
    }

    /** The walk from a track row (walk-from.js): it starts with that track. */
    _walkFromTrack(track) {
        if (!track) return Promise.resolve(false);
        return walkFrom(this, { id: `track:${track.id}`, type: 'track', name: track.title }, { track });
    }

    /** The table's selected rows, in table order. */
    _selectedRowsInOrder() {
        const ids = this._selectedTrackIds;
        return ids?.size ? (this._lastRenderedOrdered || []).filter((t) => ids.has(t.id)) : [];
    }

    /** `s` on a table: the walk from the first selected row. */
    _walkFromSelectedRow() {
        const [first] = this._selectedRowsInOrder();
        return first ? this._walkFromTrack(first) : false;
    }

    /** `s` off the map: the walk from the table's selection. True when it took the key. */
    _walkKey() {
        if (this._atlasView?._active || !document.querySelector('.library-table-wrapper') || !this._selectedTrackIds?.size || !canWalk()) return false;
        this._walkFromSelectedRow();
        return true;
    }

    // Table views share one renderer; the context names whichever is showing.
    _collectionPlayContext() {
        const route = this._route ? JSON.parse(JSON.stringify(this._route)) : { view: 'collection' };
        if (this.currentView === 'collection' && this._route?.fav) return { key: 'collection:fav', kind: 'favorites', label: 'Favorites', route };
        // Under the Around pill: the subgraph's source, as the queue's Around names it, at the table's address.
        const around = this._aroundPill?.(this.currentView);
        if (around) return { key: `graph:around:${around.id}`, kind: 'collection', label: `Around ${around.name}`, route };
        // The queue panel names a filtered list as its source menu does (queue-sources.js).
        if (this.currentView === 'collection' && this.filterEngine?.hasActiveFilters()) return { key: FILTERED_KEY, kind: 'collection', label: FILTERED_LABEL, route };
        return { key: WHOLE_KEY, kind: 'collection', label: 'Collection', route };
    }

    async _upNextChoice(count) {
        const database = this.integrationManager?.database;
        const setting = await readUpNextOnNewList(database);
        if (setting !== 'ask') return setting;
        const result = await this._openUpNextPrompt(count);
        if (result?.remember) {
            try { await writeUpNextOnNewList(database, result.choice); } catch (err) {
                this.showNotification?.(`Preference not saved: ${err?.message || err}`, 'error');
            }
        }
        return result?.choice || null;
    }

    _openUpNextPrompt(count) {
        return new Promise((resolve) => {
            const backdrop = document.createElement('div');
            backdrop.className = 'enrich-backdrop';
            const dialog = document.createElement('div');
            dialog.className = 'enrich-dialog up-next-prompt';
            dialog.setAttribute('role', 'dialog');
            dialog.setAttribute('aria-modal', 'true');
            dialog.setAttribute('aria-labelledby', 'upNextPromptTitle');
            dialog.innerHTML = `
                <header class="enrich-head">
                    <h2 id="upNextPromptTitle">Clear Up next?</h2>
                    <p>${count === 1 ? '1 track queued.' : `${count} tracks queued.`}</p>
                </header>
                <footer class="enrich-foot">
                    <div class="enrich-foot-left">
                        <label class="up-next-remember"><input type="checkbox" data-remember> Don't ask again</label>
                    </div>
                    <div class="enrich-foot-right">
                        <button type="button" class="btn btn-sm btn-secondary" data-choice="clear">Clear</button>
                        <button type="button" class="btn btn-sm" data-choice="keep">Keep</button>
                    </div>
                </footer>`;
            backdrop.appendChild(dialog);
            document.body.appendChild(backdrop);
            const previousFocus = document.activeElement;
            const close = (choice) => {
                backdrop.remove();
                document.removeEventListener('keydown', onKeyDown, true);
                if (previousFocus?.isConnected) previousFocus.focus();
                resolve(choice ? { choice, remember: dialog.querySelector('[data-remember]').checked } : null);
            };
            const onKeyDown = (event) => {
                if (event.key === 'Escape' && isTopmostBackdrop(backdrop)) { event.preventDefault(); event.stopPropagation(); close(null); }
            };
            document.addEventListener('keydown', onKeyDown, true);
            backdrop.addEventListener('click', (event) => { if (event.target === backdrop) close(null); });
            for (const button of dialog.querySelectorAll('[data-choice]')) {
                button.addEventListener('click', () => close(button.dataset.choice));
            }
            requestAnimationFrame(() => dialog.querySelector('[data-choice="keep"]')?.focus());
        });
    }

    _syncLocalPlayControls() {
        if (!this.audioPlayer) return;
        for (const button of document.querySelectorAll('.local-play-trigger')) {
            const current = this.audioPlayer.isCurrent(button.dataset.localPlayId);
            const playing = current && this.audioPlayer.isPlaying;
            button.classList.toggle('is-current', current);
            button.classList.toggle('is-playing', playing);
            const label = playing ? 'Pause local file' : (current ? 'Resume local file' : 'Play local file');
            button.setAttribute('aria-label', label);
            button.title = label;
            const glyph = button.querySelector('.local-play-glyph');
            if (glyph) glyph.innerHTML = playGlyphHtml(playing);
        }
        // The Links column may be hidden, so mark the row from its own id.
        for (const row of document.querySelectorAll('.library-table-row[data-track-id]')) {
            const current = this.audioPlayer.isCurrent(row.dataset.trackId);
            row.classList.toggle('row-playing', current);
            row.classList.toggle('is-sounding', current && this.audioPlayer.isPlaying);
        }
    }

    // Uniform 16×16 brand favicon SVGs. Inline so all five render identically
    // across skins/density. `is-direct` keeps full opacity for direct links;
    // searches render at reduced opacity so the "direct" vs "search" affordance
    // reads without mixing shapes or sizes.
    _listenIconHtml({ href, kind, title, direct }) {
        const label = escapeHtml(title);
        const svg = this._listenSvg(kind);
        return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener" class="listen-icon listen-icon--${kind}${direct ? ' is-direct' : ''}" title="${label}" aria-label="${label}">${svg}</a>`;
    }

    _listenSvg(kind) {
        if (kind === 'bc') {
            return `<svg class="listen-svg" viewBox="0 0 16 16" aria-hidden="true" width="16" height="16"><circle cx="8" cy="8" r="7" fill="#1DA0C3"/><path d="M4.5 10l2-4h5l-2 4z" fill="#fff"/></svg>`;
        }
        if (kind === 'dc') {
            return `<svg class="listen-svg" viewBox="0 0 16 16" aria-hidden="true" width="16" height="16"><circle cx="8" cy="8" r="7" fill="#1e1e1e"/><circle cx="8" cy="8" r="4.2" fill="none" stroke="#fff" stroke-width="1"/><circle cx="8" cy="8" r="1.2" fill="#fff"/></svg>`;
        }
        if (kind === 'bp') {
            return `<svg class="listen-svg" viewBox="0 0 16 16" aria-hidden="true" width="16" height="16"><rect x="1" y="1" width="14" height="14" rx="3" ry="3" fill="#01FF95"/><path d="M6 4.5v7l5-3.5z" fill="#0b0b0b"/></svg>`;
        }
        if (kind === 'tb') {
            return `<svg class="listen-svg" viewBox="0 0 16 16" aria-hidden="true" width="16" height="16"><circle cx="8" cy="8" r="7" fill="#FF2D87"/><path d="M4 8h1.5v2.5h1V8H8V6.5H4zm5 2.5h1V8h1.2v2.5h1V6.5H9z" fill="#fff"/></svg>`;
        }
        return `<svg class="listen-svg" viewBox="0 0 16 16" aria-hidden="true" width="16" height="16"><rect x="0.5" y="3" width="15" height="10" rx="2.5" ry="2.5" fill="#FF0000"/><path d="M6.5 5.8v4.4L10.4 8z" fill="#fff"/></svg>`;
    }

    // Open a YouTube search for "artist - title". No Discogs round-trip — the
    // search page reliably surfaces a playable result even when Discogs has no
    // video on file, and it lets the user pick if the first hit is the wrong
    // mix/edit. `album` is included only as a fallback when title is missing.
    _handleYtButtonClick(btn) {
        if (!btn) return;
        const artist = (btn.dataset.ytArtist || '').trim();
        const title = (btn.dataset.ytTitle || btn.dataset.ytAlbum || '').trim();
        const query = [artist, title].filter(Boolean).join(' - ');
        if (!query) {
            this.showNotification?.('No artist/title to search.', 'info');
            return;
        }
        window.open(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`, '_blank', 'noopener');
    }
}
