// Writing tags: batch edits, Apply for what Tools staged, track review, and what a write
// changes on screen. Mixed into the app by app.js (mixin.js).
import { undoToast } from '../undo-toast.js';
import { dirtyFields, editorModel } from '../panel-info.js';
import { draftFrom, retyped, stagedComments } from '../tags-control.js';
import { AtlasData } from '../graph/atlas-data.js';
import { itemColour } from '../kind-glyph.js';
import { isToolListView } from '../tools-nav.js';
import { dbFetch } from '../db-client.js';
import { BatchConfirmController, batchWrittenText, openBatchConfirm, tagsWrittenText, undoWritten, writeOrPreview } from '../batch-confirm.js';
import { mp3OnlyReasonsTitle } from '../mp3-only.js';
import { rowsEdited } from '../kept-for-rows.js';

export class TagWritesPart {
    /**
     * After the batch editor's Apply: `updated` rows saved in Unified only, `staged` ones on their way to their
     * files, `failed` ids not saved. Those stay selected, so the edit can be tried again on them alone.
     */
    async _batchEdited({ updated = 0, staged = [], failed = [] } = {}) {
        this._dropTracks();
        this._mergedCache = null;
        this._selectedTrackIds = new Set(failed);
        this._lastSelectedIdx = null;
        if (this.currentView === 'collection') await this.loadCollectionView();
        const tracks = (n) => `${n.toLocaleString()} track${n === 1 ? '' : 's'}`;
        if (failed.length) this.showNotification(`Not saved for ${tracks(failed.length)}, still selected`, 'error');
        if (updated) this.showNotification(`Saved in Unified for ${tracks(updated)} without a file`, 'success');
        if (staged.length) await this._writeBatchEdit(staged);
    }

    // Open the single-track tag review drawer for one row (P3.2c). Refuses
    // rows with no local file rather than opening a panel where every control
    // is dead — a Bandcamp or Discogs row has nothing to write to.
    /**
     * The batch editor's local rows go straight to the files through the batch
     * apply, with a quiet notice and Undo. The preview opens only when the plan
     * is refused, needs the typed count, Rekordbox is running, or the run stops;
     * closing it before a batch starts takes the edit back.
     */
    async _writeBatchEdit(staged) {
        const trackIds = [...new Set(staged.map((s) => s.trackId))];
        // A batch already running opens instead; this edit was never in it.
        let running = null;
        try {
            const res = await fetch('/api/tags/batch');
            running = ((await res.json()).batches || []).find((b) => b.status === 'running') || null;
        } catch { running = null; }
        if (running) {
            await this.batchTagEditor.unstage(staged);
            await this._openApplyStaged(running.batchId);
            this.showNotification('Another batch was still running, so these edits were not written. Edit tags again once it ends.', 'error');
            await this._refreshStaged();
            return;
        }
        const controller = new BatchConfirmController();
        let out;
        try {
            out = await writeOrPreview(controller, { trackIds, sources: ['manual-batch'] }, {
                openPreview: (c) => this._openApplyStaged(null, null, { controller: c }),
            });
        } catch (error) {
            this.showNotification(`Could not write tags: ${error.message}`, 'error');
            out = { started: Boolean(controller.batchId) };
        }
        if (!out.started) await this.batchTagEditor.unstage(staged);
        if (out.outcome === 'written') {
            await this._reloadAfterBatch();
            undoToast(tagsWrittenText(controller.status), () => undoWritten(controller), {
                title: mp3OnlyReasonsTitle(controller.status?.mp3OnlyReasons),
                onUndone: async () => { await this._reloadAfterBatch(); await this._refreshStaged(); },
            });
        }
        await this._refreshStaged();
    }

    /** Reload rows after a batch wrote, undid or released tags. */
    async _reloadAfterBatch() {
        this._dropTracks();
        this._mergedCache = null;
        if (this.currentView === 'collection') await this.loadCollectionView();
        else if (isToolListView(this.currentView)) await this.loadToolListView(this.currentView);
    }

    /**
     * The Apply staged batch preview; resumes a batch that is still running.
     * `scope` ({ trackIds, sources }) limits the preview; a `controller` that
     * already planned or ran is shown as it stands. Resolves to the final
     * state and whether a batch started.
     */
    async _openApplyStaged(batchId = null, scope = null, { controller: given = null } = {}) {
        const controller = given || new BatchConfirmController();
        let running = null;
        if (!given) {
            try {
                const res = await fetch('/api/tags/batch');
                const json = await res.json();
                running = (json.batches || []).find((b) => b.status === 'running') || null;
            } catch { running = null; }
        }
        try {
            const atlas = new AtlasData({ fetchJson: async () => null }).atlas;
            const opening = openBatchConfirm({
                controller,
                onDiscard: (c) => this._discardStaged(c),
                trackFor: (id) => this._trackById(String(id)),
                colourFor: atlas ? (id) => itemColour(atlas, id) : null,
            });
            const resumeId = batchId || running?.batchId;
            if (resumeId) {
                await controller.resume(resumeId);
                if (controller.state === 'running') controller.watch();
            } else if (!given) {
                await controller.requestPlan(scope || {});
            }
            const finalState = await opening;
            if (['committed', 'halted', 'undone', 'released'].includes(finalState)) {
                // Refresh after the dialog closes.  Refreshing only when the
                // terminal poll arrived raced the Collection cache and could
                // leave old Comments visible until a full page reload.
                await this._reloadAfterBatch();
            }
            await this._refreshStaged();
            if (finalState === 'committed') this.showNotification(batchWrittenText(controller.status), 'success', { title: mp3OnlyReasonsTitle(controller.status?.mp3OnlyReasons) });
            else if (finalState === 'halted') this.showNotification('Batch stopped early — see the dialog result', 'error');
            return { state: finalState, started: Boolean(controller.batchId), resumed: Boolean(resumeId) };
        } catch (error) {
            this.showNotification(`Could not open batch apply: ${error.message}`, 'error');
            return { state: 'error', started: Boolean(controller.batchId) };
        }
    }

