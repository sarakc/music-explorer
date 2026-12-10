// The table's selection and Info: what is selected, the Info sheet and its Back, and the
// rows' marked state. Mixed into the app by app.js (mixin.js).
import { subjectToInfo } from '../page-info.js';
import { installInfoSheet } from '../info-sheet.js';
import { installInfoLine } from '../info-line.js';
import { installInfoBack, installPageLinks } from '../info-over.js';

export class SelectionPart {
    /** The focused row: the last clicked or arrowed-to when it is selected, else the last selected. */
    _focusedSelectedId() {
        const ids = [...this._selectedTrackIds].map(String);
        const at = this._lastRenderedOrdered?.[this._tableFocusIdx]?.id;
        return at != null && ids.includes(String(at)) ? String(at) : ids[ids.length - 1] || null;
    }

    /** Every selection change: Gigs gets the selection; Info, showing or closed only because it was empty, gets the focused track, or "Nothing selected". */
    /** Info as a sheet on a phone (info-sheet.js), with its line (info-line.js). A pull below the line takes Info away. */
    _installInfoSheet() {
        installInfoLine({ slot: this.rightSlot, panel: this.panel });
        return installInfoSheet({
            slot: this.rightSlot,
            onMap: () => Boolean(this._atlasView?._active),
            // Pulled away, Info no longer follows the music back in.
            onDismiss: () => { if (this.playerLinks) this.playerLinks.following = false; },
            onBack: () => this.back(),
        });
    }

    /** Back closes a raised Info: down to its line on the map, away elsewhere. */
    _installInfoBack() {
        installPageLinks(this);
        installInfoBack({
            slot: this.rightSlot, sheets: this.sheets,
            onMap: () => Boolean(this._atlasView?._active),
            onDismiss: () => { if (this.playerLinks) this.playerLinks.following = false; },
        });
    }

    _selectionToSlot() {
        const focusedId = this._focusedSelectedId();
        this.gigPanel?.setSelection([...this._selectedTrackIds], focusedId);
        // Content reopens a slot that closed because Info was empty, but never while a route opens.
        // (A phone's sheet is away until there is content, so there a route's own content brings its line.)
        const awaited = this.rightSlot?.awaitsInfo && (this.rightSlot.phone || !this.panel.arriving);
        if (this.rightSlot?.section !== 'collection' || !(this.rightSlot.shows('details') || awaited)) return;
        // No row focused on a page: Info shows the page's subject, until a row takes it.
        if (!focusedId && subjectToInfo(this)) { this._infoFocusedId = undefined; return; }
        // No row focused in the list Info's own Grid button opened: Info keeps its thing, until a row takes it.
        if (!focusedId && this.panel.held && this.panel.kind) { this.panel.settleHeld(); this._infoFocusedId = undefined; return; }
        // Info moves only when the focused row changes (or it is empty): an entity opened from the track stays.
        if (focusedId === this._infoFocusedId && this.panel.kind) {
            this._infoSelection = { ids: new Set(this._selectedTrackIds), idx: this._tableFocusIdx };
            this.panel.syncSelection();
            return;
        }
        // Unsaved edits on another track: "Discard changes?" first; declined keeps the previous focus.
        if (this._infoFocusedId && focusedId !== this._infoFocusedId && this.panel.hasEdits(this._infoFocusedId)) { this._leaveInfo(this._infoFocusedId); return; }
        this._infoFocusedId = focusedId;
        this._infoSelection = { ids: new Set(this._selectedTrackIds), idx: this._tableFocusIdx };
        if (!focusedId) { this.panel.clear(); return; }
        const track = (this._lastRenderedOrdered || []).find((t) => String(t.id) === focusedId);
        if (track) this.panel.open(track, null, { focus: false });
    }

    async _leaveInfo(fromId) {
        if (this._infoAsking) return;
        this._infoAsking = true;
        const ok = await this.panel.canLeave(fromId).finally(() => { this._infoAsking = false; });
        if (ok) { this._selectionToSlot(); return; }
        const prev = this._infoSelection;
        if (prev) { this._selectedTrackIds = new Set(prev.ids); this._tableFocusIdx = prev.idx; }
        if (!this._syncSelectionDom()) this._selectionToSlot();
        if (prev?.idx != null) this._vt?.focusRow?.(prev.idx);
    }

    /** Selection and focus changed outside a click (Info): mirror them into the drawn rows and the selection bar. */
    _syncSelectionDom() {
        this.gigPanel?.setSelection([...this._selectedTrackIds], this._focusedSelectedId());
        const wrapper = document.querySelector('.library-table-wrapper');
        if (!wrapper) return false;
        for (const row of wrapper.querySelectorAll('tbody tr.library-table-row')) {
            this._syncRowDomState(row, this._selectedTrackIds.has(row.dataset.trackId));
            row.tabIndex = Number(row.dataset.rowIdx) === this._tableFocusIdx ? 0 : -1;
        }
        if (this._vt) this._vt.focusIdx = this._tableFocusIdx;
        this._updateSelectionBar(wrapper);
        return true;
    }

    /** The Gigs tab's foot line: the tracks the filter matches, or null without a filter. */
    _filterResultTracks() {
        const args = this._headerArgs;
        if (!args) return null;
        const scoped = this.filterEngine.hasActiveFilters() || (args.view === 'collection' && (!!this._healthFilter || !!this._soundIssuesOnly));
        return scoped ? args.filtered || [] : null;
    }

    // Mirror a single row's selection state into the DOM.
    // Used by row-click, shift-click range, and cmd-A so the re-render path stays cheap.
    _syncRowDomState(row, selected) {
        row?.classList.toggle('row-selected', selected);
        const checkbox = row?.querySelector?.('[data-playlist-row-select]');
        if (checkbox) checkbox.checked = selected;
    }
}
