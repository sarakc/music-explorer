// Settings › Appearance: whether this device keeps a copy to open without the server, what it holds
// and when it was last brought up to date (offline.js).
import { changes, offline, offlineOn, offlinePossible } from './offline.js';
import { changeName, toReview } from './changes-review.js';
import { music } from './music.js';
import { workspaceDialog } from '../playlists-workspace.js';
import { canEdit } from '../capabilities.js';
import { dayTimeText } from '../dates.js';
import { escapeHtml } from '../html.js';

export function offlineCardHtml() {
    if (!offlinePossible()) return '';
    const on = offlineOn();
    const word = (value, label, checked) => `<label class="settings-switch-word"><input type="radio" name="offlineCopy" value="${value}"${checked ? ' checked' : ''}><span>${label}</span></label>`;
    return `
            <section class="settings-card" aria-labelledby="settingsOfflineTitle" data-offline-card>
                <div class="settings-section-head"><h2 id="settingsOfflineTitle">Offline</h2></div>
                <div class="settings-row"><span class="settings-name" id="settingsOfflineName" title="The collection, map and playlists open without a connection. Changes to favorites, gigs and playlists are sent when it is back. Music only as you pick it: Download, in a track's or playlist's menu.">Keep a copy on this device</span>
                    <span class="settings-switch" role="radiogroup" aria-labelledby="settingsOfflineName">${word('on', 'On', on)}${word('off', 'Off', !on)}</span>
                </div>
                <p class="muted settings-status" data-offline-status role="status"></p>
                <div data-offline-changes></div>
                <div data-offline-music></div>
            </section>`;
}

/** One line: what is kept and since when, or what went wrong. */
export function offlineLine(on, status) {
    if (!on) return 'Nothing is kept here.';
    if (!status) return 'Not kept yet.';
    if (status.full) return 'This device is full: the copy was not updated.';
    if (!status.ready) return status.checkedAt ? 'Not all kept yet: open Unified again while it is connected.' : 'Not kept yet.';
    const at = status.checkedAt ? ` · updated ${dayTimeText(status.checkedAt)}` : '';
    return `Collection, map and playlists${at}${status.failed?.length ? ' · some parts are older' : ''}`;
}

const mb = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${n ? Math.max(1, Math.round(n / 1e6)) : 0} MB`);
const many = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'track' : 'tracks'}`;

/** The music's one line. `free`: bytes the browser still allows here, or null. */
export function musicLine({ count, done, waiting, failed, bytes, stopped }, free = null) {
    if (!count) return '';
    const room = free == null ? '' : ` · ${mb(free)} free`;
    const parts = [`${many(done)} on this device · ${mb(bytes)}${room}`];
    if (waiting) parts.push(stopped === 'full' ? `${waiting.toLocaleString('en-US')} waiting: this device is full` : stopped ? `${waiting.toLocaleString('en-US')} waiting for the connection` : `${waiting.toLocaleString('en-US')} to come`);
    if (failed) parts.push(`${failed.toLocaleString('en-US')} could not be downloaded`);
    return parts.join(' · ');
}

const SHOWN = 200; // rows in the list; the rest go with Remove all, or from their own menus
function musicHtml(m, free, open) {
    const s = m.summary();
    if (!s.count) return '';
    const rows = [...m.rows.values()].sort((a, b) => (a.state === 'done') - (b.state === 'done') || a.at - b.at);
    const state = (r) => (r.state === 'failed' ? r.why : r.state === 'done' ? mb(r.size) : r.size ? `${Math.floor((r.got / r.size) * 100)}%` : 'Waiting');
    return `<p class="muted settings-status offline-music-line">${escapeHtml(musicLine(s, free))}</p>
        ${s.active?.size ? `<progress class="offline-progress" max="${s.active.size}" value="${s.active.got}" aria-label="${escapeHtml(`Downloading ${s.active.title}`)}"></progress>` : ''}
        <details class="offline-music"${open ? ' open' : ''}><summary>Music on this device</summary><ul>${rows.slice(0, SHOWN).map((r) => `
            <li><span class="offline-music-name" title="${escapeHtml(`${r.title} · ${r.artist}`)}">${escapeHtml(r.title || r.path.split('/').pop())} <span class="muted">${escapeHtml(r.artist)}</span></span><span class="muted">${escapeHtml(state(r))}</span><button type="button" class="settings-folder-x" data-offline-remove="${escapeHtml(r.path)}" aria-label="${escapeHtml(`Remove ${r.title}`)}" title="Remove">✕</button></li>`).join('')}</ul>${rows.length > SHOWN ? `<p class="muted settings-status">and ${(rows.length - SHOWN).toLocaleString('en-US')} more</p>` : ''}</details>
        <div class="settings-actions">${s.failed || (s.waiting && s.stopped) ? '<button type="button" class="btn btn-sm btn-secondary" data-offline-retry>Retry</button>' : ''}<button type="button" class="btn btn-sm btn-secondary" data-offline-clear>Remove all music</button></div>`;
}

const sure = (n) => workspaceDialog('Remove music from this device?', `<p>${many(n)} picked for this device ${n === 1 ? 'goes' : 'go'} from it. The library keeps them.</p>`, 'Remove').then(Boolean);

