// The detail panel for a release you don't own (yet): from New Releases rows,
// Shortlist rows and, later, graph nodes. Title, artist, label, date or year,
// format; the tracklist once fetched, with Shortlist on each track; Shortlist
// for the whole release; Open on Discogs (or its own page without a Discogs
// id), a Bandcamp search, Dismiss. ▶ previews it where a source can (preview.js), else it says No preview;
// it says whether it is yours, and why it is near what it was found from. No ★ and no page: Discogs is its page.
//
// Payload: { release, context } — `context`: what it is near on the map ({ id, name }), or none; `release`: a New Releases row, a shortlist item, or any object
// with title and artist plus what it knows (discogsReleaseId, sources,
// tracklist, label/labelName, date/year, format, cover/thumb, dismissKeys).
import { ICONS, iconAct } from './symbols.js';
import { shortlistButtonHtml, markShortlisted } from './action-icons.js';
import { siteLinks, siteRowHtml } from './site-links.js';
import { registerPanelView, reasonText } from './detail-panel.js';
import { reasonWords } from './graph/reason-words.js';
import { previewKind } from './preview.js';
import { VIEWER } from './viewer-profile.js';
import { dbGet } from './db-client.js';
import { tracklistOf } from './shortlist-match.js';
import { shortlistItemFromRelease, shortlistItemFromTrack, addShortlistItem, RELEASES_CHANGED } from './shortlist.js';
import { formatReleaseDate, openTarget } from './discover-new.js';
import { escapeHtml as esc } from './html.js';
import { canEdit } from './capabilities.js';

/** Fill in what a shortlist item or a bare release lacks: sources, label, keys. */
export function normaliseRelease(r = {}) {
    const discogsReleaseId = r.discogsReleaseId != null && r.discogsReleaseId !== '' ? String(r.discogsReleaseId) : null;
    let sources = Array.isArray(r.sources) ? r.sources : [];
    if (!sources.length) {
        if (discogsReleaseId) sources = [{ source: 'discogs', id: discogsReleaseId, url: `https://www.discogs.com/release/${discogsReleaseId}` }];
        else if (r.url) sources = [{ source: /bandcamp\.com/.test(r.url) ? 'bandcamp' : 'link', id: r.url, url: r.url }];
    }
    return {
        ...r, discogsReleaseId, sources,
        label: r.label || r.labelName || '', cover: r.cover || r.thumb || '',
        dismissKeys: Array.isArray(r.dismissKeys) && r.dismissKeys.length ? r.dismissKeys : sources.filter((s) => s.source !== 'link').map((s) => `${s.source}:${s.id}`),
    };
}

/** Where the tracklist stands: { state: 'ready'|'loading'|'none'|'disconnected', tracks }. */
export function tracklistState(release, stored, { connected = true } = {}) {
    const own = tracklistOf(release.tracklist);
    if (own) return { state: 'ready', tracks: own };
    const fromStore = tracklistOf(stored?.tracklist);
    const positioned = (stored?.tracklistVersion ?? 0) >= 2;
    if (fromStore && positioned) return { state: 'ready', tracks: fromStore };
    if (!release.discogsReleaseId) return { state: 'none', tracks: [] };
    if (!connected) return { state: fromStore ? 'ready' : 'disconnected', tracks: fromStore || [] };
    return { state: fromStore ? 'refreshing' : 'loading', tracks: fromStore || [] };
}


/** Is it yours, as far as its source says; '' for a release nobody checked (a shortlist item). */
function ownedWord(r) {
    if (r.owned || r.ownership === 'owned') return 'In library';
    if (r.ownership === 'uncertain') return 'May be yours';
    return r.ownership === 'none' || r.owned === false ? 'Not in your library' : '';
}

/** Its ▶ or ❚❚, or null: 'bandcamp' or 'youtube' (`kind`). A visitor's map plays nothing. */
const previewAct = (kind, playing) => (kind ? iconAct('button', 'type="button" data-rp-preview', playing ? 'Stop preview' : `Preview on ${kind === 'bandcamp' ? 'Bandcamp' : 'YouTube'}`, playing ? '❚❚' : ICONS.play) : '');

