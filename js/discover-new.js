// Discover › New Releases: recent releases from the artists and labels you own,
// favorites first, from every release source the server knows
// (GET /api/discover/new-releases), then the Bandcamp accounts you follow but
// own nothing from. Opening the tab asks the server to re-check stale favorites.
import { ICONS, iconAct } from './symbols.js';
import { linkIcon } from './site-links.js';
import { shortlistButtonHtml, markShortlisted } from './action-icons.js';
import { renderBandcampFollowDiff } from './bandcamp-diff.js';
import { panelView } from './detail-panel.js';
import { shortlistItemFromRelease, addShortlistItem, RELEASES_CHANGED } from './shortlist.js';
import { buildRoute } from './router.js';
import { entityId } from './credits-graph.js';
import { entityLinkHtml, wireEntityLinks } from './entity-links.js';
import { mountUnlinkedLine } from './entity-links-row.js';
import { escapeHtml as esc } from './html.js';
import { VIEWER } from './viewer-profile.js';
import { canEdit } from './capabilities.js';
import { PHONE } from './phone.js';
import { openActionMenu } from './action-menu.js';

export const GROUP_TITLES = { upcoming: 'Upcoming', week: 'This week', month: 'This month', earlier: 'Earlier', year: 'This year' };
export const SOURCE_NAMES = { discogs: 'Discogs', bandcamp: 'Bandcamp', spotify: 'Spotify' };
const RELOAD_KINDS = new Set(['artist-releases', 'label-releases', 'release']);
const RELOAD_MS = 1500;

/** "30 Oct", "30 Oct 2025", "Oct 2026" or "2026", in UTC so a date never shifts a day. */
export function formatReleaseDate(row, now = Date.now()) {
    if (!row?.date) return row?.year ? String(row.year) : '';
    const [y, m, d] = row.date.split('-').map(Number);
    const at = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
    const month = at.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' });
    if (row.datePrecision === 'month' || !d) return `${month} ${y}`;
    return y === new Date(now).getUTCFullYear() ? `${d} ${month}` : `${d} ${month} ${y}`;
}

/** Where "Open" goes: Discogs when there is a Discogs source, else its own page (Bandcamp). */
export function openTarget(row) {
    const sources = row?.sources || [];
    const discogs = sources.find((s) => s.source === 'discogs' && s.url);
    if (discogs) return { label: 'Open on Discogs', href: discogs.url };
    const other = sources.find((s) => s.url);
    return other ? { label: `Open on ${SOURCE_NAMES[other.source] || other.source}`, href: other.url } : null;
}

/**
 * The lines above the list, from each provider's status and the failed checks.
 * Never claims "nothing new" while a source is unchecked, checking or failing.
 * → { lines: [{ text, href?, retry? }], nothingNew, unchecked }
 */
export function statusLines({ status = {}, failures = [], groups = [] } = {}) {
    const lines = [];
    const push = (line) => { if (!lines.some((l) => l.text === line.text)) lines.push(line); };
    let checking = 0, of = 0, settled = true;
    for (const [id, st] of Object.entries(status)) {
        const name = SOURCE_NAMES[id] || id;
        if (st.state === 'disconnected') {
            settled = false;
            push(id === 'discogs' ? { text: 'Connect Discogs to check for new releases.', href: '#/settings?section=sources' } : { text: `Connect ${name} in Settings to check releases.`, href: '#/settings' });
        } else if (st.state === 'rate-limited') { settled = false; push({ text: 'Checking later' }); }
        else if (st.state === 'paused') { settled = false; push({ text: `${name}: paused` }); }
        else if (st.state === 'off') { if (id === 'discogs') { settled = false; push({ text: 'Discogs: off' }); } }
        else { checking += Number(st.checking) || 0; of += Number(st.of) || 0; }
    }
    if (checking > 0) { settled = false; push({ text: `Checking ${checking} of ${of}` }); }
    if (failures.length) push({ text: `${failures.length} could not be checked`, retry: true });
    const empty = !groups.some((g) => g.releases?.length);
    const unchecked = settled && !failures.length && of === 0 && Object.keys(status).length > 0;
    return { lines, nothingNew: empty && settled && !failures.length && !unchecked, unchecked: empty && unchecked };
}

