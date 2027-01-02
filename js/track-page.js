// Track page — one local track in the context of the collection.
//
// Header: the track's facts, every one a live entity link. Below: the collection's other tracks on
// the same label (the artist's own are Info's In your library).

import { lateLoading } from './page-fade.js';
import { keyToCamelot } from './key-compat.js';
import { entityLinkHtml, wireEntityLinks } from './entity-links.js';
import { artistCreditHtml } from './credit-links.js';
import { splitGenreField } from './filter-rules.js';
import { coverArtUrl, hasCoverArt } from './cover-art.js';
import { trackActions } from './track-actions.js';
import { listGigs, setLaneMembership, onGigsChanged } from './gigs.js';
import { buildRoute } from './router.js';
import { playlistLinkRoute } from './collection-columns.js';
import { renderObjectPage } from './object-page.js';
import { escapeHtml } from './html.js';
import { ACTION_ICONS, iconButtonHtml } from './action-icons.js';
import { ICONS } from './symbols.js';
import { VIEWER, collectionTitle } from './viewer-profile.js';


const SAME_LABEL_CAP = 15;

const norm = (s) => String(s || '').trim().toLowerCase();
const bpmOf = (t) => {
    const n = Number(t?.bpm);
    return Number.isFinite(n) && n > 0 ? n : null;
};
const byTitle = (a, b) => norm(a.title).localeCompare(norm(b.title));

// Header chips: one per gig playlist the track is in, each linking to that playlist with a
// remove button, then one add button that opens the membership editor.
export function renderLaneChips(entries, trackId) {
    const chips = (entries || []).map((e) => `<span class="tkp-lane-chip"><a href="${escapeHtml(buildRoute(playlistLinkRoute(e.gigId, e.laneId)))}">${escapeHtml(e.gigName)} › ${escapeHtml(e.laneName)}</a><button type="button" data-lane-remove="${escapeHtml(`${e.gigId}|${e.laneId}`)}" aria-label="Remove from ${escapeHtml(e.gigName)} › ${escapeHtml(e.laneName)}">×</button></span>`).join('');
    return `<div class="lp-header-meta tkp-lanes">${chips ? `In gigs · ${chips}` : ''}<button type="button" class="tkp-lane-add" data-lane-add data-track-id="${escapeHtml(trackId)}" aria-label="Add to a gig">+</button></div>`;
}

export function gigsContaining(gigs, trackId) {
    const id = String(trackId);
    return (gigs || []).filter(gig => (gig.playlists || []).some(lane =>
        (lane.trackIds || []).some(track => String(track) === id)));
}

/**
 * Pure: derive everything the track page shows from the track + the full
 * collection. No DOM, no I/O.
 */
export function computeTrackPageState(track, allTracks) {
    const label = norm(track.label);
    const bpm = bpmOf(track);
    const camelot = keyToCamelot(track.tonality);

    const sameLabel = label
        ? (allTracks || []).filter((t) => t.id !== track.id && norm(t.label) === label).sort(byTitle)
        : [];

    return {
        track,
        bpm: bpm == null ? null : Math.round(bpm),
        camelot,
        sameLabel,
    };
}

/** "Genre: Subgenre" as one link that filters Collection by both, as the table's cell and Info do; a subgenre alone filters Subgenre. */
export function genreLinkHtml(field) {
    const { genres: [genre] = [], subgenres: [subgenre] = [] } = splitGenreField(field);
    if (genre) return entityLinkHtml({ type: 'genre', name: genre, subgenres: subgenre ? [subgenre] : [], text: subgenre ? `${genre}: ${subgenre}` : genre });
    return subgenre ? entityLinkHtml({ type: 'subgenre', name: subgenre }) : escapeHtml(String(field ?? ''));
}