/** Why it is near `context`, as the map's own reasons; nothing for that artist's or label's own release. */
function whyHtml(r, context) {
    if (!context?.name) return '';
    const why = (r.reasons || []).filter((x) => reasonWords(x));
    if (why.length) return `<section class="dp-section dp-why"><h4>Why near ${esc(context.name)}</h4><ul>${why.map((x) => `<li>${reasonText(x)}</li>`).join('')}</ul></section>`;
    return r.source === context.id ? '' : `<div class="dp-note">Near ${esc(context.name)}</div>`;
}

export function releasePanelHtml(release, { tracks = { state: 'loading', tracks: [] }, listed = new Set(), now = Date.now(), context = null, preview = null, playing = false, visitor = VIEWER } = {}) {
    const r = release;
    const whole = shortlistItemFromRelease(r, '')?.id;
    const open = openTarget(r);
    const date = formatReleaseDate(r, now);
    const meta = [r.label, date, r.format].filter(Boolean).map(esc).join(' · ');
    const trackRow = (t) => {
        const id = shortlistItemFromTrack(r, t, '')?.id;
        const on = listed.has(id);
        const artist = t.artist && t.artist !== r.artist ? `<span class="rp-track-artist">${esc(t.artist)}</span>` : '';
        return `<li class="rp-track"><span class="rp-pos">${esc(t.position || '')}</span><span class="rp-track-title">${esc(t.title)}${artist}</span>
            ${shortlistButtonHtml(`data-rp-track="${esc(id)}"`, on)}</li>`;
    };
    const list = tracks.tracks.length ? `<ol class="rp-tracks">${tracks.tracks.map(trackRow).join('')}</ol>` : '';
    const note = tracks.state === 'loading' ? '<div class="dp-skel" style="width:70%"></div><div class="dp-skel" style="width:52%"></div>'
        : tracks.state === 'disconnected' ? (canEdit() ? '<a class="dp-note dp-link" href="#/settings">Connect Discogs in Settings</a>' : '<div class="dp-note">Discogs: snapshot</div>')
            : tracks.state === 'none' && !list ? '<div class="dp-note">No tracklist</div>' : '';
    return `<div class="dp-head"><div class="dp-eyebrow">Release</div></div>
        <div class="dp-body rp-body">
            ${r.cover ? `<img class="rp-cover" src="${esc(r.cover)}" alt="" width="96" height="96">` : ''}
            <h3 class="dp-name">${esc(r.title)}</h3>
            <div class="dp-meta">${esc(r.artist || '')}</div>
            ${meta ? `<div class="dp-meta">${meta}</div>` : ''}
            <div class="dp-meta" data-rp-state>${[ownedWord(r), visitor || preview ? '' : 'No preview'].filter(Boolean).join(' · ')}</div>
            <div class="dp-actions">
                ${visitor ? '' : previewAct(preview, playing)}
                ${shortlistButtonHtml(`data-rp-shortlist`, listed.has(whole))}
                ${iconAct('button', `type="button" data-rp-dismiss${r.dismissKeys.length ? '' : ' disabled'}`, 'Dismiss', ICONS.dismiss)}
            </div>
            <div data-rp-video></div>
            ${whyHtml(r, context)}
            <section class="dp-section" data-rp-tracklist><h4>Tracklist</h4>${list}${note}</section>
            ${open && !/discogs\.com|bandcamp\.com/.test(open.href) ? `<nav class="dp-links" aria-label="Links"><a href="${esc(open.href)}" target="_blank" rel="noopener">${esc(open.label)}</a></nav>` : ''}
            ${siteRowHtml(siteLinks({ type: 'release', name: r.title, artist: r.artist, sources: r.sources, discogsReleaseId: r.discogsReleaseId }))}
        </div>`;
}

