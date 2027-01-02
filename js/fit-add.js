// Add music that has arrived to the gig playlists its release was marked for (docs/DECISIONS.md, U8). Asked for from
// the inbox's note (arrivals.js) or a potential fit's row (gig-fits.js); nothing is added before Add. The current gig,
// the marks and what plays stay as they are.
import { addToLane } from './unified-playlists.js';
import { undoToast } from './undo-toast.js';
import { escapeHtml as esc } from './html.js';

const place = (o) => `${o.gig} › ${o.playlist}`;
const plural = (n) => `${n} ${n === 1 ? 'track' : 'tracks'}`;
const reason = (err) => { const said = String(err?.message || err).split(' — ').at(-1); return said === 'Playlist not found' ? 'that playlist is gone' : err instanceof TypeError ? 'Unified could not be reached' : said; };

/** The button that opens the dialog: "Add to Wonky…". */
export const offerLabel = (offers) => (offers.length === 1 ? `Add to ${offers[0].playlist}…` : 'Add to playlists…');

function bodyHtml(offers) {
    const one = (o, i) => `<fieldset data-offer="${i}">${offers.length > 1 ? `<legend>${esc(place(o))}</legend>` : ''}<p class="muted">${esc([o.fit.release.title, o.fit.release.artist, o.held ? `${o.held} already there` : ''].filter(Boolean).join(' · '))}</p>${o.tracks.map((t) => `<label><input type="checkbox" value="${esc(t.id)}" checked><span>${esc(t.title || 'Untitled')}</span></label>`).join('')}</fieldset>`;
    return `<form method="dialog"><h2>Add to ${offers.length === 1 ? esc(place(offers[0])) : 'gig playlists'}</h2>${offers.map(one).join('')}<p class="field-error" role="alert" data-error hidden></p><p class="playlist-actions"><button type="button" class="btn btn-secondary" data-cancel>Not now</button><button type="submit" class="btn" data-save>Add</button></p></form>`;
}

/** One step for every playlist written: Undo takes the tracks out of each, Redo puts them back. */
const together = (outs) => ({
    undo: async () => { for (const o of outs) await o.undo(); },
    redo: async () => { const again = []; for (const o of outs) again.push(await o.redo()); return together(again.filter((o) => o.undo)); },
});

/** The dialog, open until the tracks are in or it is put off. Resolves to how many were added. */
export function askFitAdd(app, offers, { doc = globalThis.document, add = addToLane } = {}) {
    offers = offers.filter((o) => o.tracks.length);
    if (!offers.length) return Promise.resolve(0);
    return new Promise((resolve) => {
        const previous = doc.activeElement, dialog = doc.createElement('dialog'), db = app.integrationManager?.database, done = [];
        let busy = false;
        dialog.className = 'playlist-dialog fit-add';
        dialog.setAttribute('aria-label', 'Add to gig playlists');
        dialog.innerHTML = bodyHtml(offers);
        const save = dialog.querySelector('[data-save]'), error = dialog.querySelector('[data-error]');
        const sets = () => [...dialog.querySelectorAll('[data-offer]')];
        const picked = (set) => [...set.querySelectorAll('input')].filter((i) => i.checked).map((i) => i.value);
        const sync = () => { save.disabled = busy || !sets().some((s) => picked(s).length); };
        const close = () => { dialog.close(); };
        dialog.addEventListener('change', sync);
        dialog.querySelector('[data-cancel]').addEventListener('click', () => { if (!busy) close(); });
        dialog.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });
        dialog.addEventListener('close', () => {
            dialog.remove();
            if (previous?.isConnected) previous.focus?.();
            const wrote = done.filter((d) => d.out.undo), n = wrote.reduce((sum, d) => sum + d.out.added.length, 0);
            const refresh = () => (app._route?.view === 'gigs' ? app.loadGigsView?.() : undefined);
            if (wrote.length) {
                const where = wrote.length === 1 ? place(wrote[0].offer) : `${wrote.length} playlists`, step = together(wrote.map((d) => d.out));
                undoToast(`Added ${plural(new Set(wrote.flatMap((d) => d.out.added)).size)} to ${where}`, step.undo, { redo: step.redo, onUndone: refresh });
                refresh();
            } else if (done.length) undoToast(`Already in ${done.length === 1 ? place(done[0].offer) : `${done.length} playlists`}`, null, { type: 'info' });
            resolve(n);
        }, { once: true });
        dialog.querySelector('form').addEventListener('submit', async (e) => {
            e.preventDefault();
            if (busy) return;
            busy = true; sync();
            const failed = [];
            for (const set of sets()) {
                const offer = offers[Number(set.dataset.offer)], ids = picked(set);
                if (!ids.length) continue;
                try { done.push({ offer, out: await add(db, offer.gigId, offer.playlistId, ids) }); set.remove(); }
                catch (err) { failed.push(`${offer.playlist}: ${reason(err)}`); }
            }
            busy = false;
            if (!failed.length) return close();
            error.textContent = `Not added to ${failed.join('; ')}`;
            error.hidden = false;
            save.textContent = 'Retry';
            sync();
        });
        doc.body.append(dialog);
        sync();
        dialog.showModal();
    });
}