/** "Also on <label>": the label's other tracks, the label a link to its page; nothing when it has none. */
export function sameLabelHtml(track, rows, renderRow) {
    if (!track?.label || !rows?.length) return '';
    const shown = rows.slice(0, SAME_LABEL_CAP);
    const more = rows.length - shown.length;
    const moreHtml = more > 0
        ? `<p class="muted tkp-more">${entityLinkHtml({ type: 'label', name: track.label, text: `+${more} more` })}</p>`
        : '';
    return `
                <section class="lp-section tkp-same-label">
                    <div class="lp-section-head">
                        <h2 class="lp-section-title">Also on ${entityLinkHtml({ type: 'label', name: track.label })}</h2>
                    </div>
                    <ol class="tkp-list">${shown.map(renderRow).join('')}</ol>${moreHtml}
                </section>`;
}

export default class TrackPage {
    constructor({ app }) {
        this.app = app;
        this._state = null;
        this._offLinks = null;
        this._offGigs = null;
    }

    currentTrackId() { return this._state?.track?.id ?? null; }

    dispose() {
        if (this._offLinks) { this._offLinks(); this._offLinks = null; }
        if (this._offGigs) { this._offGigs(); this._offGigs = null; }
    }

    async render(trackId) {
        const app = this.app;
        const contentArea = document.getElementById('contentArea');
        const viewTitle = document.getElementById('viewTitle');
        const viewSubtitle = document.getElementById('viewSubtitle');
        if (!contentArea) return;
        this.dispose();

        viewTitle.textContent = collectionTitle();
        viewSubtitle.textContent = '';
        // The page before stays until this one's tracks are here; "Loading…" only after 200ms (page-fade.js).
        const loaded = lateLoading(contentArea, 'Loading track…');

        const route = app._route;
        const generation = (this._renderGeneration || 0) + 1;
        this._renderGeneration = generation;
        const isStale = () => app._route !== route || this._renderGeneration !== generation;
        const allTracks = await app._allTracks().finally(loaded);
        if (isStale()) return;
        const track = allTracks.find((t) => String(t.id) === String(trackId));
        if (!track) {
            contentArea.innerHTML = `
                <div class="label-page track-page">
                    <a href="#/collection" class="label-breadcrumb">Collection</a>
                    <div class="empty-state"><h3>Track not found</h3><p>It may have been removed from the collection.</p></div>
                </div>`;
            return;
        }

        const state = computeTrackPageState(track, allTracks);
        state.lanes = !VIEWER && typeof app._membershipIndex === 'function' ? (await app._membershipIndex()).get(String(track.id)) || [] : [];
        if (isStale()) return;
        this._state = state;
        viewTitle.textContent = collectionTitle();
        viewSubtitle.textContent = '';
        renderObjectPage(app, contentArea, {
            type: 'track', name: track.title || '(untitled)', id: track.id, tracks: [track], chips: [], pageClass: 'track-page',
            ...this._renderShell(state),
        });
        this._offLinks = wireEntityLinks(contentArea.querySelector('.track-page'), app);
        contentArea.querySelectorAll('[data-tkp-action]').forEach(button => button.addEventListener('click', async (event) => {
            const item = trackActions(app, [track.id]).find(action => action.id === button.dataset.tkpAction);
            if (!item) return;
            await item.run({ picker: event.shiftKey });
        }));
        contentArea.querySelector('[data-local-play-id]')?.addEventListener('click', () => {
            app.playLocalTrack?.(track, [track], { key: `track:${track.id}`, kind: 'track', label: track.title || 'Track', route: { view: 'track', name: track.id } });
        });
        contentArea.querySelector('[data-lane-add]')?.addEventListener('click', () => app._openGigLanePicker?.([track.id], { source: 'Track page' }));
        contentArea.querySelectorAll('[data-lane-remove]').forEach((button) => button.addEventListener('click', async () => {
            const [gigId, laneId] = button.dataset.laneRemove.split('|');
            try {
                const gig = await setLaneMembership(app.integrationManager.database, gigId, { trackIds: [track.id], removeLaneIds: [laneId] });
                if (!gig) throw new Error('that gig no longer exists');
            } catch (err) { app.showNotification?.(`Could not remove: ${err.message}`, 'error'); }
        }));
        // Any gig write (the editor, a chip's ×, quick-add) redraws the chips.
        if (!VIEWER) this._offGigs = onGigsChanged(() => { if (!isStale()) this.render(track.id); });
    }