/** The answer with one artist's or label's releases alone (`only`, its entity id: a mark on Favorites' page); all of it without one. */
export function narrowReleases(data, only) {
    if (!only) return data;
    const groups = (data?.groups || []).map((g) => ({ ...g, releases: (g.releases || []).filter((r) => (r.entityIds || []).includes(only)) })).filter((g) => g.releases.length);
    return { ...data, groups };
}

const sourceMarks = (row) => (row.sources || []).map((s) => `<span class="nr-src nr-src--${esc(s.source)}" title="${esc(SOURCE_NAMES[s.source] || s.source)}">${esc((SOURCE_NAMES[s.source] || s.source).charAt(0))}</span>`).join('');

/** What a row's dot says: filled, it is in the library; hollow, it may be. Nothing is said of the rest. */
export const ownedWord = (row) => (row.owned ? 'In your library' : row.ownership === 'uncertain' ? 'May be yours' : '');
const ownedDot = (row) => { const word = ownedWord(row); return `<span class="nr-owned">${word ? `<span class="op-own${row.owned ? '' : ' is-maybe'}" role="img" aria-label="${word}" title="${word}"></span>` : ''}</span>`; };

/** Show in Discover: the release, else the owned artist or label it came from. */
const discoverFocus = (row) => (row.discogsReleaseId ? `release:discogs:${row.discogsReleaseId}` : (row.entityIds || []).find((id) => /^(artist|label):/.test(id)) || '');

/** One row. `onShortlist` is the set of shortlist ids already held. On a phone Shortlist stays on the row and the rest is in its ⋯. */
export function releaseRowHtml(row, { now = Date.now(), onShortlist = new Set(), shortlistId = '', phone = PHONE } = {}) {
    const cover = row.cover
        ? `<img class="nr-cover" src="${esc(row.cover)}" alt="" loading="lazy" decoding="async">`
        : '<span class="nr-cover nr-cover--empty" aria-hidden="true"></span>';
    const open = openTarget(row);
    const listed = onShortlist.has(shortlistId);
    // The artist and label the release came from are owned: each links to its page.
    const owns = (type, name) => Boolean(name) && (row.entityIds || []).includes(entityId(type, name));
    const meta = [['artist', row.artist], ['label', row.label]].filter(([, name]) => name)
        .map(([type, name]) => (owns(type, name) ? entityLinkHtml({ type, name }) : esc(name))).join(' · ');
    const focus = discoverFocus(row);
    const more = phone ? '<button type="button" class="nr-act nr-icon nr-more" data-nr-more aria-label="More" aria-haspopup="menu">⋯</button>' : `
            ${open ? iconAct('a', `href="${esc(open.href)}" target="_blank" rel="noopener"`, esc(open.label), linkIcon(open.href)) : ''}
            ${focus ? iconAct('a', `href="${esc(buildRoute({ view: 'discover', focus }))}" data-nr-show`, 'Show in Discover', ICONS.compass) : ''}
            ${VIEWER ? '' : iconAct('button', 'type="button" data-nr-dismiss', 'Dismiss', ICONS.dismiss)}`;
    return `<li class="nr-row${row.favorite ? ' is-favorite' : ''}" data-nr-key="${esc(row.key)}" tabindex="0" role="button" aria-label="${esc([`${row.artist || ''} ${row.title}`.trim(), ownedWord(row)].filter(Boolean).join(', '))}">
        ${cover}
        <span class="nr-main"><span class="nr-title">${esc(row.title)}</span><span class="nr-meta">${meta}</span></span>
        <span class="nr-date">${esc(formatReleaseDate(row, now))}</span>
        ${ownedDot(row)}
        <span class="nr-srcs">${sourceMarks(row)}</span>
        <span class="nr-actions">
            ${VIEWER ? '' : shortlistButtonHtml('data-nr-shortlist', listed)}${more}
        </span>
    </li>`;
}

/** A phone's ⋯ on a row: what the Mac's row has beside Shortlist, in its order. `run` by id: open, show, dismiss. */
export function releaseMenuItems(row, run = {}) {
    const open = openTarget(row);
    return [
        open && { id: 'open', label: open.label, run: () => run.open(open.href) },
        discoverFocus(row) && { id: 'show', label: 'Show in Discover', run: () => run.show(buildRoute({ view: 'discover', focus: discoverFocus(row) })) },
        !VIEWER && { id: 'dismiss', label: 'Dismiss', run: () => run.dismiss() },
    ].filter(Boolean);
}

