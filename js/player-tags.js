// Tags in the player: the tag shape after ♡ on the bar (`t`), and a panel above the bar holding the
// playing track's Tags control (tags-control.js). It follows the music while its draft is clean and
// stays on its track, named, while it has changes. A track change never waits on suggestions.
// In Now playing on a phone the tag shape closes the sheet and opens Info on the playing track
// with the caret in Add tag… instead.
// Spec: docs/guide/tools-and-tagging.md.
import { glyphSvg, itemColour } from './kind-glyph.js';
import { escapeHtml as esc } from './html.js';
import { parseCommentTags, sortCommentTags } from './comment-tags.js';
import { trackPath } from './track-review.js';
import { editorModel, saveInfoEdits } from './panel-info.js';
import { openEntity } from './entity-links.js';
import { AtlasData } from './graph/atlas-data.js';
import { infoOver } from './info-over.js';
import { supports } from './capabilities.js';
import { writesField } from './mapped-fields.js';
import {
    tagsControlHtml, wireTagsControl, withTag, withoutTag, draftFrom, shownSuggestions,
    loadSuggestions, loadVocabulary, declineSuggestion, learnFromSave, stagedComments,
} from './tags-control.js';

const low = (v) => String(v ?? '').trim().toLocaleLowerCase();
const sameTags = (a, b) => a.length === b.length && a.every((t, i) => t === b[i]);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** How many changes a draft makes to the stored tags: tags added plus tags removed. */
export function tagChanges(stored, draft) {
    const s = new Set(stored.map(low)), d = new Set(draft.map(low));
    let n = 0;
    for (const t of d) if (!s.has(t)) n++;
    for (const t of s) if (!d.has(t)) n++;
    return n || (sameTags(stored, draft) ? 0 : 1);
}

const PANEL_GAP = 16, PANEL_WIDTH = 280;

/**
 * How far from the bar's right edge the panel hangs (px): beside the right-hand slot while it is
 * open (Info, with its editor and Save line at the bottom, or the queue), so neither covers the
 * other; at the edge with no slot, or where the window is too narrow to fit beside it.
 */
export function panelRight({ host = null, slot = null, width = PANEL_WIDTH, gap = PANEL_GAP } = {}) {
    if (!host?.width || !slot?.width || slot.left >= host.right || slot.right <= host.left) return gap;
    const right = Math.round(host.right - slot.left) + gap;
    return host.width - right - width >= gap ? right : gap;
}

export class PlayerTags {
    constructor({ app, player, queuePanel = null, fetchImpl = (...a) => fetch(...a) }) {
        this.app = app;
        this.player = player;
        this.queuePanel = queuePanel;
        this.fetch = fetchImpl;
        this.open = false;
        this.track = null;       // the track the panel shows
        this.stored = [];
        this.draft = [];
        this.typed = '';
        this.suggestions = null; // { proposals, keys } for `this.track`
        this.declined = new Set();
        this.playingSuggestions = new Map(); // trackId → proposals count, for the bar's dot
        this.saving = false;
    }

