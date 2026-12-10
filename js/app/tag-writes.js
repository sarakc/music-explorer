// Writing tags: batch edits, Apply for what Tools staged, track review, and what a write
// changes on screen. Mixed into the app by app.js (mixin.js).
import { undoToast } from '../undo-toast.js';
import { dirtyFields, editorModel } from '../panel-info.js';
import { AtlasData } from '../graph/atlas-data.js';
import { itemColour } from '../kind-glyph.js';
import { isToolListView } from '../tools-nav.js';
import { BatchConfirmController, batchWrittenText, openBatchConfirm, tagsWrittenText, undoWritten, writeOrPreview } from '../batch-confirm.js';
import { mp3OnlyReasonsTitle } from '../mp3-only.js';

export class TagWritesPart {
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
        else if (this.currentView === 'exploreme') await this.loadExploremeView();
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

    /** Review & write tags: Info is the editor. Select the row if needed and open Info on it. */
    async _openTrackReview(trackId) {
        const id = String(trackId ?? '');
        const track = [...(this._lastRenderedOrdered || []), ...(this._tracksCache || [])].find((t) => String(t.id) === id);
        if (!track) {
            this.showNotification('Track not found in the current view', 'error');
            return;
        }
        if (!(await this.panel.canLeave(this._infoFocusedId, id))) return;
        const idx = (this._lastRenderedOrdered || []).findIndex((t) => String(t.id) === id);
        this._infoFocusedId = id;
        if (idx >= 0 && this._focusedSelectedId() !== id) {
            this._selectedTrackIds = new Set([id]);
            this._tableFocusIdx = idx;
            this._syncSelectionDom();
        }
        await this.panel.open(track, null, { focus: false });
    }

    /** After a write from Info (or its Undo): the row shows the new values without a reload. */
    _trackWritten(track) {
        if (!track) return;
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

    /** Tools staged rows: Info, on one of them, redraws its tags from the staged diff (one draft for both). */
    _toolStaged(ids) {
        const id = this._infoFocusedId;
        if (!id || !ids.map(String).includes(id) || !this.rightSlot?.shows('details')) return;
        const track = this._trackById(id);
        if (!track) return;
        const edits = this.panel.editsFor(id);
        if (edits) {
            // Edits to Genre, Label or Year stay; a tags-only draft follows the row.
            const dirty = dirtyFields(editorModel(track), edits);
            if ([...dirty].some((f) => f !== 'tags' && f !== 'tagDraft')) return;
            this.panel.setEdits(id, null);
        }
        this.panel.open(track, null, { focus: false });
    }
}