export function newReleasesHtml(data, { now = Date.now(), onShortlist = new Set(), idOf = () => '', only = '' } = {}) {
    const { lines, nothingNew, unchecked } = statusLines(data);
    // A listening copy connects and checks nothing: no Connect line, no failed checks to retry.
    const copy = !VIEWER && !canEdit();
    const shown = copy ? lines.filter((l) => !l.href && !l.retry) : lines;
    const line = (l) => (VIEWER || copy ? esc(l.text) : l.href ? `<a href="${esc(l.href)}">${esc(l.text)}</a>`
        : l.retry ? `${esc(l.text)} — <button type="button" class="btn-link" data-nr-retry>retry</button>` : esc(l.text));
    const status = shown.length ? `<p class="nr-status" role="status">${shown.map(line).join(' · ')}</p>` : '';
    const groups = (data.groups || []).map((g) => `<section class="nr-group" data-nr-group="${esc(g.key)}">
        <h2 class="nr-group-title">${esc(GROUP_TITLES[g.key] || g.key)}</h2>
        <ul class="nr-list">${g.releases.map((r) => releaseRowHtml(r, { now, onShortlist, shortlistId: idOf(r) })).join('')}</ul>
    </section>`).join('');
    const empty = nothingNew ? `<p class="nr-empty">Nothing new from ${only ? esc(only) : 'your artists and labels'}.</p>`
        : unchecked ? '<p class="nr-empty">No artists or labels checked yet.</p>' : '';
    return `<div class="nr-view">${status}${canEdit() && !only ? '<div data-nr-unlinked></div>' : ''}${groups}${empty}${VIEWER || only ? '' : '<section class="nr-bandcamp" data-nr-bandcamp></section>'}</div>`;
}

const defaultFetch = (...a) => globalThis.fetch(...a);

export default class DiscoverNewView {
    constructor({ app, fetchImpl = defaultFetch }) {
        this.app = app;
        this.fetchImpl = fetchImpl;
        this.generation = 0;
        this.unsubscribe = null;
        this.timer = null;
        this.rows = new Map();
    }

    teardown() {
        this.generation++;
        this.unsubscribe?.();
        this.unsubscribe = null;
        clearTimeout(this.timer);
        this.timer = null;
    }

    async _json(url, init) {
        const res = await this.fetchImpl(url, init);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
    }