    _renderShell(state) {
        const { track: t, sameLabel } = state;
        const art = hasCoverArt(t)
            ? `<img src="${escapeHtml(coverArtUrl(t))}" alt="" loading="lazy" decoding="async" data-art-fallback="cover-ph">`
            : '<span class="cover-ph" aria-hidden="true"></span>';

        const library = this.app?._tracksCache;
        const meta = [
            artistCreditHtml(t.artist, library),
            entityLinkHtml({ type: 'album', name: t.album, artist: t.artist }),
            entityLinkHtml({ type: 'label', name: t.label }),
        ].filter(Boolean).join('<span class="tkp-sep" aria-hidden="true">·</span>');

        const facts = [];
        if (state.bpm != null) facts.push(`<span class="tkp-fact"><span class="tkp-fact-k">BPM</span>${entityLinkHtml({ type: 'bpm', name: t.bpm })}</span>`);
        if (t.tonality) facts.push(`<span class="tkp-fact"><span class="tkp-fact-k">Key</span>${escapeHtml(t.tonality)}${state.camelot ? ` <span class="muted">${escapeHtml(state.camelot)}</span>` : ''}</span>`);
        if (t.year) facts.push(`<span class="tkp-fact"><span class="tkp-fact-k">Year</span>${entityLinkHtml({ type: 'year', name: String(t.year).trim() })}</span>`);
        if (t.genre) facts.push(`<span class="tkp-fact"><span class="tkp-fact-k">Genre</span>${genreLinkHtml(t.genre)}</span>`);
        const tags = Array.isArray(t.tags) ? t.tags.filter(Boolean) : [];
        if (tags.length) {
            facts.push(`<span class="tkp-fact"><span class="tkp-fact-k">Tags</span>${tags.map((x) => entityLinkHtml({ type: 'tag', name: x, extraClass: 'tkp-tag' })).join('')}</span>`);
        }

        // ★ and Explore are the shared header's; the artist and label are links above.
        const actions = VIEWER ? [] : trackActions(this.app, [t.id]).filter((item) => ['playlist', 'review'].includes(item.id));
        const playControl = this.app?.localPlayControlHtml?.(t, { page: true }) || '';

        return {
            artHtml: art,
            subHtml: `<div class="op-sub tkp-meta">${meta}</div>`,
            extraHtml: `<div class="tkp-facts">${facts.join('')}</div>${VIEWER ? '' : renderLaneChips(state.lanes, t.id)}`,
            actionsHtml: `${playControl}${actions.map((item) => iconButtonHtml(item.id, `${item.label}${item.key ? ` (${item.key})` : ''}`, { cls: 'lp-action lp-icon', attrs: `data-tkp-action="${item.id}"`, glyph: item.id === 'review' ? ICONS.tag : ACTION_ICONS.playlist })).join('')}`,
            keptHtml: sameLabelHtml(t, sameLabel, (row) => this._renderRow(row)),
        };
    }

    _renderRow(t) {
        const cam = keyToCamelot(t.tonality);
        return `
            <li class="tkp-row">
                ${entityLinkHtml({ type: 'track', name: t.id, text: t.title || '(untitled)', extraClass: 'tkp-row-title' })}
                <span class="tkp-row-artist">${artistCreditHtml(t.artist, this.app?._tracksCache)}</span>
                <span class="tkp-row-key">${escapeHtml(cam || t.tonality || '')}</span>
                <span class="tkp-row-bpm">${entityLinkHtml({ type: 'bpm', name: t.bpm })}</span>
            </li>`;
    }
}
