// The page's side of changes made without the server (changes.js): what it says, and the review of a gig
// both sides changed (docs/guide/offline.md#changes).
import { gigDiff } from './gig-changes.js';
import { workspaceDialog } from '../playlists-workspace.js';
import { dayTimeText } from '../dates.js';
import { escapeHtml as esc } from '../html.js';

const count = (n, word = 'change') => `${n.toLocaleString('en-US')} ${n === 1 ? word : `${word}s`}`;

/** What sending came to, or null when there is nothing worth a note. → { text, type, review } */
export function sentWords({ sent, review, gone }) {
    const parts = [];
    if (sent) parts.push(`${count(sent, 'offline change')} saved in Unified`);
    if (review) parts.push(`${count(review)} to review: also changed in Unified`);
    if (gone) parts.push(`${count(gone, 'favorite')} not added: the collection was deleted`);
    return parts.length ? { text: parts.join(' · '), type: gone ? 'error' : review ? 'info' : 'success', review: review > 0 } : null;
}

const MARK = { favorites: '☆', favorite_marks: '♡' };
/** One waiting change, named: "Techno night" or "☆ Artist". */
export const changeName = (row, titleOf = () => '') => (row.store === 'gigs' ? row.name || 'Untitled' : `${row.mine ? '' : 'not '}${MARK[row.store]} ${titleOf(row.mine || row.base) || (row.mine || row.base)?.name || ''}`.trim());

const SHOWN = 12;
/** One side's changes, as a list. `title(id)`: a track's name. */
export function sideHtml(base, side, title) {
    const rows = gigDiff(base, side);
    if (!rows.length) return '<p class="muted">No change</p>';
    const names = (ids, sign) => ids.slice(0, SHOWN).map((id) => `<li>${sign} ${esc(title(id))}</li>`).join('') + (ids.length > SHOWN ? `<li class="muted">${sign} ${(ids.length - SHOWN).toLocaleString('en-US')} more</li>` : '');
    return `<ul class="offline-side">${rows.map((r) => `<li><b>${esc(r.name)}</b>${r.words ? ` ${esc(r.words)}` : ''}${r.moved ? ' new order' : ''}${r.added?.length || r.removed?.length ? `<ul>${names(r.added || [], '+')}${names(r.removed || [], '−')}</ul>` : ''}</li>`).join('')}</ul>`;
}

/** The choice's form: both versions against what the device started from. */
export function reviewHtml({ at, device, both, base, mine, theirs }, title) {
    const choice = (value, label, hint) => `<label class="offline-choice"><input type="radio" name="choice" value="${value}" required> ${label} <span class="muted">${hint}</span></label>`;
    return `<p>Changed on both sides: ${esc(both.join(', '))}. Nothing was overwritten.</p>
        <div class="offline-sides"><section><h3>${esc(device || 'Offline')}${at ? ` <span class="muted">${esc(dayTimeText(at))}</span>` : ''}</h3>${sideHtml(base, mine, title)}</section>
        <section><h3>Unified</h3>${sideHtml(base, theirs, title)}</section></div>
        <fieldset class="offline-choices"><legend>Keep</legend>
        ${choice('theirs', 'Unified’s', theirs ? 'with the device’s other changes' : 'it stays deleted')}
        ${choice('mine', 'The device’s', theirs ? 'with Unified’s other changes' : 'the gig comes back')}
        ${choice('copy', 'Both', `the device’s as “${esc(mine.name)} (offline)”`)}</fieldset>`;
}

const ask = async (path, body) => {
    const res = await fetch(`/api/offline/${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
    const answer = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(answer.error || `Failed (${res.status})`), { status: res.status });
    return answer;
};
export const toReview = () => ask('review').then((r) => r.review);

/** Goes through what is to review, one gig at a time; Cancel leaves the rest for later. → how many were settled */
export async function reviewChanges({ title = (id) => id, dialog = workspaceDialog, notify = null, after = null } = {}) {
    let settled = 0;
    for (let open = await toReview(); open.length;) {
        const one = open[0], form = await dialog(`Review “${one.mine.name || 'Untitled'}”`, reviewHtml(one, title), 'Keep');
        if (!form) break;
        try { await ask(`review/${encodeURIComponent(one.id)}`, { choice: form.get('choice'), revision: one.theirs?.revision || 0 }); settled++; }
        catch (err) { notify?.(err.message, 'error'); if (err.status !== 409) break; }
        open = await toReview();
    }
    if (settled) after?.();
    return settled;
}
