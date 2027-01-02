// Saved filters (crates) and pinned filters, and the rules context a filter is checked
// against. Mixed into the app by app.js (mixin.js).
import { stagedTrackCount } from '../tools-nav.js';
import { EntityRelations } from '../entity-relations.js';
import { STASH_TOKEN } from '../stash.js';
import { latestRecoverableBatch } from '../batch-confirm.js';
import { sectionOf } from '../sections.js';
import { sameFilter, scopeFor } from '../collection-header.js';
import { hasHeader, routeCarries } from '../header-profiles.js';
import { VIEWER } from '../viewer-profile.js';
import { fetchAhead } from '../boot-ahead.js';

export class SavedFiltersPart {
    // ── Smart Crates ──

    // Shared drift check: if the live filter state no longer matches the active crate,
    // stash it as _modifiedCrate so UI surfaces (header pill + sidebar) stay in sync.
    async _syncActiveCrateState() {
        if (!this.crateManager || !this._activeCrateId) return;
        const active = await this.crateManager.get(this._activeCrateId);
        if (!active) {
            this._activeCrateId = null;
            this._modifiedCrate = null;
            return;
        }
        if (!sameFilter(active.filterState, this.filterEngine.state)) {
            this._modifiedCrate = { id: active.id, name: active.name };
            this._activeCrateId = null;
        }
    }

    /** Refresh the saved filters behind the band's Saved row (and the
     *  line's name), then repaint the header. Kept under its old name: other
     *  modules call it after changing a crate. */
    async renderCratesSidebar() {
        if (!this.crateManager || VIEWER) return;
        const crates = await this.crateManager.list();
        // Drop the active highlight if the live filter no longer matches the
        // saved one; the line then shows its name marked modified.
        if (this._activeCrateId) {
            const active = crates.find((c) => c.id === this._activeCrateId);
            if (!active) {
                this._activeCrateId = null;
                this._modifiedCrate = null;
            } else if (!sameFilter(active.filterState, this.filterEngine.state)) {
                this._modifiedCrate = { id: active.id, name: active.name };
                this._activeCrateId = null;
            }
        }
        this._crates = crates;
        this._repaintCollectionHeader();
    }

    /** The saved filter in use (the band's lit chip, the line's name) is kept
     *  per scope. Collection and Charts share one. */
    _swapScopeCrate(from, to) {
        const group = (scope) => (scope === 'charts' ? 'collection' : scope || 'collection');
        if (group(from) === group(to)) return;
        this._scopeCrates ||= {};
        this._scopeCrates[group(from)] = { active: this._activeCrateId, modified: this._modifiedCrate };
        const kept = this._scopeCrates[group(to)];
        this._activeCrateId = kept?.active || null;
        this._modifiedCrate = kept?.modified || null;
    }

    /** Stashed is on while its `stash` tag is in the filter: clearing the filter,
     *  loading another one or removing the tag leaves it. */
    _stashedOnly() {
        if (!this._includeStashed) return false;
        if ((this.filterEngine?.state?.tags || []).some((t) => String(t).toLowerCase() === STASH_TOKEN)) return true;
        this._includeStashed = false;
        Promise.resolve(this.integrationManager?.database?.saveSetting?.('include_stashed', false)).catch(() => {});
        return false;
    }

    /** Activate a pinned built-in filter (Stashed). */
    async _loadPinnedFilter(id) {
        if (id !== 'stashed') return;
        this._activeCrateId = null;
        this._modifiedCrate = null;
        this.filterEngine.clearAll();
        const db = this.integrationManager?.database;
        // Only the stashed rows, while the `stash` tag stays in the filter.
        this._includeStashed = true;
        try { await db?.saveSetting('include_stashed', true); } catch (_) {}
        this.filterEngine.setFilter('tags', [STASH_TOKEN]);
        if (this._filterScopes) {
            this._filterScopes[this._route?.filterScope || 'collection'] = this._cloneFilterState(this.filterEngine.state);
        }
        this._activeFilterScope = this._route?.filterScope || 'collection';
        this.loadView(this._route?.filterScope ? this.currentView : 'collection');
    }