    mount() {
        const host = this.player.host;
        const after = [...host.querySelectorAll('[data-player-mark]')].pop();
        if (!after) return;
        after.insertAdjacentHTML('afterend', `<button type="button" class="local-player-icon local-player-tags" data-player-tags aria-label="Tags" aria-expanded="false" aria-controls="tagsPanel" data-hint="Tags (t)" hidden>${glyphSvg('tag', { fill: 'currentColor' })}</button>`);
        this.button = host.querySelector('[data-player-tags]');
        this.button.addEventListener('click', () => (this.app?.nowPlaying?.isOpen ? this.infoTags() : this.toggle()));
        this.el = document.createElement('aside');
        this.el.className = 'tags-panel';
        this.el.id = 'tagsPanel';
        this.el.setAttribute('role', 'region');
        this.el.setAttribute('aria-label', 'Tags');
        this.el.hidden = true;
        host.appendChild(this.el);
        wireTagsControl(this.el, {
            add: (tag) => { this.typed = ''; this._setDraft(withTag(this.draft, tag), { focusAdd: true }); },
            remove: (tag) => this._setDraft(withoutTag(this.draft, tag)),
            accept: (tag) => this._setDraft(withTag(this.draft, tag)),
            decline: (tag) => this._decline(tag),
            typed: (text) => { this.typed = text; },
        });
        this.el.addEventListener('click', (event) => {
            const b = event.target.closest?.('button');
            if (!b) return;
            if (b.dataset.infoEntity === 'tag') { this.close({ restoreFocus: false }); openEntity(this.app, { type: 'tag', name: b.dataset.name }); }
            else if (Object.hasOwn(b.dataset, 'tagsSave')) this.save();
            else if (Object.hasOwn(b.dataset, 'tagsRevert')) this._revert();
        });
        this.el.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' || (event.key === 't' && !event.target.closest?.('input'))) { event.preventDefault(); event.stopPropagation(); this.close(); }
        });
        this.player.subscribe(() => this._onPlayer());
        this._onPlayer();
    }

    get dirty() { return Boolean(this.track) && !sameTags(this.stored, this.draft); }

    // Without playback there is no player bar, so `t` opens nothing.
    toggle(opts) { return this.open ? this.close() : supports('playback') ? this.show(opts) : false; }

    /** Now playing's tag shape: the sheet closes, Info opens on the playing track, the caret goes to its Add tag…. */
    infoTags({ wait = (ms) => new Promise((r) => setTimeout(r, ms)), tries = 30 } = {}) {
        const playing = this._playing();
        const host = this.app?.panel?.host;
        const old = host?.querySelector?.('[data-tag-add]');
        if (!playing || !infoOver(this.app, { kind: 'track', id: String(playing.id) })) return false;
        // Info draws its card again after it opens: the caret goes in the new Add tag…, or the one
        // already there when Info showed this track and draws nothing new (after 300 ms). Until
        // the sheet has risen the field takes no focus, so it is asked again.
        const focus = async () => {
            for (let i = 0; i < tries; i++) {
                const input = host?.querySelector?.('[data-tag-add]');
                if (input && (input !== old || i >= 6)) {
                    input.focus();
                    if (input.ownerDocument?.activeElement === input) return true;
                }
                await wait(50);
            }
            return false;
        };
        return focus();
    }

    show({ focusAdd = true } = {}) {
        const playing = this._playing();
        if (!playing) return false;
        this.queuePanel?.close?.({ restoreFocus: false });
        if (!this.track || (!this.dirty && String(this.track.id) !== String(playing.id))) this._showTrack(playing);
        this.open = true;
        this.el.hidden = false;
        this.button?.setAttribute('aria-expanded', 'true');
        this.button?.setAttribute('aria-pressed', 'true');
        loadVocabulary(this.fetch);
        this.render({ focusAdd });
        return true;
    }

    /** Hang the panel clear of the right-hand slot (`panelRight`). */
    _place() {
        const rect = (el) => (el && !el.hidden ? el.getBoundingClientRect?.() : null);
        this.el.style.right = `${panelRight({ host: rect(this.player.host), slot: rect(document.querySelector('.right-slot')) })}px`;
    }

    close({ restoreFocus = true } = {}) {
        if (!this.open) return false;
        this.open = false;
        this.el.hidden = true;
        this.button?.setAttribute('aria-expanded', 'false');
        this.button?.setAttribute('aria-pressed', 'false');
        if (restoreFocus) this.button?.focus();
        return true;
    }

    /** The playing track as the app has it now (a write elsewhere changes Comments there). */
    _playing() {
        const t = this.player.currentTrack;
        return t ? (this.app?._trackById?.(String(t.id)) || t) : null;
    }

    _onPlayer() {
        const playing = this._playing();
        if (this.button) this.button.hidden = !(playing && trackPath(playing));
        if (this.open && !playing) { this.close({ restoreFocus: false }); return; }
        if (!playing || !trackPath(playing)) { this._paintDot(); return; }
        const id = String(playing.id);
        if (!this.playingSuggestions.has(id)) {
            this.playingSuggestions.set(id, 0);
            // Asked after the track has started; nothing here is awaited by the player.
            setTimeout(() => loadSuggestions(id, (body) => {
                this.playingSuggestions.set(id, shownSuggestions(body.proposals, parseCommentTags(this._playing()?.comments)).length);
                if (this.track && String(this.track.id) === id) { this.suggestions = body; if (this.open) this.render(); }
                this._paintDot();
            }, this.fetch), 0);
        }
        this._paintDot();
        // Follows the music while the draft is clean; with changes it stays, and names its track.
        if (this.track && String(this.track.id) !== id && !this.dirty) {
            this._showTrack(playing);
            if (this.open) this.render();
        } else if (this.open && this.track && (String(this.track.id) !== id) !== this._away) this.render();
    }

    _paintDot() {
        const playing = this._playing();
        this.button?.classList.toggle('has-dot', Boolean(playing && this.playingSuggestions.get(String(playing.id))));
    }

    _showTrack(track) {
        this.track = track;
        this.stored = sortCommentTags(parseCommentTags(track.comments));
        this.draft = [...this.stored];
        this.typed = '';
        this.declined = new Set();
        this.suggestions = null;
        const id = String(track.id);
        // A staged Comments diff (additions, removals, respellings) opens as changes to save.
        stagedComments(this.app?.integrationManager?.database, id).then((staged) => {
            if (staged == null || String(this.track?.id) !== id || this.dirty) return;
            this.draft = draftFrom(this.stored, staged);
            if (this.open) this.render();
        });
        loadSuggestions(id, (body) => {
            if (String(this.track?.id) !== id) return;
            this.suggestions = body;
            if (this.open) this.render();
        }, this.fetch);
    }

    _colourFor() {
        const atlas = new AtlasData({ fetchJson: async () => null }).atlas;
        return atlas ? (id) => itemColour(atlas, id) : null;
    }

    render({ focusAdd = false } = {}) {
        if (!this.track) { this.el.innerHTML = ''; return; }
        this._place();
        const hadFocus = focusAdd || this.el.contains(document.activeElement) && document.activeElement?.matches?.('[data-tag-add]');
        const playing = this._playing();
        const away = Boolean(playing && String(playing.id) !== String(this.track.id));
        this._away = away;
        const n = tagChanges(this.stored, this.draft);
        const offered = shownSuggestions(this.suggestions?.proposals, this.draft, this.declined);
        this.el.innerHTML = `${away ? `<p class="tags-panel-track">${esc(this.track.title || 'Untitled')}</p>` : ''}`
            + tagsControlHtml({ tags: this.draft, suggestions: offered, colourFor: this._colourFor(), editable: Boolean(trackPath(this.track)) && supports('tagWrites') && writesField(this.track, 'comments'), typed: this.typed })
            + (n ? `<div class="tags-save"><button type="button" class="save" data-tags-save${this.saving ? ' disabled' : ''}>Save ${plural(n, 'change')}</button><button type="button" class="rev" data-tags-revert>Revert</button></div>` : '');
        if (hadFocus) {
            const input = this.el.querySelector('[data-tag-add]');
            input?.focus();
            input?.setSelectionRange?.(input.value.length, input.value.length);
        }
    }

    _setDraft(tags, { focusAdd = false } = {}) {
        this.draft = tags;
        this.render({ focusAdd });
    }

    _revert() {
        this.draft = [...this.stored];
        this.typed = '';
        const playing = this._playing();
        if (playing && String(playing.id) !== String(this.track.id)) this._showTrack(playing);
        this.render();
    }

    async _decline(tag) {
        const id = this.track?.id;
        if (id == null) return;
        this.declined.add(low(tag));
        this.render();
        try {
            const res = await declineSuggestion(id, tag, this.fetch);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
        } catch (err) {
            this.declined.delete(low(tag));
            this.render();
            this.app?.showNotification?.(`Couldn’t decline: ${err.message || err}`, 'error');
            return;
        }
        const playing = this._playing();
        if (playing && String(playing.id) === String(id)) {
            this.playingSuggestions.set(String(id), shownSuggestions(this.suggestions?.proposals, this.draft, this.declined).length);
            this._paintDot();
        }
    }

    /** Save: Info's write sequence for the tags alone, then what was accepted is learnt. */
    async save() {
        if (!this.dirty || this.saving) return;
        const app = this.app, track = this.track;
        const model = editorModel(track);
        const draft = this.typed.trim() ? withTag(this.draft, this.typed) : this.draft;
        this.saving = true;
        this.render();
        const confirm = (message) => app._openGigConfirmModal({ title: message, confirmLabel: /Undo anyway/.test(message) ? 'Undo anyway' : 'Write anyway' });
        let out;
        try {
            out = await saveInfoEdits({
                review: app?.trackReview, track, model, edited: { ...model, tags: draft }, confirm,
                onUndone: (t) => { if (t) { app?._trackWritten?.(t); if (String(this.track?.id) === String(t.id) && !this.dirty) this._showTrack(t); this.render(); } },
            });
        } finally { this.saving = false; }
        if (!out?.ok) { this.render(); return; }
        app?._trackWritten?.(out.track);
        learnFromSave({ trackId: track.id, suggestions: this.suggestions, storedTags: this.stored, savedTags: draft }, this.fetch);
        this.playingSuggestions.delete(String(track.id));
        const playing = this._playing();
        this._showTrack(playing && String(playing.id) !== String(track.id) ? playing : (app?._trackById?.(String(track.id)) || out.track));
        this._onPlayer();
        this.render();
    }
}