registerPanelView('release', {
    async render(host, { release: raw, context = null }, { panel, app, live, opts: { focus = true } = {} }) {
        const release = normaliseRelease(raw);
        const id = release.discogsReleaseId;
        panel.current = { type: 'release', id: release.key || (id ? `release:discogs:${id}` : null), name: release.title };
        const db = app.integrationManager?.database;
        const connected = Boolean(app.hasBackend && app.backendServices?.discogs);
        const key = release.key || (id ? `release:discogs:${id}` : null);
        let asked = false;

        const paint = async () => {
            const [stored, items] = await Promise.all([
                id ? dbGet('release_credits', id).catch(() => null) : null,
                db?.listShortlist?.().catch(() => []) ?? [],
            ]);
            // A playing video lives in the pane: it stays while it plays.
            if (!live() || (app.preview?.frame && host.contains(app.preview.frame))) return;
            const tracks = tracklistState(release, stored, { connected });
            host.innerHTML = releasePanelHtml(release, { tracks, listed: new Set((items || []).map((i) => String(i.id))), context, preview: previewKind(release, { discogs: connected }), playing: Boolean(app.preview?.isPlaying(key) && app.preview.playing) });
            wire(tracks);
            if ((tracks.state === 'loading' || tracks.state === 'refreshing') && !asked) {
                asked = true;
                app.discogsQueue?.focus?.({ focus: [`release:discogs:${id}`] });
            }
        };

        const wire = (tracks) => {
            host.querySelector('[data-rp-preview]')?.addEventListener('click', () => {
                const { preview } = app;
                // A video has no pause of its own here: pressed again, it ends.
                if (preview?.isPlaying(key) && preview.state.kind === 'youtube') return preview.stop();
                return preview?.play(release, { key, host: host.querySelector('[data-rp-video]') });
            });
            host.querySelector('[data-rp-shortlist]')?.addEventListener('click', async (e) => {
                const btn = e.currentTarget;
                btn.disabled = true;
                const item = shortlistItemFromRelease({ ...release, tracklist: tracks.state === 'ready' ? tracks.tracks : release.tracklist }, 'release-panel');
                try { await addShortlistItem(app, item); markShortlisted(btn); window.dispatchEvent(new CustomEvent(RELEASES_CHANGED)); }
                catch (err) { btn.disabled = false; app.showNotification?.(`Shortlist not saved: ${err?.message || err}`, 'error'); }
            });
            host.querySelectorAll('[data-rp-track]').forEach((btn) => btn.addEventListener('click', async () => {
                const track = tracks.tracks.find((t) => shortlistItemFromTrack(release, t, '')?.id === btn.dataset.rpTrack);
                if (!track) return;
                btn.disabled = true;
                try { await addShortlistItem(app, shortlistItemFromTrack(release, track, 'release-panel')); markShortlisted(btn); window.dispatchEvent(new CustomEvent(RELEASES_CHANGED)); }
                catch (err) { btn.disabled = false; app.showNotification?.(`Shortlist not saved: ${err?.message || err}`, 'error'); }
            }));
            host.querySelector('[data-rp-dismiss]')?.addEventListener('click', async () => {
                try {
                    await db.dismissReleases(release.dismissKeys);
                    panel.close();
                    window.dispatchEvent(new CustomEvent(RELEASES_CHANGED, { detail: { dismissed: release.dismissKeys } }));
                } catch (err) { app.showNotification?.(`Not dismissed: ${err?.message || err}`, 'error'); }
            });
            host.querySelector('.rp-cover')?.addEventListener('error', (e) => { e.target.hidden = true; }, { once: true });
        };

        // Only its button follows the preview: the list below never moves under the pointer.
        const offPreview = app.preview?.onChange?.(() => {
            const btn = live() && host.querySelector('[data-rp-preview]');
            if (!btn) return;
            const on = app.preview.isPlaying(key) && app.preview.playing, label = on ? 'Stop preview' : 'Preview';
            btn.innerHTML = on ? '❚❚' : ICONS.play; btn.title = label; btn.setAttribute('aria-label', label);
        });
        panel.unsubscribe = offPreview || null;
        if (id && app.discogsQueue?.onJobDone) {
            const offQueue = app.discogsQueue.onJobDone((job) => {
                if (live() && (job?.entityIds || []).includes(`release:discogs:${id}`)) paint();
            });
            panel.unsubscribe = () => { offPreview?.(); offQueue?.(); };
        }
        await paint();
        if (focus && live()) host.querySelector('button')?.focus();
    },
});