    // Data the rule compiler needs that a track row does not carry. Rebuilt
    // lazily; dropped on gig writes and when the sound-check payload reloads.
    async _ensureFilterContext() {
        if (this.__filterContext) return this.__filterContext;
        const db = this.integrationManager?.database;
        const connector = this.integrationManager?.discogsConnector;
        const relationsService = (db && connector ? new EntityRelations({ database: db, connector, queue: this.discogsQueue }) : null);
        const [membershipIndex, identities, relations] = await Promise.all([
            this._membershipIndex(),
            db?.getAllEntityIdentity ? db.getAllEntityIdentity().catch(() => []) : [],
            relationsService ? relationsService.relations().catch(() => []) : [],
        ]);
        await this._ensureSoundCheckData().catch(() => {});
        const credits = await this._creditsByRelease();
        this.__filterContext = { membershipIndex, identities, relations, soundStatusIndex: this._soundStatusIndex, credits };
        this.filterEngine.setContext(this.__filterContext);
        return this.__filterContext;
    }
    _dropFilterContext() { this.__filterContext = null; this.filterEngine.setContext({}); }
    async _creditsByRelease() {
        const db = this.integrationManager?.database;
        if (!db?.getAllCredits) return new Map();
        const rows = await db.getAllCredits().catch(() => []);
        return new Map((rows || []).map((row) => [String(row.id), row]));
    }
    // A saved:<crateId> link carries its rules in the crate, not the hash.
    async _resolveSavedRules() {
        const s = this.filterEngine.state;
        if (!s.savedRules || s.rules) return;
        const crate = this.crateManager ? await this.crateManager.get(s.savedRules).catch(() => null) : null;
        if (this.filterEngine.state !== s) return;
        if (crate?.filterState?.rules) {
            this.filterEngine.state = { ...this._cloneFilterState(crate.filterState), ids: s.ids, search: s.search || '', crateId: crate.id, savedRules: null };
        } else { s.invalidFilter = true; s.savedRules = null; }
    }
    // Before a rules-mode pass: resolve a saved link, then load the context.
    async _prepareRulesPass() {
        await this._resolveSavedRules();
        if (this.filterEngine.state.rules) await this._ensureFilterContext();
    }

    /** Tools' count (tracks with staged changes) and Write (_paintWrite); best-effort. */
    async _refreshStaged() {
        if (VIEWER) return;
        try {
            const [diffs, batches] = await Promise.all([
                this.integrationManager.database.listPendingTagDiffs(),
                fetchAhead('/api/tags/batch').then((r) => r.json()).catch(() => ({})),
            ]);
            const staged = stagedTrackCount(diffs);
            this._stagedState = { staged, recoverable: staged ? null : latestRecoverableBatch(batches.batches || []) };
            this._setNavCount('staged', staged);
            this._paintWrite();
        } catch (_) { /* count best-effort */ }
    }

    // In-app modal rather than the native prompt(): native dialogs are
    // suppressed (returning null with no feedback) inside embedded webviews
    // and by some browser settings, which read as "the click did nothing".
    async _onSaveCrate() {
        const { ids, crateId, savedRules, ...crateState } = this.filterEngine.state;
        let crate;
        const name = await this._openGigFieldModal({
            title: 'Save filter',
            onSubmit: async value => { crate = await this.crateManager.save(value, crateState); },
            label: 'Filter name',
            submitLabel: 'Save filter',
        });
        if (name == null) return;
        const trimmed = name.trim();
        if (!trimmed) return;
        this._rememberSavedFilter(crate.id);
        this.renderCratesSidebar();
        this.showNotification(`Saved filter: ${trimmed}`, 'success');
    }

    async _loadCrate(id) {
        const crate = await this.crateManager.get(id);
        if (!crate) return;
        this.filterEngine.state = this._cloneFilterState(crate.filterState);
        this.filterEngine.state.crateId = id;
        this._activeCrateId = id;
        this._modifiedCrate = null;
        this._healthFilter = null;
        // A saved filter applies where it is picked: any view whose route carries
        // the filter and draws the header. Anywhere else it opens Tracks.
        const here = hasHeader(this.currentView) && routeCarries({ view: this.currentView, tab: this._route?.tab }, 'routeFilter');
        const scope = here ? this._route?.filterScope || scopeFor(this.currentView) : 'collection';
        // Mirror the live-state into the scope cache so view switches don't wipe it.
        this._filterScopes[scope] = this._cloneFilterState(this.filterEngine.state);
        this._activeFilterScope = scope;
        this.loadView(here ? this.currentView : 'collection');
    }

