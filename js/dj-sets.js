// DJ sets (Settings › Map): set lists you paste or open from a text file (docs/DECISIONS.md, U2). Discover reads which
// artists DJs play together from them; they are no gig playlist, add no track and are never fetched from a site.
import { escapeHtml as esc } from './html.js';
import { ICONS, iconAct } from './symbols.js';
import { undoToast } from './undo-toast.js';

const plural = (n, one) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;
const sitesHtml = (s) => (s.sources || []).map((x) => ` · <a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.site)}</a>`).join('');
/** "Mara Quill · 2026-05-01 · 24 tracks · 3 unnamed · 1 line not read". */
export const setWords = (s, { name = true } = {}) => [name && s.dj && s.dj !== s.name ? s.dj : '', s.date && !String(s.name).includes(s.date) ? s.date : '', plural(s.count, 'track'), s.unknown ? `${s.unknown} unnamed` : '', s.skipped ? `${plural(s.skipped, 'line')} not read` : '', s.ordered === false ? 'order unknown' : '', s.sameAs ? `counted with ${s.sameAs}` : ''].filter(Boolean).join(' · ');
export const setsHtml = (sets) => (sets.length ? `<ul class="djs-list">${sets.map((s) => `<li class="djs-row"><span class="djs-name">${esc(s.name)}</span><span class="djs-meta">${esc(setWords(s))}${sitesHtml(s)}</span>${iconAct('button', `type="button" data-set-off="${esc(s.id)}"`, esc(`Remove ${s.name}`), ICONS.dismiss)}</li>`).join('')}</ul>` : '');

const request = async (path = '', method = 'GET', body = null) => {
    const res = await fetch(`/api/dj-sets${path}`, { method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(out.error || `HTTP ${res.status}`), { said: Boolean(out.error) });
    return out;
};
const reason = (err) => (err.said ? err.message : 'Unified could not be reached');

export function openDjSets() {
    if (document.querySelector('.djs-dialog')) return;
    const previous = document.activeElement, backdrop = document.createElement('div');
    backdrop.className = 'enrich-backdrop';
    backdrop.innerHTML = `<form class="enrich-dialog gig-create-dialog djs-dialog" role="dialog" aria-modal="true" aria-label="DJ sets" novalidate>
        <header class="enrich-head"><h2>DJ sets</h2></header>
        <div class="enrich-body gig-create-fields">
            <label class="gig-create-label" for="djSetText">Set list</label>
            <textarea class="gig-create-input djs-text" id="djSetText" name="text" rows="7" spellcheck="false" placeholder="DJ @ Place, 2026-05-01&#10;Artist - Title&#10;Artist - Title"></textarea>
            <label class="gig-create-label" for="djSetLink">Link to the list, if it has one</label>
            <input class="gig-create-input" id="djSetLink" name="link" type="url" inputmode="url" autocomplete="off" placeholder="MixesDB, 1001Tracklists, NTS…">
            <label class="djs-order"><input type="checkbox" name="ordered" checked> Listed in the order played</label>
            <p class="gig-create-names" aria-live="polite" data-read></p>
            <p class="error" role="alert" data-error hidden></p>
            <div data-sets></div>
        </div>
        <footer class="enrich-foot"><div class="enrich-foot-left"><label class="btn btn-sm btn-secondary djs-file">Open file…<input type="file" accept=".txt,text/plain" data-file></label></div><div class="enrich-foot-right">
            <button type="button" class="btn btn-sm btn-secondary" data-close>Close</button>
            <button type="submit" class="btn btn-sm" data-add disabled>Add set</button>
        </div></footer></form>`;
    const form = backdrop.firstElementChild, at = (sel) => form.querySelector(sel), text = at('#djSetText'), link = at('#djSetLink'), order = at('[name=ordered]'), add = at('[data-add]');
    let timer = 0, turn = 0, busy = false;
    const body = () => ({ text: text.value, link: link.value.trim(), ordered: order.checked });
    const say = (words) => { at('[data-error]').textContent = words; at('[data-error]').hidden = !words; };
    const list = async () => { try { at('[data-sets]').innerHTML = setsHtml((await request()).sets); } catch (err) { say(`Sets not loaded: ${reason(err)}`); } };
    /** What the text reads as, before anything is kept. */
    const read = async () => {
        const mine = ++turn, value = text.value; say('');
        if (!value.trim()) { at('[data-read]').textContent = ''; add.disabled = true; return; }
        try {
            const { set } = await request('', 'POST', { ...body(), dry: true });
            if (mine === turn) { at('[data-read]').textContent = [set.dj, setWords(set, { name: false })].filter(Boolean).join(' · '); add.disabled = false; }
        } catch (err) { if (mine === turn) { at('[data-read]').textContent = reason(err); add.disabled = true; } }
    };
    const close = () => { clearTimeout(timer); backdrop.remove(); document.removeEventListener('keydown', onKey); if (previous?.isConnected) previous.focus?.(); };
    const onKey = (e) => { if (e.key === 'Escape' && [...document.querySelectorAll('.enrich-backdrop')].at(-1) === backdrop) close(); };
    for (const el of [text, link, order]) el.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(read, 250); });
    at('[data-file]').addEventListener('change', async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { text.value = await f.text(); read(); } });
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy || !text.value.trim()) return;
        busy = true; add.disabled = true; say('');
        try {
            const { set, already } = await request('', 'POST', body());
            text.value = ''; link.value = ''; order.checked = true; await read(); await list();
            if (already) at('[data-read]').textContent = `Already here: ${set.name}`;
            else undoToast(`Added ${set.name}`, () => request(`/${encodeURIComponent(set.id)}`, 'DELETE'), { onUndone: list });
        } catch (err) { say(`Not saved: ${reason(err)}`); add.disabled = false; } finally { busy = false; }
    });
    form.addEventListener('click', async (e) => {
        if (e.target.closest('[data-close]')) return close();
        const off = e.target.closest('[data-set-off]')?.dataset.setOff;
        if (!off) return undefined;
        try {
            const { removed } = await request(`/${encodeURIComponent(off)}`, 'DELETE');
            await list();
            if (removed) undoToast(`Removed ${removed.name}`, () => request('', 'PUT', { set: removed }), { onUndone: list });
        } catch (err) { say(`Not removed: ${reason(err)}`); }
        return undefined;
    });
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', onKey);
    document.body.append(backdrop);
    list();
    requestAnimationFrame(() => text.focus());
}