    _refresh(body = {}) {
        return this._json('/api/discover/new-releases/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    }

    /** `route.only`: the one artist or label it is narrowed to. */
    async render(contentArea, route = null) {
        this.teardown();
        const generation = this.generation;
        const live = () => generation === this.generation && contentArea.isConnected;
        document.getElementById('viewTitle').textContent = 'Discover';
        document.getElementById('viewSubtitle').textContent = '';
        const was = this.only;
        this.only = route?.only || null;
        this.app._paintOnly?.(this.only);
        // × on the token: the whole list at once, from the answer held, while a new one is asked for.
        if (was && was !== this.only && this.data && contentArea.querySelector('.nr-view')) await this._paint(contentArea, live, this.data);
        // Asking for a check writes: never from the viewer or a listening copy.
        if (canEdit()) await this._refresh();
        if (!live()) return;
        await this._paint(contentArea, live);
        if (!live()) return;
        const offQueue = this.app.discogsQueue?.onJobDone?.((job) => {
            if (!RELOAD_KINDS.has(job?.kind) || this.timer) return;
            this.timer = setTimeout(() => { this.timer = null; if (live()) this._paint(contentArea, live); }, RELOAD_MS);
        });
        // The release panel shortlists and dismisses too.
        const onChanged = () => { if (live()) this._paint(contentArea, live); };
        window.addEventListener(RELEASES_CHANGED, onChanged);
        this.unsubscribe = () => { offQueue?.(); window.removeEventListener(RELEASES_CHANGED, onChanged); };
    }

    /** Draw New Releases' answer: `held`, one already here, else a new one. */
    async _paint(contentArea, live, held = null) {
        let data = held;
        try { if (!data) data = this.data = await this._json('/api/discover/new-releases'); } catch (err) {
            if (!live()) return;
            contentArea.innerHTML = `<div class="nr-view"><p class="nr-status" role="status">New releases could not be loaded${VIEWER ? '' : ' — <button type="button" class="btn-link" data-nr-reload>retry</button>'}</p></div>`;
            contentArea.querySelector('[data-nr-reload]')?.addEventListener('click', () => this._paint(contentArea, live));
            return;
        }
        data = narrowReleases(data, this.only);
        const only = this.only ? this.app._nameOf?.(this.only) || this.only : '';
        const db = this.app.integrationManager?.database;
        const listed = VIEWER ? [] : await db?.listShortlist?.().catch(() => []) || [];
        if (!live()) return;
        const onShortlist = new Set(listed.map((i) => String(i.id)));
        const idOf = (r) => shortlistItemFromRelease(r, '')?.id || '';
        this.rows = new Map((data.groups || []).flatMap((g) => g.releases).map((r) => [r.key, r]));
        const scroller = contentArea.closest?.('.main-scroll');
        const top = scroller?.scrollTop || 0;
        contentArea.innerHTML = newReleasesHtml(data, { onShortlist, idOf, only });
        wireEntityLinks(contentArea.querySelector('.nr-view'), this.app);
        if (scroller) scroller.scrollTop = top;
        this._wire(contentArea, live);
        if (!VIEWER && !this.only) {
            this._mountBandcamp(contentArea.querySelector('[data-nr-bandcamp]'), live);
            mountUnlinkedLine(contentArea.querySelector('[data-nr-unlinked]'), { fetchJson: (url) => this._json(url) });
        }
    }

    async _mountBandcamp(mount, live) {
        if (!mount) return;
        try {
            const [tracks, accounts] = await Promise.all([this.app._allTracks(), this.app.integrationManager?.database?.getBandcampAccounts?.() || []]);
            if (!live() || !mount.isConnected) return;
            mount.innerHTML = '<h2 class="nr-group-title">Followed on Bandcamp</h2>';
            renderBandcampFollowDiff(mount, tracks, accounts);
        } catch (_) { mount.innerHTML = ''; }
    }

    _wire(root, live) {
        const app = this.app;
        root.querySelector('[data-nr-retry]')?.addEventListener('click', async (e) => {
            e.currentTarget.disabled = true;
            await this._refresh({ retry: true });
            if (live()) this._paint(root, live);
        });
        root.querySelectorAll('.nr-row').forEach((el) => {
            const row = this.rows.get(el.dataset.nrKey);
            if (!row) return;
            const openPanel = () => { if (panelView('release')) app.panel?.show('release', { release: row }, { trigger: el }); };
            el.addEventListener('click', (e) => { if (!e.target.closest('a, button')) openPanel(); });
            el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === el) openPanel(); });
            // The map opens on the artist or label and selects this release there; one with a Discogs id is its own address.
            const showing = () => { app._discoverPick = row.discogsReleaseId ? null : row.key; };
            const dismiss = async () => {
                try {
                    await app.integrationManager.database.dismissReleases(row.dismissKeys);
                    el.remove();
                    root.querySelectorAll('.nr-group').forEach((g) => { if (!g.querySelector('.nr-row')) g.remove(); });
                    if (this.only && !root.querySelector('.nr-row')) this._paint(root, live);
                } catch (err) { app.showNotification?.(`Not dismissed: ${err?.message || err}`, 'error'); }
            };
            el.querySelector('[data-nr-show]')?.addEventListener('click', showing);
            el.querySelector('[data-nr-more]')?.addEventListener('click', () => openActionMenu({
                label: row.title, phone: true, sheets: app.sheets,
                items: releaseMenuItems(row, { open: (href) => window.open(href, '_blank', 'noopener'), show: (hash) => { showing(); window.location.hash = hash; }, dismiss }),
            }));
            el.querySelector('[data-nr-shortlist]')?.addEventListener('click', async (e) => {
                const btn = e.currentTarget;
                btn.disabled = true;
                try {
                    await addShortlistItem(app, shortlistItemFromRelease(row, 'new-releases'));
                    markShortlisted(btn);
                } catch (err) {
                    btn.disabled = false;
                    app.showNotification?.(`Shortlist not saved: ${err?.message || err}`, 'error');
                }
            });
            el.querySelector('[data-nr-dismiss]')?.addEventListener('click', dismiss);
        });
    }
}
