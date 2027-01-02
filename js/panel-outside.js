// The detail panel for an artist or label you don't own, from a Discover graph
// node: type, name, "Not in your library" and how it is connected to what it was
// reached from ("Remixed DDS", link-words.js); why it is near the focus, with
// sources; its latest 12 releases newest first, each with Shortlist, a row
// opening that release and a dot on one already in your library; relations chips.
// Its sites stand under the name (site-links.js). No ★ and no page: Discogs is its page.
//
// Payload: { node, context } — an outside node from /api/atlas (id, type, name,
// discogsId, reasons, link) and the focus or anchor it sits near. Reads the Discogs
// cache only (discogs_releases, entity_relations); it never asks Discogs.
import { siteLinks, siteRowHtml } from './site-links.js';
import { registerPanelView } from './detail-panel.js';
import { dbGet } from './db-client.js';
import { canEdit } from './capabilities.js';
import { reasonWords, SIGNAL_NAMES } from './graph/reason-words.js';
import { ownershipStates } from './library-ownership.js';
import { shortlistItemFromRelease, addShortlistItem, RELEASES_CHANGED } from './shortlist.js';
import { entityId } from './credits-graph.js';
import { linkWords } from './link-words.js';
import { shortlistButtonHtml, markShortlisted } from './action-icons.js';
import { cachedRelease, discogsName, relationLocals } from './discogs-section.js';
import { EntityRelations } from './entity-relations.js';
import { escapeHtml as esc } from './html.js';

export const OUTSIDE_RELEASES = 12;
const EYEBROW = { artist: 'Artist', label: 'Label' };
const isMain = (role) => !role || /^main$/i.test(String(role));

/** Its latest releases, newest first, one per title: an artist's own (main role), a label's all. */
export function outsideReleases(row, { type = 'artist', name = '', limit = OUTSIDE_RELEASES } = {}) {
    const seen = new Set(), out = [];
    const list = (Array.isArray(row?.releases) ? row.releases : []).filter((e) => e?.title && (type !== 'artist' || isMain(e.role)));
    for (const e of [...list].sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0))) {
        const key = String(e.title).toLowerCase().trim();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(cachedRelease(e, { type, name }));
        if (out.length >= limit) break;
    }
    return out;
}

/** Relations as chips: { name, kind, local } — `local` is the library entity id when it is in your library. */
export function outsideRelations(row, isOwned = () => false, locals = {}) {
    const rel = row?.relations || {}, type = row?.type === 'label' ? 'label' : 'artist';
    const lists = type === 'artist'
        ? [['alias', rel.aliases], ['member', rel.members], ['group', rel.groups]]
        : [['sublabel', rel.sublabels], ['parent', rel.parentLabel ? [rel.parentLabel] : []]];
    const out = [];
    for (const [kind, list] of lists) {
        for (const x of Array.isArray(list) ? list : []) {
            if (!x?.name) continue;
            const name = discogsName(x.name), id = entityId(type, name);
            out.push({ name, kind, local: id && isOwned(id) ? id : locals[`${type}:${x.id}`] || null });
        }
    }
    return out;
}

/** A reason as "Why near" says it, each name in it you own a link to it. `isOwned(id)`. */
export function reasonHtml(r, isOwned = () => false) {
    const d = r.detail || {}, words = reasonWords(r), found = [];
    for (const name of new Set([d.name, d.via, ...(Array.isArray(d.shared) ? d.shared : [])].filter((n) => typeof n === 'string' && n))) {
        const id = [entityId('artist', name), entityId('label', name)].find((x) => x && isOwned(x));
        // The name itself, not letters inside a longer word.
        const at = id ? [...words.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'gu'))].find((m) => !found.some((f) => m.index < f.end && f.at < m.index + name.length)) : null;
        if (at) found.push({ at: at.index, end: at.index + name.length, id, name });
    }
    let html = '', from = 0;
    for (const f of found.sort((a, b) => a.at - b.at)) { html += `${esc(words.slice(from, f.at))}<button type="button" class="lnk" data-op-local="${esc(f.id)}">${esc(f.name)}</button>`; from = f.end; }
    return `<span class="dp-src">${esc(SIGNAL_NAMES[r.signal] || r.signal)}</span> ${html}${esc(words.slice(from))}`;
}