    _openCrateMenu(id, anchorBtn) {
        document.querySelectorAll('.crate-menu').forEach((m) => m.remove());
        const menu = document.createElement('div');
        menu.className = 'crate-menu';
        menu.innerHTML = `
            <button data-act="rename">Rename</button>
            <button data-act="duplicate">Duplicate</button>
            <button data-act="update">Update to current filters</button>
            <button data-act="delete">Delete</button>
        `;
        // Fixed to the viewport, anchored under the chip.
        const r = anchorBtn.getBoundingClientRect();
        menu.style.top = `${Math.round(r.bottom + 2)}px`;
        menu.style.left = `${Math.round(r.left)}px`;
        document.body.appendChild(menu);

        const close = () => { menu.remove(); document.removeEventListener('click', onDocClick, true); this._closeCrateMenu = null; };
        this._closeCrateMenu = close;
        const onDocClick = (e) => { if (!menu.contains(e.target) && e.target !== anchorBtn) close(); };
        setTimeout(() => document.addEventListener('click', onDocClick, true), 0);

        menu.querySelectorAll('button').forEach((b) => {
            b.addEventListener('click', async (e) => {
                e.stopPropagation();
                const act = b.dataset.act;
                close();
                if (act === 'rename') await this._renameCrate(id);
                else if (act === 'duplicate') await this._duplicateCrate(id);
                else if (act === 'update') await this._updateCrate(id);
                else if (act === 'delete') await this._confirmDeleteCrate(id);
            });
        });
    }

    async _renameCrate(id) {
        const crate = await this.crateManager.get(id);
        if (!crate) return;
        const name = await this._openGigFieldModal({
            title: 'Rename filter',
            onSubmit: async value => {
                if (value !== crate.name && !await this.crateManager.rename(id, value)) throw new Error('Filter no longer exists.');
            },
            label: 'Filter name',
            value: crate.name || '',
            submitLabel: 'Rename',
        });
        if (name == null) return;
        const trimmed = name.trim();
        if (!trimmed || trimmed === crate.name) return;
        this.renderCratesSidebar();
        this.showNotification(`Renamed filter: ${trimmed}`, 'success');
    }

    async _duplicateCrate(id) {
        await this.crateManager.duplicate(id);
        this.renderCratesSidebar();
    }

    _rememberSavedFilter(id) {
        this.filterEngine.state.crateId = id;
        this._activeCrateId = id;
        this._modifiedCrate = null;
        this._syncRoute({}, { replace: true });
    }

    _forgetSavedFilter(id) {
        if (this._activeCrateId === id) this._activeCrateId = null;
        if (this._modifiedCrate?.id === id) this._modifiedCrate = null;
        for (const scope of Object.values(this._scopeCrates || {})) {
            if (scope.active === id) scope.active = null;
            if (scope.modified?.id === id) scope.modified = null;
        }
        for (const state of [this.filterEngine.state, ...Object.values(this._filterScopes || {})]) {
            if (state?.crateId === id) state.crateId = null;
        }
        this._syncRoute({}, { replace: true });
    }

    async _updateCrate(id) {
        const { ids: _sessionIds, ...crateState } = this.filterEngine.state;
        if (!await this.crateManager.update(id, crateState)) {
            this._forgetSavedFilter(id);
            this.renderCratesSidebar();
            this.showNotification('Filter no longer exists. Save current to keep your changes.', 'error');
            return;
        }
        this._rememberSavedFilter(id);
        this.renderCratesSidebar();
        this.showNotification('Filter updated', 'success');
    }

    async _confirmDeleteCrate(id) {
        const crate = await this.crateManager.get(id);
        if (!crate) return;
        const ok = await this._openGigConfirmModal({
            title: 'Delete filter',
            message: `Delete the saved filter "${crate.name}"? Your tracks are not affected.`,
            confirmLabel: 'Delete filter',
        });
        if (!ok) return;
        await this.crateManager.delete(id);
        this._forgetSavedFilter(id);
        this.renderCratesSidebar();
        this.showNotification(`Deleted filter: ${crate.name}`, 'info');
    }
}
