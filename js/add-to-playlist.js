// Add to playlist…: one picker for every Unified playlist (the current gig's first, then
// playlists without a gig, then the other gigs'), with New playlist… at the top and one in each
// gig. It shares the remembered target with `⇧G` (`umm.lastGigTarget`). Copy to… and Copy filter
// results use it too. A failed save keeps the dialog, its choice and its name, for a retry.
import { listGigs } from './gigs.js';
import { readGigTarget, writeGigTarget } from './track-actions.js';
import { undoToast } from './undo-toast.js';
import { playlistTargets, currentGigFirst, orderGigs, firstTargetLane, createStandalone, createLaneWith, addToLane, findLane, gigMarks, markedName } from './unified-playlists.js';
import { escapeHtml as esc } from './html.js';
import { validateWorkingGig } from './current-gig.js';

const value = (t) => `${t.gigId}|${t.laneId}`;
const NEW = 'new';
const plural = (n) => `${n} track${n === 1 ? '' : 's'}`;

/**
 * The picker's options: New playlist… first, then one group per gig, each gig's ending in a new
 * playlist of its own (`new|<gig>`). The remembered target is selected.
 */
export function playlistPickerHtml(targets, stored = null, working = null) {
    const wanted = stored ? new Set((stored.laneIds || []).map((id) => `${stored.gigId}|${id}`)) : new Set();
    const chosen = targets.find((t) => wanted.has(value(t))) || targets.find(t => String(t.gigId) === working);
    const groups = [];
    for (const t of targets) {
        const last = groups.at(-1);
        if (last?.label === t.group) last.items.push(t); else groups.push({ label: t.group, gigId: t.inGig ? t.gigId : null, items: [t] });
    }
    // A gig with no playlist of its own yet (`laneId` null) offers only a new one.
    const option = (t) => (t.laneId == null ? '' : `<option value="${esc(value(t))}"${chosen === t ? ' selected' : ''}>${esc(t.label)}</option>`);
    const fresh = (g) => (g.gigId == null ? '' : `<option value="${NEW}|${esc(g.gigId)}"${chosen && chosen.laneId == null && chosen.gigId === g.gigId ? ' selected' : ''}>New playlist in ${esc(g.label)}…</option>`);
    return `<option value="${NEW}"${chosen ? '' : ' selected'}>New playlist…</option>${groups.map((g) => `<optgroup label="${esc(g.label)}">${g.items.map(option).join('')}${fresh(g)}</optgroup>`).join('')}`;
}

/** Every place to add to, the current gig's first; a gig with only its BPM playlist still takes a new one. */
export function pickerTargets(gigs, working = null, from = null) {
    const inGig = new Set(gigs.filter((g) => !g.standalone).map((g) => String(g.id)));
    const marks = gigMarks(gigs);
    const bare = orderGigs(gigs).all.filter((g) => !firstTargetLane(g)).map((g) => ({ gigId: g.id, laneId: null, label: '', group: markedName(g, marks) }));
    return currentGigFirst([...playlistTargets(gigs), ...bare].map((t) => ({ ...t, inGig: inGig.has(String(t.gigId)) })), working)
        .filter((t) => !from || value(t) !== value(from));
}

/** Under the closed picker: the whole destination, and how many of the tracks it holds already. */
export function destinationLine(gigs, target, ids) {
    const [first, second] = String(target).split('|');
    if (first === NEW) { const gig = gigs.find((g) => String(g.id) === second); return gig ? `In ${gig.name}` : 'Without a gig'; }
    const gig = gigs.find((g) => String(g.id) === first);
    const lane = findLane(gig, second);
    if (!lane) return '';
    const held = new Set((lane.trackIds || []).map(String));
    const n = ids.filter((id) => held.has(id)).length;
    return `${gig.standalone ? lane.name : `${gig.name} › ${lane.name}`}${n ? ` · ${n === ids.length ? 'already there' : `${n} of ${ids.length} already there`}` : ''}`;
}

/** Do the add. `keep` holds the new playlist's id through retries, so none makes a second one. */
export async function addTo(db, { target, name = '', ids, keep = { id: crypto.randomUUID() } }) {
    const [first, second] = String(target).split('|');
    if (first === NEW) {
        if (!String(name).trim()) throw new Error('Name the playlist');
        const made = second ? await createLaneWith(db, second, { name, trackIds: ids, laneId: keep.id }) : await createStandalone(db, { name, trackIds: ids, id: keep.id });
        const lane = made.lane || made.record.playlists[0];
        return { ...made, target: { gigId: made.record.id, laneIds: [String(lane.id)] }, message: `Made ${second ? `${made.record.name} › ${lane.name}` : lane.name} with ${plural(ids.length)}` };
    }
    const out = await addToLane(db, first, second, ids);
    const where = out.record.standalone ? out.record.name : `${out.record.name} › ${out.lane?.name || 'playlist'}`;
    const head = out.added.length ? `Added ${out.added.length} to ${where}` : `Already in ${where}`;
    return { ...out, target: { gigId: first, laneIds: [second] }, message: out.skipped && out.added.length ? `${head} · ${out.skipped} already there` : head };
}