/** `owned`: the keys of the releases already in the library; `isOwned(id)`: an artist or label that is. */
export function outsidePanelHtml({ node, context = null, releases = null, relations = [], listed = new Set(), owned = new Set(), isOwned = () => false }) {
    const how = linkWords(node.link);
    const why = (node.reasons || []).filter((r) => reasonWords(r));
    const reasons = why.length && context ? `<section class="dp-section dp-why"><h4>Why near ${esc(context.name)}</h4><ul>${why.map((r) => `<li>${reasonHtml(r, isOwned)}</li>`).join('')}</ul></section>` : '';
    const row = (r) => {
        const id = shortlistItemFromRelease(r, '')?.id, on = listed.has(String(id));
        const meta = [r.year, node.type === 'label' ? r.artist : r.label].filter(Boolean).map(esc).join(' · ');
        return `<li class="op-release" data-op-release="${esc(r.key)}" tabindex="0" role="button"><span class="op-title">${esc(r.title)}</span><span class="op-meta">${meta}</span>${owned.has(r.key) ? '<span class="op-own" role="img" aria-label="In your library" title="In your library"></span>' : ''}
            ${shortlistButtonHtml(`data-op-shortlist="${esc(r.key)}"`, on)}</li>`;
    };
    const list = releases === null ? '<div class="dp-note">Releases not loaded yet</div>'
        : releases.length ? `<ol class="op-releases">${releases.map(row).join('')}</ol>` : '<div class="dp-note">No releases</div>';
    const chips = relations.length ? `<section class="dp-section"><h4>Relations</h4><div class="dp-chips">${relations.map((c) => (c.local
        ? `<button type="button" class="dp-chip" data-op-local="${esc(c.local)}">${esc(c.name)} <span class="dp-chip-type">· ${esc(c.kind)}</span></button>`
        : `<span class="dp-chip is-static">${esc(c.name)} <span class="dp-chip-type">· ${esc(c.kind)}</span></span>`)).join('')}</div></section>` : '';
    return `<div class="dp-head"><div class="dp-eyebrow">${EYEBROW[node.type] || ''}</div></div>
        <div class="dp-body">
            <h3 class="dp-name">${esc(node.name)}</h3><div class="dp-meta">Not in your library${how ? ` · ${how} <button type="button" class="lnk" data-op-local="${esc(node.link.id)}">${esc(node.link.name)}</button>` : ''}</div>
            ${siteRowHtml(siteLinks({ type: node.type, name: node.name, discogs: node.discogsId ? { type: node.type, id: node.discogsId } : null }))}
            ${reasons}
            <section class="dp-section"><h4>Latest releases</h4>${list}</section>
            ${chips}
        </div>`;
}

registerPanelView('outside', {
    async render(host, { node, context = null }, { panel, app, live, opts: { focus = true, onFocusEntity = null, onRelease = null } = {} }) {
        panel.current = { type: node.type, id: node.id, name: node.name };
        const db = app.integrationManager?.database;
        const ref = node.discogsId ? `discogs:${node.type}:${node.discogsId}` : null;
        // Its profile and releases are asked for wherever it is opened from, and drawn as they arrive.
        const id = /^(artist|label):~/.test(node.id) ? node.id : entityId(node.type, discogsName(node.name)) || node.id, ids = new Set([id, node.id, `${id}@discogs:${node.discogsId}`]);
        if (ref && canEdit()) app.discogsQueue?.focus?.({ outside: [{ id, ref, name: node.name }] });
        let drawn = null;
        const off = ref && app.discogsQueue?.onJobDone?.((job) => { if (live() && (job?.entityIds || []).some((x) => ids.has(x))) paint(false); });
        if (off) panel.unsubscribe = off;
        const paint = async (first) => {
            const [discography, relationsRow, items] = await Promise.all([
                ref ? dbGet('discogs_releases', ref).catch(() => null) : null,
                ref ? dbGet('entity_relations', ref).catch(() => null) : null,
                db?.listShortlist?.().catch(() => []) ?? [],
            ]);
            const held = JSON.stringify([discography, relationsRow]);
            if (!live() || held === drawn) return;
            drawn = held;
            const releases = discography ? outsideReleases(discography, { type: node.type, name: node.name }) : null;
            const isOwned = (id) => Boolean(app._atlasView?.atlas?.byId.has(id));
            const locals = db && relationsRow ? relationLocals(await new EntityRelations({ database: db }).relations().catch(() => [])) : {};
            const states = releases?.length ? await ownershipStates(app, releases) : [];
            if (!live()) return;
            const owned = new Set((releases || []).filter((r, i) => states[i] === 'owned').map((r) => r.key));
            host.innerHTML = outsidePanelHtml({ node, context, releases, relations: outsideRelations(relationsRow, isOwned, locals), owned, isOwned, listed: new Set((items || []).map((i) => String(i.id))) });
            const byKey = new Map((releases || []).map((r) => [r.key, r]));
            const openRelease = (key) => { const r = byKey.get(key); if (!r) return; if (onRelease) onRelease(r); else panel.show('release', { release: r }, { focus: false }); };
            host.querySelectorAll('[data-op-release]').forEach((li) => {
                li.addEventListener('click', (e) => { if (!e.target.closest('[data-op-shortlist]')) openRelease(li.dataset.opRelease); });
                li.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.target.closest('[data-op-shortlist]')) openRelease(li.dataset.opRelease); });
            });
            host.querySelectorAll('[data-op-shortlist]').forEach((btn) => btn.addEventListener('click', async () => {
                const r = byKey.get(btn.dataset.opShortlist);
                if (!r) return;
                btn.disabled = true;
                try { await addShortlistItem(app, shortlistItemFromRelease(r, 'discover-graph')); markShortlisted(btn); window.dispatchEvent(new CustomEvent(RELEASES_CHANGED)); }
                catch (err) { btn.disabled = false; app.showNotification?.(`Shortlist not saved: ${err?.message || err}`, 'error'); }
            }));
            host.querySelectorAll('[data-op-local]').forEach((btn) => btn.addEventListener('click', () => {
                const id = btn.dataset.opLocal, type = id.split(':')[0], name = btn.classList.contains('lnk') ? btn.textContent : id.replace(/^[a-z]+:~?/, '');
                if (onFocusEntity) onFocusEntity({ id }); else panel.push?.({ type, name });
            }));
            if (first && focus && live()) host.querySelector('button')?.focus();
        };
        await paint(true);
    },
});
