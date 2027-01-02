// Batch apply: preview → typed confirmation → run → result, over /api/tags/batch.
//
// The controller is pure so it can be tested without a DOM. openBatchConfirm
// (below) renders it. Nothing here writes audio without a plan token the
// server issued for exactly the rows shown.

import { cycleDialogFocus, isTopmostBackdrop } from './app/backdrop.js';
import { MP3_ONLY, mp3OnlyReasonsTitle } from './mp3-only.js';
import { escapeHtml } from './html.js';
import { parseCommentTags } from './comment-tags.js';
import { glyphSvg } from './kind-glyph.js';
import { entityId } from './credits-graph.js';
import { supports } from './capabilities.js';

const TERMINAL = new Set(['committed', 'halted', 'undone', 'released']);

/** The Apply toast: `Batch written`, or `Batch written · 3 MP3 only`. */
export function batchWrittenText(status) {
    const n = Number(status?.mp3Only) || 0;
    return n ? `Batch written · ${n.toLocaleString()} ${MP3_ONLY}` : 'Batch written';
}

/** The quiet notice after a batch tag edit: `Tags written`, or `Tags written · 3 MP3 only`. */
export function tagsWrittenText(status) {
    const n = Number(status?.mp3Only) || 0;
    return n ? `Tags written · ${n.toLocaleString()} ${MP3_ONLY}` : 'Tags written';
}

/** The newest batch whose recovery controls still need to be reachable. */
export function latestRecoverableBatch(batches = []) {
    return batches.find((batch) => batch?.status === 'running' || batch?.undoable || batch?.releasable) || null;
}

