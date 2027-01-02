// New gig: a name, a date and what it starts with (docs/DECISIONS.md, U7): the usual playlists
// (setting `gig_first_playlists`), none, or another gig's, empty or with their tracks. Its BPM playlist is automatic in
// every case. Nothing is written until Create gig, and then the gig and its playlists are one
// write under one id, so a failure leaves nothing behind and a retry never makes a second gig.
import { createGig, getGig, listGigs, saveGig, gigsChanged, newGigPlaylists, copiedGigPlaylists, structureNames } from './gigs.js';
import { orderGigs } from './unified-playlists.js';
import { escapeHtml as esc } from './html.js';
import { dayText } from './dates.js';

const isTopmost = (backdrop) => [...document.querySelectorAll('.enrich-backdrop')].at(-1) === backdrop;
/** The server's own words from a failed request, without the request it was; a browser's for no answer say nothing. */
const reason = (error) => (error instanceof TypeError ? 'Unified could not be reached' : String(error?.message || error).split(' — ').at(-1));
/** What a copy with its tracks will hold: "12 playlists · 162 tracks + automatic BPM", a track in two playlists counted once. */
const copyWords = (playlists) => {
    const kept = copiedGigPlaylists(playlists).filter((p) => !p.isBpmRoll), tracks = new Set(kept.flatMap((p) => p.trackIds.map(String))).size;
    return `${kept.length} ${kept.length === 1 ? 'playlist' : 'playlists'} · ${tracks.toLocaleString()} ${tracks === 1 ? 'track' : 'tracks'} + automatic BPM`;
};
const listWords = (names) => (names.length ? `${names.join(' · ')} + automatic BPM` : 'Automatic BPM only');

const shape = (gig) => (gig.playlists || []).map((p) => [p.name, Boolean(p.isBpmRoll), p.isBpmRoll ? [] : (p.trackIds || []).map(String)]);
const same = (held, wanted) => held.name === wanted.name && (held.gigDate || null) === (wanted.gigDate || null)
    && JSON.stringify(shape(held)) === JSON.stringify(shape(wanted));

/** Save `wanted` ({ id, name, gigDate, playlists }) once. `retry`: an earlier try may have reached the server. */
export async function saveNewGig(db, wanted, { retry = false } = {}) {
    const landed = (gig) => { gigsChanged(); return gig; };
    const held = retry ? await getGig(db, wanted.id) : null;
    if (held && same(held, wanted)) return landed(held);
    try {
        return held ? await saveGig(db, { ...held, ...wanted }) : await createGig(db, wanted);
    } catch (error) {
        // The answer can be lost after the write: what is stored says whether it was saved.
        const now = await getGig(db, wanted.id).catch(() => null);
        if (now && same(now, wanted)) return landed(now);
        throw error;
    }
}

const COPIES = [['names', 'Names only'], ['tracks', 'With tracks']];
const STARTS = [['usual', 'Usual'], ['blank', 'Blank'], ['gig', 'Another gig']];

