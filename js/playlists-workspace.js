import { publicationPlaylists } from './bpm-playlist.js';
import { keptInXml } from './gig-copy.js';
// Tools › Rekordbox: Pending (the files waiting for Rekordbox to import them), the imported
// tree, importing Rekordbox XML, what was published, and whether umm.xml is up to date. The
// tree's names open each playlist's one page, on Gigs, where it is read-only and can be copied
// to Unified. Playlists are made in Unified (Gigs). Pending is no gig and no playlist: nothing
// here plays, drags or adds to it.
import { dayText, dayTimeText } from './dates.js';
import { escapeHtml as esc } from './html.js';
import { lateLoading } from './page-fade.js';

export async function workspaceApi(path, body) {
    const res = await fetch(`/api/playlists/${path}`, body === undefined ? {} : body instanceof FormData ? { method:'POST',body } : { method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Workspace request failed');
    return data;
}
/** The new playlist dialog: it says where the playlist goes (`gig`: the gig's name, or null on its own). Its name, or null when cancelled. */
export async function askPlaylistName(gig = null, dialog = workspaceDialog) {
    const input = await dialog('New playlist', `<p class="pl-destination">${gig == null ? 'On its own, in no gig' : `In ${esc(gig || 'Untitled')}`}</p><label>Name<input name="name" required autofocus></label>`, 'Create playlist');
    return input ? String(input.get('name')) : null;
}

export function workspaceDialog(title, html, submit = 'Continue') {
    return new Promise(resolve => {
        const previous = document.activeElement;
        const dialog = document.createElement('dialog');
        dialog.className = 'playlist-dialog';
        dialog.setAttribute('aria-label', title);
        dialog.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2>${html}<p class="playlist-actions"><button type="button" value="cancel" class="btn btn-secondary">Cancel</button><button value="confirm" class="btn">${esc(submit)}</button></p></form>`;
        document.body.append(dialog);
        // Not a submit button: Enter in a field takes the form's first one, and must not cancel.
        dialog.querySelector('[value="cancel"]').addEventListener('click', () => dialog.close('cancel'));
        dialog.addEventListener('close',()=>{ const value = dialog.returnValue === 'confirm' ? new FormData(dialog.querySelector('form')) : null; dialog.remove(); previous?.isConnected && previous.focus(); resolve(value); },{once:true});
        dialog.showModal();
    });
}
/** What the one-time move of app-made drafts into Unified did (the playlists migration). Empty when it moved nothing. */
export function migrationLogHtml(log) {
    if (!log || (!log.moved?.length && !log.stayed?.length)) return '';
    const moved = (log.moved || []).map(m => `<li><a href="#/gigs/${encodeURIComponent(m.recordId)}">${esc(m.name)}</a> · ${m.as === 'gig' ? 'now a gig' : 'now a playlist'}</li>`).join('');
    const stayed = (log.stayed || []).map(m => `<li><a href="#/gigs/rb/${encodeURIComponent(m.nodeId)}">${esc(m.name)}</a> · ${esc(m.reason)}</li>`).join('');
    return `<details class="playlist-history"><summary>Moved to Unified (${(log.moved || []).length}) · stayed here (${(log.stayed || []).length})</summary>${moved ? `<h3>Moved</h3><ul>${moved}</ul>` : ''}${stayed ? `<h3>Stayed</h3><ul>${stayed}</ul>` : ''}</details>`;
}
const treeSummary = n => n.children ? `<li>${esc(n.name)}<ul>${n.children.map(treeSummary).join('')}</ul></li>` : `<li>${esc(n.name)} · ${(n.tracks || n.members || []).length} tracks</li>`;
export function publicationOptionsHtml(kind, gig) {
    return `<p>${kind === 'gig' && keptInXml(gig?.id) ? 'This gig is already in umm.xml and follows your changes. Another name, one playlist or fewer playlists make a second copy, which stays as you publish it.' : 'Publish an independent XML copy. Import it inside Rekordbox to accept it.'}</p><label>Copy name<input name="name" required value="${esc((gig?.name || 'Playlist') + ' — Unified')}"></label>${kind === 'gig' ? `<label>Output<select name="format"><option value="folder">Folder of selected playlists</option><option value="single">One playlist, duplicates removed</option></select></label><fieldset><legend>Include playlists</legend>${publicationPlaylists(gig.playlists).map((p,i)=>`<label><input type="checkbox" name="lane" value="${i}" checked>${esc(p.name)}${p.isBpmRoll ? ' · every track, slowest first' : ''}</label>`).join('')}</fieldset>` : ''}`;
}
export async function publishWorkspace(app, kind, id, gig) {
    try {
        const options = await workspaceDialog('Publish to Rekordbox', publicationOptionsHtml(kind, gig), 'Preview');
        if (!options) return;
        const preview = await workspaceApi('publish/preview',{kind,id,name:options.get('name'),...(kind==='gig' ? {flatten:options.get('format')==='single', lanes:options.getAll('lane').map(Number),includeDerived:true} : {})});
        const accept = await workspaceDialog('Review publication', `<ul>${treeSummary(preview.tree)}</ul><p>${preview.count} available tracks. ${esc(preview.message)}</p>${preview.omissions.length ? `<details open><summary>${preview.omissions.length} omissions</summary><ul>${preview.omissions.map(o=>`<li>${esc(o.playlist)} · ${esc(o.name)}: ${esc(o.reason)}</li>`).join('')}</ul></details><label><input type="checkbox" name="partial" required>Publish available tracks only; I reviewed every omission.</label>` : ''}`, 'Publish XML');
        if (!accept) return;
        const result = await workspaceApi('publish/commit',{token:preview.token,allowOmissions:accept.has('partial')});
        await workspaceDialog('Available in XML', `<p>Handoff: <code>${esc(result.path)}</code></p><p>In Rekordbox, refresh its XML source, then import the published copy from the Playlists or Gigs folder. Native playlist replacement remains a separate Rekordbox action.</p><p>This does not confirm native import, cues, grids, or USB export.</p>`, 'Done');
    } catch(e) { app.showNotification(e.message,'error'); }
}
/** The imported tree as rows of the list, each name opening its page on Gigs. */
export function workspaceTreeHtml(nodes) {
    const all = nodes || [];
    const tree = (parent = null, depth = 0) => (depth > 64 ? '' : all.filter((n) => n.parent === parent).sort((a, b) => a.position - b.position)
        .map((n) => {
            const folder = n.kind === 'folder';
            const count = folder ? '' : Number(n.memberCount || 0).toLocaleString();
            const row = `<div class="pl-row" style="--depth:${depth}"><span class="pl-caret-gap${folder ? ' rb-open' : ''}">${folder ? '›' : ''}</span><a class="pl-name" href="#/gigs/rb/${encodeURIComponent(n.id)}">${esc(n.name)}${n.missing ? ' · Missing' : ''}</a><span class="pl-count">${count}</span></div>`;
            const kids = folder ? tree(n.id, depth + 1) : '';
            return `<li>${row}${kids ? `<ul>${kids}</ul>` : ''}</li>`;
        }).join(''));
    const rows = tree();
    return rows ? `<ul class="pl-tree">${rows}</ul>` : '<p class="pl-empty">No imported playlists</p>';
}

/** Pending's count from GET /api/ingest/rekordbox/pending, or null when it is unknown. */
export const pendingCount = (data) => (data && Array.isArray(data.entries) ? data.entries.length : null);

/** The list's first row: Pending, with its count. Tools › Rekordbox's address never names a
 *  playlist (an old `?node=` link opens it on Gigs), so here Pending is always the one selected. */
export function pendingRowHtml(count) {
    return `<ul class="pl-tree"><li><div class="pl-row is-selected"><span class="pl-caret-gap"></span><a class="pl-name" href="#/rekordbox" aria-current="page">Pending</a><span class="pl-count" data-pending-count>${count == null ? '' : count.toLocaleString()}</span></div></li></ul>`;
}

const fileName = (path) => String(path || '').split('/').pop();

/** Pending's rows, newest first: Title · Artist · Album · Added, plain text only. */
export function pendingRowsHtml(entries) {
    return [...(entries || [])]
        .sort((a, b) => (Number(b?.addedAt) || 0) - (Number(a?.addedAt) || 0))
        .map((e) => {
            const tags = e?.tags || {};
            const cells = [tags.title || fileName(e?.mp3), tags.artist, tags.album, dayText(e?.addedAt)];
            return `<tr class="library-table-row">${cells.map((c) => `<td>${esc(c || '')}</td>`).join('')}</tr>`;
        }).join('');
}

/** Pending's pane: "Unavailable" when the request failed (`data` null), "Nothing pending" when empty. */
export function pendingPaneHtml(data) {
    const n = pendingCount(data);
    const header = `<header class="op-header pl-no-art"><div class="op-head-body"><h1 class="op-name">Pending</h1>${n ? `<p class="pl-meta">${n.toLocaleString()} ${n === 1 ? 'track' : 'tracks'}</p><div class="op-actions"><button type="button" class="lp-action" data-mark-imported>Mark imported…</button></div>` : ''}</div></header>`;
    if (n == null) return `${header}<div class="empty-state"><p>Unavailable</p></div>`;
    if (!n) return `${header}<div class="empty-state"><p>Nothing pending</p></div>`;
    return `${header}<section class="lp-section"><table class="library-table rb-pending-table"><thead><tr><th>Title</th><th>Artist</th><th>Album</th><th class="rb-pending-added">Added</th></tr></thead><tbody>${pendingRowsHtml(data.entries)}</tbody></table></section>`;
}

/** The footer's umm.xml line from GET /api/rekordbox/handoff (null when the request failed). */
export function handoffLineHtml(handoff) {
    const rebuild = '<button type="button" class="link-chip chip-sm" data-rebuild>Rebuild</button>';
    if (handoff?.state === 'current') return `umm.xml updated ${esc(dayTimeText(handoff.updatedAt))}`;
    if (handoff?.state === 'behind') return `umm.xml is behind Pending · ${rebuild}`;
    if (handoff?.state === 'missing') return `umm.xml missing · ${rebuild}`;
    return 'umm.xml status unavailable';
}

const getJson = async (url) => { const res = await fetch(url); if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); };

function publicationsHtml(publications) {
    return `<details class="playlist-history"><summary>Publication history (${publications.length})</summary>${publications.slice().reverse().map(p=>`<article><strong>${esc(p.tree.name)}</strong> · ${p.active?(p.auto?'Kept up to date in XML':'Current XML copy'):'Historical copy'} · ${esc(p.delivery)} · ${esc(dayTimeText(p.createdAt))}<p>${esc(p.hash.slice(0,12))} · ${esc(p.path || '')}</p>${p.state==='committed' ? `<button class="btn btn-sm btn-secondary" data-ack="${esc(p.id)}">I imported this in Rekordbox</button><button class="btn btn-sm btn-secondary" data-verify="${esc(p.id)}">Verify against later XML…</button><button class="btn btn-sm btn-secondary" data-withdraw="${esc(p.id)}">Withdraw from XML…</button>` : ''}<button class="btn btn-sm btn-secondary" data-republish="${esc(p.id)}">Restore this publication…</button></article>`).join('') || '<p>Nothing published yet.</p>'}</details>`;
}

function backupLineHtml(backup) {
    const when = backup?.createdAt ? dayTimeText(backup.createdAt) : '';
    return `<p>Verified recovery checkpoint: ${esc([when, backup?.integrity].filter(Boolean).join(' · ') || 'none yet')}</p><button class="btn btn-secondary" data-backup>Back up now</button>`;
}

export async function renderPlaylistsWorkspace(host, app) {
    document.getElementById('viewTitle').textContent = 'Tools';
    document.getElementById('viewSubtitle').textContent = '';
    let generation = 0;
    host.innerHTML = `<section class="playlist-workspace"><header><div class="playlist-actions"><button class="btn btn-secondary" data-import>Import Rekordbox XML…</button><button class="btn btn-secondary" data-import-gig>Import XML into a gig…</button></div></header><div class="pl-view rb-tools" data-scope="rekordbox"><nav class="pl-list" aria-label="Rekordbox"><div data-pending-row>${pendingRowHtml(null)}</div><details class="pl-group" data-group="rekordbox" open><summary class="pl-group-name">Rekordbox</summary><div data-rb-tree></div></details></nav><section class="pl-detail"><div class="label-page object-page pl-page" data-pending-pane></div><div data-workspace-extra></div><footer class="rb-footer"><p class="rb-handoff" data-handoff></p><div class="rb-backup" data-backup-line></div></footer></section></div></section>`;
    const here = (request) => request === generation && host.isConnected && app.currentView === 'rekordbox';
    const part = (name) => host.querySelector(`[data-${name}]`);
    function on(root, selector, fn) { root.querySelectorAll(selector).forEach(el=>el.addEventListener('click',async()=>{ el.disabled=true; try { await fn(el); } catch(e) { app.showNotification(e.message,'error'); } finally { if(el.isConnected) el.disabled=false; } })); }

    let state = { nodes: [], sources: [], publications: [] };
    async function drawPending() {
        const data = await getJson('/api/ingest/rekordbox/pending').catch(() => null);
        if (!host.isConnected) return;
        const n = pendingCount(data);
        part('pending-row').innerHTML = pendingRowHtml(n);
        const pane = part('pending-pane');
        pane.innerHTML = pendingPaneHtml(data);
        on(pane, '[data-mark-imported]', async () => {
            const ok = await workspaceDialog(`Mark ${n.toLocaleString()} ${n === 1 ? 'track' : 'tracks'} imported?`, '', 'Mark imported');
            if (!ok) return;
            const res = await fetch('/api/ingest/rekordbox/clear', { method: 'POST' });
            if (!res.ok) throw new Error(`Mark imported failed: HTTP ${res.status}`);
            await Promise.all([drawPending(), drawHandoff()]);
        });
    }
    async function drawHandoff() {
        const handoff = await getJson('/api/rekordbox/handoff').catch(() => null);
        const line = host.isConnected && part('handoff');
        if (!line) return;
        line.innerHTML = handoffLineHtml(handoff);
        // A failed rebuild keeps the line as it was, with the error in a toast.
        on(line, '[data-rebuild]', async () => {
            const res = await fetch('/api/rekordbox/umm-xml/regen', { method: 'POST' });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(body.error || `Rebuild failed: HTTP ${res.status}`);
            await drawHandoff();
        });
    }
    async function drawWorkspace() {
        const request = ++generation;
        const tree = part('rb-tree');
        const loaded = lateLoading(tree, 'Loading…');
        let read;
        try { read = await workspaceApi('workspace'); } catch (error) { read = { error: error.message }; } finally { loaded(); }
        if (!here(request)) return;
        if (read.error) { tree.innerHTML = '<p class="pl-empty">Rekordbox playlists unavailable</p>'; return; }
        state = read;
        tree.innerHTML = workspaceTreeHtml(state.nodes);
        const extra = part('workspace-extra');
        extra.innerHTML = `${migrationLogHtml(state.migrationLog)}${publicationsHtml(state.publications || [])}`;
        part('backup-line').innerHTML = backupLineHtml(state.backup);
        wireWorkspace(extra);
        on(part('backup-line'), '[data-backup]', async () => { await workspaceApi('backup',{}); await drawWorkspace(); });
    }
    function wireWorkspace(root) {
        const nodes = state.nodes;
        on(root, '[data-verify]',async el=>{
            const imported=nodes.filter(n=>n.baseline && !n.missing);
            const input=await workspaceDialog('Verify against a later XML',`<label>Imported node representing this publication<select name="id">${imported.map(n=>`<option value="${esc(n.id)}">${esc(n.name)}</option>`).join('')}</select></label><p>This compares imported names and ordered file paths. It does not verify cues, grids or USBs.</p>`,'Compare');
            if(input){await workspaceApi('publication/verify',{publicationId:el.dataset.verify,nodeId:input.get('id')});await drawWorkspace();}
        });
        on(root, '[data-republish],[data-withdraw]',async el=>{
            const withdraw=!!el.dataset.withdraw;
            const preview=await workspaceApi('publish/preview',{historyId:el.dataset.withdraw || el.dataset.republish,withdraw});
            const input=await workspaceDialog(withdraw?'Withdraw from handoff':'Restore previous publication',`<ul>${treeSummary(preview.tree)}</ul><p>${withdraw?'Removes this copy from generated XML only. Native Rekordbox playlists stay unchanged.':'Publishes this historical revision. Working drafts stay unchanged.'}</p>${preview.omissions.length ? `<ul>${preview.omissions.map(o=>`<li>${esc(o.name)}: ${esc(o.reason)}</li>`).join('')}</ul><label><input type="checkbox" name="partial" required>Accept all listed omissions</label>`:''}`,'Update XML');
            if(input){await workspaceApi('publish/commit',{token:preview.token,allowOmissions:input.has('partial')});await Promise.all([drawWorkspace(), drawHandoff()]);}
        });
        on(root, '[data-ack]',async el=>{await workspaceApi(`publication/${el.dataset.ack}/acknowledge`,{});await drawWorkspace();});
    }
    const top = host.querySelector('.playlist-workspace > header');
    on(top, '[data-import-gig]', () => app._onImportRekordboxXml?.());
    on(top, '[data-import]',async()=>{
        const input = await workspaceDialog('Import Rekordbox snapshot', `<label>XML export<input type="file" name="file" accept=".xml" required></label><label>Source library<select name="sourceId"><option value="">New source library</option>${(state.sources || []).map(s=>`<option value="${esc(s.id)}" ${state.sources.length===1?'selected':''}>${esc(s.label)}</option>`).join('')}</select></label><label>New source label<input name="label" value="My Rekordbox library"></label><p>Importing will not change gigs, audio files, or the handoff XML.</p>`,'Preview import');
        if(!input) return;
        const preview=await workspaceApi('import/preview',input);
        if(preview.duplicate) { app.showNotification('This exact snapshot was already imported.','info');return; }
        const confirm=await workspaceDialog('Review source snapshot',`<p>${preview.tracks} tracks · ${esc(preview.source)}</p><p>${esc(preview.notice)}</p><details open><summary>Source changes (${preview.changes.length})</summary><ul>${preview.changes.map(c=>`<li>${esc(c.name)}: ${esc(c.change)}${c.localDraft?' · local draft retained':''}</li>`).join('')}</ul></details><ul>${preview.tree.map(treeSummary).join('')}</ul>${preview.unsupported.length ? `<p>Preserved in source XML, not editable here: ${esc(preview.unsupported.join(', '))}.</p>`:''}<label><input type="checkbox" required>I reviewed this snapshot and want to accept it as the observed Rekordbox baseline.</label>`,'Accept snapshot');
        if(confirm) {
            const committed=await workspaceApi('import/commit',{token:preview.token});
            const reconciled=committed.pendingReconciliation;
            if(reconciled?.confirmed) app.showNotification(`${reconciled.confirmed} pending ${reconciled.confirmed===1?'track':'tracks'} confirmed in Rekordbox.`,'success');
            app._invalidateTracks?.();
            await Promise.all([drawWorkspace(), drawPending(), drawHandoff()]);
        }
    });
    await Promise.all([drawPending(), drawHandoff(), drawWorkspace()]);
}