/** The server's own words from a failed write, without the request it was. */
const reason = (error) => String(error?.message || error).split(' — ').at(-1);

/** `from`: the playlist a copy leaves from, which is not offered. */
export async function addToPlaylist(app, trackIds, { title = 'Add to playlist', note = '', name = '', from = null } = {}) {
    const ids = [...new Set((trackIds || []).filter((id) => id != null && id !== '').map(String))];
    if (!ids.length) { app.showNotification?.('No tracks selected.', 'info'); return null; }
    const db = app.integrationManager?.database;
    let gigs;
    try { gigs = await listGigs(db); } catch (error) { app.showNotification?.(`Playlists unavailable: ${reason(error)}`, 'error'); return null; }
    const working = validateWorkingGig(gigs);
    const stored = readGigTarget(globalThis.localStorage);
    const preferred = working && working !== String(stored?.gigId) ? null : stored;
    const out = await askAndAdd({ db, gigs, ids, title, note, name, working, preferred, from: from && { gigId: String(from.gigId), laneId: String(from.laneId) } });
    if (!out) return null;
    writeGigTarget(globalThis.localStorage, out.target);
    const refresh = () => { if (app._route?.view === 'gigs') return app.loadGigsView?.(); return undefined; };
    undoToast(out.message, out.undo, { redo: out.redo, onUndone: refresh });
    await refresh();
    return out;
}

/** The dialog, open until the add is saved or cancelled. Resolves to the result, or null. */
function askAndAdd({ db, gigs, ids, title, note, name, working, preferred, from }) {
    return new Promise((resolve) => {
        const previous = document.activeElement;
        const dialog = document.createElement('dialog');
        const keep = { id: crypto.randomUUID() };
        let busy = false, result = null;
        dialog.className = 'playlist-dialog add-dialog';
        dialog.setAttribute('aria-label', title);
        dialog.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2>${note ? `<p>${esc(note)}</p>` : ''}<label>Playlist<select name="target" aria-describedby="addDest">${playlistPickerHtml(pickerTargets(gigs, working, from), preferred, working)}</select></label><p class="muted" id="addDest" data-dest></p><label data-name>Name<input name="name" required autocomplete="off" value="${esc(name)}"></label><p class="field-error" role="alert" data-error hidden></p><p class="playlist-actions"><button type="button" class="btn btn-secondary" data-cancel>Cancel</button><button type="submit" class="btn" data-save>Add</button></p></form>`;
        const at = (sel) => dialog.querySelector(sel);
        const select = at('select'), input = at('input'), save = at('[data-save]'), error = at('[data-error]');
        const naming = at('[data-name]');
        const sync = () => {
            const fresh = select.value.startsWith(NEW);
            // The name is asked for only while a new playlist is the choice; what was typed is kept meanwhile.
            if (!fresh) naming.remove(); else if (!naming.isConnected) at('[data-dest]').after(naming);
            at('[data-dest]').textContent = destinationLine(gigs, select.value, ids);
        };
        select.addEventListener('change', () => { sync(); if (naming.isConnected) input.focus(); });
        at('[data-cancel]').addEventListener('click', () => { if (!busy) dialog.close(); });
        dialog.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });
        dialog.addEventListener('close', () => { dialog.remove(); if (previous?.isConnected) previous.focus(); resolve(result); }, { once: true });
        at('form').addEventListener('submit', async (e) => {
            e.preventDefault();
            if (busy) return;
            if (naming.isConnected && !input.value.trim()) { input.value = ''; input.reportValidity?.(); return; }
            busy = true; save.disabled = true;
            try {
                result = await addTo(db, { target: select.value, name: input.value, ids, keep });
                dialog.close();
            } catch (err) {
                error.textContent = `Not saved: ${reason(err)}`;
                error.hidden = false;
                save.textContent = 'Retry';
                await reread();
            } finally { busy = false; save.disabled = false; }
        });
        // After a failure the choice is read again from the playlists as they stand now.
        const reread = async () => {
            try { gigs = await listGigs(db); } catch { return; }
            const was = select.value;
            select.innerHTML = playlistPickerHtml(pickerTargets(gigs, working, from), preferred, working);
            if ([...select.options].some((o) => o.value === was)) select.value = was;
            else error.textContent = 'Not saved: that playlist is gone. Choose another.';
            sync();
        };
        document.body.append(dialog);
        sync();
        dialog.showModal();
        if (naming.isConnected) input.focus();
    });
}