/** The dialog, open until the gig is saved or cancelled. Resolves to the saved gig, or null. */
export async function newGig(db) {
    if (document.querySelector('.gig-create-dialog')) return null;
    let usual = null, gigs = null; // null: not read
    const read = async () => {
        await Promise.all([
            usual ?? Promise.resolve(db.getSetting?.('gig_first_playlists')).then((names) => { usual = structureNames(names); }, () => {}),
            gigs ?? listGigs(db).then((rows) => { gigs = orderGigs(rows).all.filter((g) => structureNames(g.playlists).length); }, () => {}),
        ]);
    };
    await read();
    if (document.querySelector('.gig-create-dialog')) return null; // pressed twice

    return new Promise((resolve) => {
        const previous = document.activeElement;
        const id = crypto.randomUUID();
        const backdrop = document.createElement('div');
        backdrop.className = 'enrich-backdrop';
        // An install with no usual playlists, or no other gig, isn't offered them; an unread one is.
        const starts = STARTS.filter(([key]) => key === 'blank' || (key === 'usual' ? usual?.length !== 0 : gigs?.length !== 0));
        let start = starts[0][0], copy = 'names', source = null, busy = false, tried = false;
        backdrop.innerHTML = `<form class="enrich-dialog gig-create-dialog" role="dialog" aria-modal="true" aria-label="New gig" novalidate>
            <header class="enrich-head"><h2>New gig</h2></header>
            <div class="enrich-body gig-create-fields">
                <label class="gig-create-label" for="newGigName">Gig name</label>
                <input class="gig-create-input" id="newGigName" name="name" type="text" autocomplete="off" placeholder="e.g. Friday at Elsewhere">
                <label class="gig-create-label" for="newGigDate">Gig date <span class="muted">(optional)</span></label>
                <input class="gig-create-input" id="newGigDate" name="gigDate" type="date">
                ${starts.length > 1 ? `<span class="gig-create-label" id="newGigStart">Start with</span>
                <span class="settings-switch gig-create-start" role="radiogroup" aria-labelledby="newGigStart">${starts.map(([key, word]) => `<label class="settings-switch-word"><input type="radio" name="start" value="${key}"${key === start ? ' checked' : ''}><span>${word}</span></label>`).join('')}</span>` : ''}
                <div class="gig-create-gigs" role="radiogroup" aria-label="Gig to start from" data-gigs hidden></div>
                <span class="settings-switch gig-create-start" role="radiogroup" aria-label="What to copy" data-copy hidden>${COPIES.map(([key, word]) => `<label class="settings-switch-word"><input type="radio" name="copy" value="${key}"${key === copy ? ' checked' : ''}><span>${word}</span></label>`).join('')}</span>
                <p class="gig-create-names" aria-live="polite" data-names></p>
                <p class="error" role="alert" data-create-gig-error hidden></p>
            </div>
            <footer class="enrich-foot"><div class="enrich-foot-left"></div><div class="enrich-foot-right">
                <button type="button" class="btn btn-sm btn-secondary" data-cancel>Cancel</button>
                <button type="submit" class="btn btn-sm" data-save>Create gig</button>
            </div></footer></form>`;
        const form = backdrop.firstElementChild;
        const at = (sel) => form.querySelector(sel);
        const name = at('#newGigName'), date = at('#newGigDate'), save = at('[data-save]');

        const say = (text) => { const el = at('[data-create-gig-error]'); el.textContent = text; el.hidden = !text; };
        const words = () => {
            if (start === 'blank') return listWords([]);
            if (start === 'usual') return usual ? listWords(usual) : 'Usual playlists unavailable';
            const gig = gigs?.find((g) => String(g.id) === source);
            return gig ? (copy === 'tracks' ? copyWords(gig.playlists) : listWords(structureNames(gig.playlists))) : gigs ? 'Choose a gig' : 'Gigs unavailable';
        };
        const paint = () => { at('[data-names]').textContent = words(); at('[data-gigs]').hidden = at('[data-copy]').hidden = start !== 'gig' || !gigs?.length; };
        const paintGigs = () => {
            at('[data-gigs]').innerHTML = (gigs || []).map((g) => `<label class="gig-create-gig"><input type="radio" name="source" value="${esc(g.id)}"${String(g.id) === source ? ' checked' : ''}><span>${esc(g.name || 'Untitled')}</span><span class="muted">${esc(dayText(g.gigDate) || '')}</span></label>`).join('');
        };
        const finish = (gig) => {
            backdrop.remove();
            document.removeEventListener('keydown', onKey);
            if (previous?.isConnected) previous.focus?.();
            resolve(gig);
        };
        const cancel = () => { if (!busy) finish(null); };
        const onKey = (e) => { if (e.key === 'Escape' && isTopmost(backdrop)) cancel(); };

        /** The playlists the gig starts with, read again at the moment of saving. */
        const playlists = async () => {
            if (start === 'blank') return newGigPlaylists([]);
            if (start === 'usual') {
                if (!usual) await read();
                if (!usual) throw new Error('your usual playlists could not be read');
                return newGigPlaylists(usual);
            }
            const gig = await getGig(db, source);
            if (gig) return copy === 'tracks' ? copiedGigPlaylists(gig.playlists) : newGigPlaylists(gig.playlists);
            source = null; gigs = null;
            await read(); paintGigs();
            throw new Error('that gig is gone. Choose another.');
        };

        form.addEventListener('change', async (e) => {
            if (e.target.name === 'start') {
                start = e.target.value;
                if (!usual || !gigs) { await read(); paintGigs(); }
            } else if (e.target.name === 'source') source = e.target.value;
            else if (e.target.name === 'copy') copy = e.target.value;
            else return;
            say('');
            paint();
        });
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (busy) return;
            const wanted = { id, name: String(name.value || '').trim(), gigDate: String(date.value || '').trim() || null };
            if (!wanted.name) { say('Give this gig a name.'); name.focus(); return; }
            if (start === 'gig' && !source) { say('Choose a gig to start from.'); return; }
            busy = true; save.disabled = true; at('[data-cancel]').disabled = true;
            say('');
            let made = null;
            try {
                wanted.playlists = await playlists();
                const retry = tried;
                tried = true;
                made = await saveNewGig(db, wanted, { retry });
            } catch (error) {
                say(`Not saved: ${reason(error)}`);
                save.textContent = 'Retry';
            } finally { busy = false; save.disabled = false; at('[data-cancel]').disabled = false; }
            if (made) finish(made); else paint();
        });
        at('[data-cancel]').addEventListener('click', cancel);
        backdrop.addEventListener('click', (e) => { if (e.target === backdrop) cancel(); });
        document.addEventListener('keydown', onKey);
        document.body.append(backdrop);
        paintGigs();
        paint();
        requestAnimationFrame(() => name.focus());
    });
}