/** Decimal units, matching what Finder shows for the same disk. */
export function formatBytes(value) {
    const n = Number(value) || 0;
    if (n < 1000) return `${n} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let v = n / 1000;
    let i = 0;
    while (v >= 1000 && i < units.length - 1) { v /= 1000; i += 1; }
    return `${v.toFixed(1)} ${units[i]}`;
}

const RESULTS = {
    EPLANREQUIRED: { title: 'Preview required', detail: 'Request a preview before applying.' },
    EPLANEXPIRED: { title: 'Preview expired', detail: 'Request a fresh preview and read it again.' },
    EPLANSTALE: { title: 'Rows changed since the preview', detail: 'Some tracks were edited after the preview. Request a fresh preview.' },
    ESTAGED: { title: 'Staged edits changed', detail: '' },
    ECONFIRM: { title: 'Count did not match', detail: 'Type the exact number of tracks shown in the preview.' },
    ECAP: { title: 'Batch too large', detail: 'Reduce the selection or raise UMM_BATCH_MAX_ROWS.' },
    ENOSPC: { title: 'Not enough free space for backups', detail: 'Release old batch backups or free disk space.' },
    EBUSY: { title: 'Another batch is running', detail: 'Wait for it to finish.' },
    ERELEASED: { title: 'Backups released', detail: 'This batch can no longer be undone.' },
    EALREADYUNDONE: { title: 'Already undone', detail: 'Nothing further to revert.' },
    EINTERRUPTED: { title: 'Server stopped mid-batch', detail: 'Completed members are intact and can be undone.' },
};

export function describeBatchResult(result) {
    if (!result) return { title: 'Unknown result', detail: '' };
    const known = RESULTS[result.code];
    if (known) return { ...known, detail: [known.detail, ...(result.errors || [])].filter(Boolean).join(' ') };
    return { title: result.code || 'Batch failed', detail: (result.errors || []).join('; ') };
}

export class BatchConfirmController {
    constructor({ fetchImpl = globalThis.fetch?.bind(globalThis), onChanged = () => {}, pollIntervalMs = 1000 } = {}) {
        this.fetchImpl = fetchImpl;
        this.onChanged = onChanged;
        this.pollIntervalMs = pollIntervalMs;
        this.state = 'idle';
        this.plan = null;
        this.batchId = null;
        this.status = null;
        this.lastResult = null;
        this.scope = null;
    }

    _set(state) {
        this.state = state;
        try { this.onChanged(state, this); } catch (err) { console.error('batch onChanged threw', err); }
    }

    /** The route's JSON; a request that never got an answer is ENETWORK, so the dialog never stays busy on it. */
    async _json(method, url, body) {
        const init = { method, headers: { 'Content-Type': 'application/json' } };
        if (body !== undefined) init.body = JSON.stringify(body);
        let res;
        try { res = await this.fetchImpl(url, init); }
        catch (err) { return { ok: false, code: 'ENETWORK', errors: [err?.message || 'request failed'] }; }
        let json = null;
        try { json = await res.json(); } catch { json = { ok: false, code: 'EBADRESPONSE', errors: [`HTTP ${res.status}`] }; }
        return json;
    }

    /** A request without a scope (a fresh preview) reuses the last one. */
    async requestPlan(scope = this.scope || {}) {
        const { trackIds, sources } = scope;
        this.scope = scope;
        this._set('planning');
        const body = { source: 'pending-diffs' };
        if (trackIds) body.trackIds = trackIds;
        if (sources) body.sources = sources;
        let result;
        try { result = await this._json('POST', '/api/tags/batch/plan', body); }
        catch (err) { result = { ok: false, code: 'ENETWORK', errors: [err?.message || 'request failed'] }; }
        if (!result?.ok) { this.lastResult = result; this._set('error'); return result; }
        this.plan = result;
        this._set('planned');
        return result;
    }

    needsTypedCount() {
        return Boolean(this.plan) && this.plan.totals.members > this.plan.limits.confirmThreshold;
    }

    canApply(typed) {
        if (!this.plan?.executable || this.state !== 'planned') return false;
        return !this.needsTypedCount() || confirmationNumber(typed) === this.plan.totals.members;
    }

    async apply(typed) {
        if (!this.canApply(typed)) return { ok: false, code: 'ECONFIRM', errors: ['count does not match'] };
        this._set('starting');
        const body = { planId: this.plan.planId };
        if (this.needsTypedCount()) body.confirmCount = confirmationNumber(typed);
        let result;
        try { result = await this._json('POST', '/api/tags/batch', body); }
        catch (err) { result = { ok: false, code: 'ENETWORK', errors: [err?.message || 'request failed'] }; }
        this.lastResult = result;
        if (!result?.ok) { this._set('error'); return result; }
        this.batchId = result.batchId;
        this._set('running');
        return result;
    }

    async poll() {
        if (!this.batchId) return null;
        const result = await this._json('GET', `/api/tags/batch/${this.batchId}`);
        if (!result?.ok) { this.lastResult = result; this._set('error'); return result; }
        this.status = result;
        this._set(result.status);
        return result;
    }

    /** Poll until the batch reaches a terminal state. */
    async watch() {
        while (this.batchId && !TERMINAL.has(this.state) && this.state !== 'error') {
            await this.poll();
            if (TERMINAL.has(this.state) || this.state === 'error') break;
            await new Promise((resolve) => setTimeout(resolve, this.pollIntervalMs));
        }
        return this.status;
    }

    async resume(batchId) {
        this.batchId = batchId;
        return this.poll();
    }

    async undo() {
        if (!this.batchId) return null;
        const result = await this._json('POST', `/api/tags/batch/${this.batchId}/undo`, {});
        this.lastResult = result;
        await this.poll();
        return result;
    }

    async release(typed) {
        if (!this.batchId) return null;
        const body = {};
        const total = this.status?.total ?? 0;
        if (typed !== undefined && typed !== '') body.confirmCount = confirmationNumber(typed);
        else if (total) body.confirmCount = total;
        const result = await this._json('POST', `/api/tags/batch/${this.batchId}/release`, body);
        this.lastResult = result;
        await this.poll();
        return result;
    }
}

/**
 * A batch tag edit: write it straight away when the plan is executable, small
 * enough to need no typed count, and Rekordbox is not running (a single-track
 * write asks first then). Otherwise, or when the run does not commit,
 * `openPreview(controller)` shows the preview or result as it stands.
 * `started` says whether a batch ran, so the caller knows to keep the edit.
 */
export async function writeOrPreview(controller, scope, { openPreview }) {
    const c = controller;
    const done = async (outcome) => {
        if (outcome !== 'written') await openPreview(c);
        return { outcome, state: c.state, started: Boolean(c.batchId) };
    };
    await c.requestPlan(scope);
    if (c.state !== 'planned' || !c.canApply('') || c.plan.checks?.rekordboxRunning === true) return done('preview');
    await c.apply('');
    if (c.state === 'running') await c.watch();
    return done(c.state === 'committed' ? 'written' : 'result');
}

/** Undo from the notice; throws the reason when the server refuses. */
export async function undoWritten(controller) {
    const result = await controller.undo();
    if (!result?.ok) throw new Error(describeBatchResult(result).title);
    return result;
}

// ------------------------------------------------------------------ DOM

const dateLabel = (iso) => (iso ? new Date(iso).toLocaleString() : 'unknown');

const FIELD_NAMES = { title: 'Title', artist: 'Artist', album: 'Album', label: 'Label', genre: 'Genre', year: 'Year', bpm: 'BPM', comments: 'Comments' };

/**
 * One field's change: tags added as filled marks with `+`, removed struck (a new spelling is
 * both: `booty` struck, `+Booty`); other fields, and tags only put in order, `Label  ~~old~~ new`.
 */
function changeHtml(field, colourFor) {
    if (field.field === 'comments') {
        const before = parseCommentTags(field.oldValue), after = parseCommentTags(field.proposedValue);
        const had = new Set(before), has = new Set(after);
        const added = after.filter((t) => !had.has(t)), removed = before.filter((t) => !has.has(t));
        if (added.length || removed.length) {
            return added.map((t) => {
                const c = colourFor?.(entityId('tag', t));
                return `<span class="bc-tag">+${glyphSvg('tag', { fill: c?.fill || null, soft: c?.soft || null })}${escapeHtml(t)}</span>`;
            }).join('') + removed.map((t) => `<del class="bc-tag">${escapeHtml(t)}</del>`).join('');
        }
    }
    const name = FIELD_NAMES[field.field] || field.field;
    const old = String(field.oldValue ?? '');
    return `<span class="bc-change"><span class="bc-field">${escapeHtml(name)}</span>${old ? `<del>${escapeHtml(old)}</del> ` : ''}${escapeHtml(field.proposedValue) || '<em>empty</em>'}</span>`;
}

function previewRows(plan, { trackFor = () => null, colourFor = null } = {}) {
    // A track a row: its title, its artist faint, then its changes; the path on hover. Titles
    // and artists come from the tracks in memory, else the file's name.
    // A member the planner could not resolve (file missing, outside the roots) carries an error
    // in words and no fields; those rows come first. A member found at a new path (`heal`) shows
    // the old one on hover.
    const members = [...plan.members].sort((a, b) => Number(Boolean(b.error)) - Number(Boolean(a.error)));
    return members.map((member) => {
        const track = trackFor(member.trackId) || null;
        const file = String(member.path || member.trackId || '').split('/').pop();
        const tip = [member.heal ? `${member.path}\nwas ${member.heal.from}` : member.path, member.flacPath ? `+ ${member.flacPath}` : ''].filter(Boolean).join('\n');
        const name = `<span class="bc-title">${escapeHtml(track?.title || file)}</span>${track?.artist ? ` <span class="bc-artist">${escapeHtml(track.artist)}</span>` : ''}`;
        const body = member.error
            ? `<span class="bc-note">${escapeHtml(member.error.detail || member.error.code)}</span>`
            : `<span class="bc-changes">${member.fields.map((f) => changeHtml(f, colourFor)).join('')}</span>`;
        return `<div class="bc-row${member.error ? ' is-error' : ''}" title="${escapeHtml(tip)}"><span class="bc-name">${name}</span>${body}</div>`;
    }).join('');
}

const timeLabel = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'unknown');

/** The write preview: a track a row, errors first, then the facts on one line. */
export function previewHtml(c, { trackFor, colourFor } = {}) {
    const { plan } = c;
    const t = plan.totals;
    const spaceOk = t.backupBytes + plan.limits.reserveBytes <= t.freeBytes;
    // Without Rekordbox (capabilities.js) the facts name it only while it runs.
    const rekordbox = !supports('rekordbox') && plan.checks.rekordboxRunning !== true ? null : plan.checks.rekordboxRunning === null ? 'Rekordbox unknown'
        : plan.checks.rekordboxRunning ? '<strong>Rekordbox running</strong>' : 'Rekordbox closed';
    // A member's own refusal is read in its row.
    const refusals = plan.refusals.filter((r) => !r.trackId).map((r) => `<li>${escapeHtml(r.detail || r.code)}</li>`).join('');
    const facts = [
        `${t.mp3Files.toLocaleString()} MP3 · ${t.flacFiles.toLocaleString()} FLAC`,
        `backup ${formatBytes(t.backupBytes)} of ${formatBytes(t.freeBytes)} free${spaceOk ? '' : ' <strong>✗</strong>'}`,
        rekordbox,
        `valid until ${timeLabel(plan.expiresAt)}`,
    ].filter(Boolean);
    return `
        ${refusals ? `<ul class="bc-refusals">${refusals}</ul>` : ''}
        <div class="bc-list">${previewRows(plan, { trackFor, colourFor })}</div>
        <p class="bc-facts-line">${facts.join(' · ')}</p>`;
}

function runningHtml(c) {
    const s = c.status || { committed: 0, total: c.plan?.totals.members ?? 0, current: null };
    return `
        <div class="bc-facts">
            <div><span>Written</span><strong>${s.committed.toLocaleString()} / ${s.total.toLocaleString()}</strong></div>
            <div><span>Current</span><strong>${escapeHtml(s.current || '')}</strong></div>
        </div>`;
}

/** ` · 3 MP3 only` after the written count, with the reasons on hover; empty when every FLAC was written. */
export function mp3OnlyHtml(status) {
    const n = Number(status?.mp3Only) || 0;
    if (!n) return '';
    return ` · <span title="${escapeHtml(mp3OnlyReasonsTitle(status.mp3OnlyReasons))}">${n.toLocaleString()} ${MP3_ONLY}</span>`;
}

function resultHtml(c) {
    const s = c.status;
    if (!s) return '';
    const failed = s.failed ? `
        <div class="bc-failed">
            <strong>Stopped at</strong> ${escapeHtml(s.failed.path || s.failed.trackId || '')}
            <code>${escapeHtml(s.failed.code)}</code> ${escapeHtml((s.failed.errors || []).join('; '))}
        </div>` : '';
    const last = c.lastResult && !c.lastResult.ok ? describeBatchResult(c.lastResult) : null;
    return `
        <div class="bc-facts">
            <div><span>Status</span><strong>${escapeHtml(s.status)}${s.recovered ? ' (recovered)' : ''}</strong></div>
            <div><span>Written</span><strong>${s.committed.toLocaleString()} / ${s.total.toLocaleString()}${mp3OnlyHtml(s)}</strong></div>
            <div><span>Still staged</span><strong>${s.remaining.toLocaleString()}</strong></div>
        </div>
        ${failed}
        ${last ? `<div class="bc-failed"><strong>${escapeHtml(last.title)}</strong> ${escapeHtml(last.detail)}</div>` : ''}`;
}

/**
 * Preview → typed count → run → result. Resolves when closed.
 * `onFinished` fires once after any terminal state so the caller can reload rows.
 * `onDiscard(controller)` puts Discard beside Write; the sheet closes once it resolves.
 */
export async function openBatchConfirm({ controller, onFinished = () => {}, onDiscard = null, trackFor, colourFor } = {}) {
    if (!controller) throw new TypeError('openBatchConfirm requires a controller');
    const c = controller;

    const opener = document.activeElement;
    let discarding = false;
    const backdrop = document.createElement('div');
    backdrop.className = 'enrich-backdrop bc-backdrop';
    const dialog = document.createElement('div');
    dialog.className = 'enrich-dialog bc-dialog';
    dialog.tabIndex = -1;
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Write staged tags');
    backdrop.appendChild(dialog);
    document.body.appendChild(backdrop);

    let resolveClose;
    const closed = new Promise((resolve) => { resolveClose = resolve; });
    let finished = false;
    const busy = () => discarding || c.state === 'running' || c.state === 'starting';
    const close = () => {
        backdrop.remove();
        opener?.focus?.();
        document.removeEventListener('keydown', onKeydown);
        resolveClose(c.state);
    };
    const onKeydown = (event) => {
        if (!isTopmostBackdrop(backdrop)) return;
        cycleDialogFocus(event, dialog);
        if (event.key !== 'Escape' || busy()) return;
        event.stopPropagation();
        close();
    };
    document.addEventListener('keydown', onKeydown);
    backdrop.addEventListener('click', (event) => {
        if (event.target === backdrop && !busy()) close();
    });

    let typed = '';
    const render = () => {
        const state = c.state;
        const total = c.plan?.totals.members ?? c.status?.total ?? 0;
        const needsCount = state === 'planned' ? c.needsTypedCount()
            : (c.status?.total ?? 0) > (c.plan?.limits.confirmThreshold ?? 50);
        let body = '';
        let foot = '';
        if (state === 'planning') body = '<p class="muted">Checking every staged track…</p>';
        else if (state === 'planned') {
            body = previewHtml(c, { trackFor, colourFor });
            foot = `
                ${needsCount ? `<label class="bc-count">Type ${total} to confirm <input type="text" inputmode="numeric" data-bc-count value="${escapeHtml(typed)}" autocomplete="off"></label>` : ''}
                <button type="button" class="btn btn-sm btn-secondary" data-bc-close>Cancel</button>
                ${onDiscard ? `<button type="button" class="btn btn-sm btn-secondary" data-bc-discard>Discard staged edits on ${total.toLocaleString()} ${total === 1 ? 'track' : 'tracks'}</button>` : ''}
                <button type="button" class="btn btn-sm" data-bc-apply ${c.canApply(typed) ? '' : 'disabled'}>Write ${total.toLocaleString()} ${total === 1 ? 'track' : 'tracks'}</button>`;
        } else if (busy()) {
            body = runningHtml(c);
            foot = '<span class="muted">Writing. Other tag edits are blocked until this finishes.</span>';
        } else if (state === 'error') {
            const d = describeBatchResult(c.lastResult);
            body = `<div class="bc-failed"><strong>${escapeHtml(d.title)}</strong> ${escapeHtml(d.detail)}</div>`;
            foot = `<button type="button" class="btn btn-sm btn-secondary" data-bc-close>Close</button>
                    <button type="button" class="btn btn-sm" data-bc-replan>${c.batchId ? 'Retry status' : 'Retry preview'}</button>`;
        } else {
            body = resultHtml(c);
            const s = c.status || {};
            const releaseReady = s.releasable && (!needsCount || confirmationNumber(typed) === total);
            foot = `
                ${needsCount && s.releasable ? `<label class="bc-count">Type ${total} to release <input type="text" inputmode="numeric" data-bc-count value="${escapeHtml(typed)}" autocomplete="off"></label>` : ''}
                <button type="button" class="btn btn-sm btn-secondary" data-bc-close>Close</button>
                <button type="button" class="btn btn-sm btn-secondary" data-bc-undo ${s.undoable ? '' : 'disabled'}>Undo batch</button>
                <button type="button" class="btn btn-sm" data-bc-release ${releaseReady ? '' : 'disabled'}>Release backups</button>`;
        }
        dialog.innerHTML = `
            <header class="enrich-head bc-head">
                <div>
                    <h2>Write staged tags</h2>
                    <p class="muted">${escapeHtml(state)}${c.batchId ? ` · ${escapeHtml(c.batchId.slice(0, 8))}` : ''}</p>
                </div>
                <button type="button" class="sqtr-close" data-bc-close aria-label="Close" ${busy() ? 'disabled' : ''}>&times;</button>
            </header>
            <div class="enrich-body bc-body">${body}</div>
            <footer class="enrich-foot bc-foot">${foot}</footer>`;

        dialog.querySelectorAll('[data-bc-close]').forEach((el) => el.addEventListener('click', close));
        dialog.querySelector('[data-bc-count]')?.addEventListener('input', (event) => {
            typed = event.target.value;
            const apply = dialog.querySelector('[data-bc-apply]');
            if (apply) apply.disabled = !c.canApply(typed);
            const release = dialog.querySelector('[data-bc-release]');
            if (release) release.disabled = !(c.status?.releasable && confirmationNumber(typed) === total);
        });
        dialog.querySelector('[data-bc-apply]')?.addEventListener('click', async () => {
            await c.apply(typed);
            if (c.state === 'running') await c.watch();
        });
        dialog.querySelector('[data-bc-discard]')?.addEventListener('click', async () => {
            dialog.querySelectorAll('[data-bc-discard], [data-bc-apply]').forEach((b) => { b.disabled = true; });
            discarding = true;
            dialog.querySelectorAll('button, input').forEach(el => { el.disabled = true; });
            try { await onDiscard(c); close(); }
            catch (error) {
                discarding = false;
                render();
                const message = document.createElement('p');
                message.setAttribute('role', 'alert');
                message.textContent = 'Could not discard. ' + error.message;
                dialog.querySelector('.bc-foot').before(message);
                const retry = dialog.querySelector('[data-bc-discard]');
                retry.textContent = 'Retry discard';
                retry.focus();
            }
        });
        dialog.querySelector('[data-bc-replan]')?.addEventListener('click', async () => {
            if (!c.batchId) return c.requestPlan();
            await c.poll();
            if (c.state === 'running') await c.watch();
        });
        dialog.querySelector('[data-bc-undo]')?.addEventListener('click', async (event) => {
            event.currentTarget.disabled = true;
            await c.undo();
        });
        dialog.querySelector('[data-bc-release]')?.addEventListener('click', async (event) => {
            event.currentTarget.disabled = true;
            await c.release(typed);
        });
        (dialog.querySelector('[data-bc-count]') || dialog.querySelector('button:not([disabled])') || dialog).focus();
    };

    c.onChanged = (state) => {
        typed = state === 'planned' ? typed : (TERMINAL.has(state) && !finished ? '' : typed);
        render();
        if (TERMINAL.has(state) && !finished) {
            finished = true;
            try { onFinished(c); } catch (err) { console.error('onFinished threw', err); }
        }
    };
    render();
    return closed;
}

function confirmationNumber(value) {
    const text = String(value).trim();
    if (/^[0-9]+$/.test(text)) return Number(text);
    const digits = Number(text.replace(/[^0-9]/g, ''));
    return digits.toLocaleString() === text ? digits : NaN;
}