function wireMusic(card, { confirm }) {
    const host = card.querySelector('[data-offline-music]'), m = music();
    if (!host) return;
    let free = null, drawn = '', queued = false;
    const room = async () => { const e = await globalThis.navigator?.storage?.estimate?.().catch(() => null); free = e?.quota ? Math.max(0, e.quota - e.usage) : null; };
    const draw = () => {
        const html = musicHtml(m, free, host.querySelector('details')?.open);
        if (html !== drawn) { host.innerHTML = html; drawn = html; }
    };
    // Each piece that lands changes the numbers: drawn at most twice a second.
    const stop = m.onChange(() => {
        if (!host.isConnected) { stop(); return; }
        if (queued) return;
        queued = true;
        setTimeout(async () => { queued = false; await room(); draw(); }, 500);
    });
    host.addEventListener('click', async (e) => {
        const button = e.target.closest?.('button');
        if (button?.dataset.offlineRemove) await m.remove([button.dataset.offlineRemove]);
        else if (button?.hasAttribute('data-offline-retry')) m.start({ retry: true });
        else if (button?.hasAttribute('data-offline-clear') && await confirm(m.rows.size)) await m.remove([...m.rows.keys()]);
        else return;
        draw();
    });
    m.load().then(room).then(draw);
}

const NAMED = 5;
/** What waits to be sent, why it wasn't, and what is to review. Empty when there is none of it. */
export function changesHtml(rows, { review = 0, title = undefined, away = false } = {}) {
    const n = rows.length, why = rows.find((r) => r.why)?.why, names = rows.slice(0, NAMED).map((r) => changeName(r, (m) => (m?.type === 'track' ? title?.(m.name) : ''))).join(', ');
    const line = n ? `<p class="muted settings-status">${escapeHtml(`${n.toLocaleString('en-US')} ${n === 1 ? 'change' : 'changes'} ${why ? 'not sent' : 'to send'}: ${names}${n > NAMED ? ` and ${n - NAMED} more` : ''}${why ? ` · ${why}` : ''}`)}</p>
        <div class="settings-actions">${away ? '' : '<button type="button" class="btn btn-sm btn-secondary" data-changes-send>Send now</button>'}<button type="button" class="btn btn-sm btn-secondary" data-changes-drop>Discard…</button></div>` : '';
    return `${line}${review ? `<div class="settings-actions"><button type="button" class="btn btn-sm btn-secondary" data-changes-review>Review ${review === 1 ? 'a gig' : `${review} gigs`} changed on both sides</button></div>` : ''}`;
}

const sureDrop = (n) => workspaceDialog('Discard changes not yet sent?', `<p>${n === 1 ? 'One change' : `${n.toLocaleString('en-US')} changes`} made on this device never reached Unified. This can’t be undone.</p>`, 'Discard').then(Boolean);

function wireChanges(card, { o, confirm }) {
    const host = card.querySelector('[data-offline-changes]');
    if (!host) return;
    let review = 0;
    const draw = () => { host.innerHTML = changesHtml([...changes.rows.values()], { review, title: o.title, away: o.away }); };
    const look = async () => { if (!o.away && canEdit()) review = (await toReview().catch(() => [])).length; draw(); };
    const stop = changes.onChange(() => { if (!host.isConnected) stop(); else look(); });
    host.addEventListener('click', async (e) => {
        const has = (name) => e.target.closest?.('button')?.hasAttribute(name);
        if (has('data-changes-send')) await changes.send();
        else if (has('data-changes-drop')) { if (await confirm(changes.size)) await changes.drop(); }
        else if (has('data-changes-review')) await o.review();
        else return;
        look();
    });
    changes.load().then(look);
}

export async function wireOfflineCard(container, { notify, offline: o = offline, confirm = sure, confirmDrop = sureDrop } = {}) {
    const card = container.querySelector('[data-offline-card]');
    if (!card) return;
    const line = card.querySelector('[data-offline-status]'), group = card.querySelector('.settings-switch');
    const paint = (text) => { line.innerHTML = escapeHtml(text); };
    paint(offlineLine(offlineOn(), o.status));
    // Drawn while the copy is still being made: the line follows it, until the page is left.
    const stop = o.onKept((status) => { if (!line.isConnected) stop(); else if (!group.hasAttribute('aria-busy')) paint(offlineLine(offlineOn(), status)); });
    if (offlineOn()) { wireMusic(card, { confirm }); wireChanges(card, { o, confirm: confirmDrop }); }
    group.addEventListener('change', async (e) => {
        const on = e.target.value === 'on';
        const back = () => { for (const radio of group.querySelectorAll('input')) radio.checked = (radio.value === 'on') === offlineOn(); };
        // Off takes the music too, and what was never sent.
        if (!on && changes.size && !(await confirmDrop(changes.size))) { back(); return; }
        if (!on && music().rows.size && !(await confirm(music().rows.size))) { back(); return; }
        group.setAttribute('aria-busy', 'true');
        paint(on ? 'Keeping a copy…' : 'Removing the copy…');
        try { paint(offlineLine(on, await o.set(on))); if (on) { wireMusic(card, { confirm }); wireChanges(card, { o, confirm: confirmDrop }); } else for (const host of card.querySelectorAll('[data-offline-music], [data-offline-changes]')) host.innerHTML = ''; }
        catch (err) {
            back();
            paint(offlineLine(offlineOn(), o.status));
            notify?.(`Not changed: ${err.message}`, 'error');
        } finally { group.removeAttribute('aria-busy'); }
    });
}