    /**
     * The preview's Discard: the staged changes it shows go, nothing is written, and one
     * undo step puts them back.
     */
    async _discardStaged(controller) {
        const db = this.integrationManager?.database;
        if (!db || !controller?.plan) return;
        const rows = controller.plan.members.flatMap(m => m.staged || []);
        const discard = async (expected) => (await dbFetch('/pending_tag_diffs/discard', {
            method: 'POST', body: { rows: expected },
        })).removed;
        let gone = await discard(rows);
        if (gone.length < rows.length) this.showNotification('Skipped edits that changed since preview.', 'info');
        if (!gone.length) return;
        const drop = async () => { gone = await discard(gone); };
        const after = async () => { await this._reloadAfterBatch(); await this._refreshStaged(); };
        await after();
        const n = new Set(gone.map((d) => String(d.trackId))).size;
        undoToast(`Discarded staged changes on ${n.toLocaleString()} ${n === 1 ? 'track' : 'tracks'}`, async () => {
            for (const d of gone) if (!(await db.getPendingTagDiff(d.id))) await db.putPendingTagDiff(d);
        }, { redo: drop, onUndone: after, ids: n });
    }

    /** Edit tags: Info is the editor. Info opens on the track, its editor in view. */
    async _openTrackReview(trackId) {
        if (!(await this._openTrackInfo(trackId))) return;
        this.panel?.host?.querySelector?.('[data-info-editor]')?.scrollIntoView?.({ block: 'nearest' });
    }

    /** The row menu's Info: select the row if needed and open Info on it. True once it shows. */
    async _openTrackInfo(trackId) {
        const id = String(trackId ?? '');
        const track = [...(this._lastRenderedOrdered || []), ...(this._tracksCache || [])].find((t) => String(t.id) === id);
        if (!track) {
            this.showNotification('Track not found in the current view', 'error');
            return false;
        }
        if (!(await this.panel.canLeave(this._infoFocusedId, id))) return false;
        const idx = (this._lastRenderedOrdered || []).findIndex((t) => String(t.id) === id);
        this._infoFocusedId = id;
        if (idx >= 0 && this._focusedSelectedId() !== id) {
            this._selectedTrackIds = new Set([id]);
            this._tableFocusIdx = idx;
            this._syncSelectionDom();
        }
        await this.panel.open(track, null, { focus: false });
        return true;
    }

    /** After a write from Info (or its Undo): the row shows the new values without a reload. */
    _trackWritten(track) {
        if (!track) return;
        rowsEdited(); // the filter lists and marked rows kept for these rows are done again
        for (const list of [this._lastRenderedOrdered, this._tracksCache]) {
            const row = (list || []).find((t) => String(t.id) === String(track.id));
            if (row) Object.assign(row, track);
        }
        this._vt?.update?.(true);
        if (isToolListView(this.currentView)) this._toolList?.trackWritten(track);
    }

    /** Tools: a press on a row's track cell shows that track in Info (the right-hand slot). */
    async _toolInfo(id) {
        const key = String(id);
        const track = this._trackById(key) || (await this._allTracks?.())?.find((t) => String(t.id) === key);
        if (!track) return;
        if (!(await this.panel.canLeave(this._infoFocusedId, key))) return;
        this._infoFocusedId = key;
        await this.panel.open(track, null, { focus: false });
    }

    /** Tools staged rows: Info, on one of them, redraws its tags from the staged diff, with what was typed there kept on top. */
    async _toolStaged(ids) {
        const id = this._infoFocusedId;
        if (!id || !ids.map(String).includes(id) || !this.rightSlot?.shows('details')) return;
        if (!this._trackById(id)) return;
        const staged = this.panel.editsFor(id) ? await stagedComments(this.integrationManager?.database, id) : null;
        const track = this._trackById(id), edits = this.panel.editsFor(id);
        if (!track || this._infoFocusedId !== id) return;
        if (edits) {
            const model = editorModel(track), dirty = dirtyFields(model, edits);
            // Edits to Genre, Label or Year stay; a tags-only draft follows the row.
            if ([...dirty].some((f) => f !== 'tags')) return;
            const now = draftFrom(model.tags, staged);
            const next = { ...edits, tags: retyped(edits.tags, edits.staged || model.tags, now), staged: now };
            this.panel.setEdits(id, dirtyFields(model, next).size ? next : null);
        }
        this.panel.open(track, null, { focus: false });
    }
}
