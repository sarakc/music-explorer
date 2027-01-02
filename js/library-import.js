// Settings › Other imports › Library file… (Import Wizard spec, Part 7; any-library spec,
// Part 6; the button is inbox-card.js's, and this module loads when it is first used): a Rekordbox XML, a Library.xml or a CSV, read in the page by the import reader.
// A first import of a shape opens the wizard; a re-import under the profile kept for its
// shape opens nothing unless a field or a reading changed. The rows mapLibrary makes go to
// one server call (POST /api/library-import), which checkpoints, writes them in one
// transaction, keeps the profile and proposes play folders for the paths found here.
import { escapeHtml as esc } from './html.js';
import { readSource } from './import/read-source.js';
import { measureSource } from './import/measure.js';
import { proposeProfile } from './import/propose.js';
import { mapLibrary } from './import/map-library.js';
import { shapeOf, validateProfile } from './import/profile.js';
import { keptChanges, keptRecord, shapeKey } from './import/kept-profile.js';
import { DEFAULT_KEPT_WORDS } from './import/kept-words.js';
import { createWizardModel } from './import/wizard-model.js';
import { localBackend, wizardIntro } from './import/wizard-backend.js';
import { IMPORT_STATES } from './import/import-error.js';
import { keptWordsWith } from './import/kept-words.js';
import { capabilitiesNow } from './capabilities.js';
import { savePlayFolders as savePlayList, paintSetup, problemWord as folderProblem } from './setup-cards.js';

const num = (n) => Number(n || 0).toLocaleString('en-US');
const LOSE_WHAT = {
    tags: 'a tag', genre: 'a genre', album: 'an album', label: 'a label', year: 'a year', bpm: 'a BPM', key: 'a key',
    added: 'a date added', plays: 'a play count', lastPlayed: 'a last played date', length: 'a length',
};

export const LIBRARY_WORDS = Object.freeze({
    reading: 'Reading…', importing: 'Importing…',
    imported: (n) => `Imported ${num(n)} ${n === 1 ? 'track' : 'tracks'}.`,
    leftOut: (n) => `${num(n)} ${n === 1 ? 'value' : 'values'} left out`,
    lose: (n, target) => `${num(n)} ${n === 1 ? 'track loses' : 'tracks lose'} ${LOSE_WHAT[target] ?? 'a value'}`,
    playFrom: 'Play from', allow: 'Allow', files: (n) => `${num(n)} ${n === 1 ? 'file' : 'files'}`,
});

const PLAYLIST_KEYS = ['excludedPlaylistFolders', 'excludedPlaylists', 'includedPlaylists'];

/** A Rekordbox playlist node's locator as the workspace writes it: its names from the top, as JSON. */
export function workspaceLocator(nodes) {
    const byId = new Map((nodes || []).map((n) => [n.id, n]));
    return (node) => {
        const names = [];
        for (let n = node; n; n = n.parent != null ? byId.get(n.parent) : null) names.unshift(n.name);
        return JSON.stringify(names);
    };
}

/**
 * readLibraryFile(file, { kept, keptWords }) =>
 *   { source, measures, proposal, record, changes, wizard }
 * `record` is the profile kept for the file's shape; `wizard` is true for a first import of
 * a shape and for one whose fields or readings changed. Throws ImportError.
 */
export async function readLibraryFile(file, { kept = [], keptWords = DEFAULT_KEPT_WORDS } = {}) {
    const source = await readSource(file);
    const measures = measureSource(source);
    const proposal = proposeProfile(source, { keptWords, measures });
    const key = shapeKey(shapeOf(source));
    const record = (kept || []).find((k) => k && shapeKey(k.profile?.shape) === key && !validateProfile(k.profile).length) ?? null;
    const changes = record ? keptChanges(record, source, measures) : null;
    return { source, measures, proposal, record, changes, wizard: !record || changes.any };
}

/** Lines that say how many rows a newer revision blanks a value of, or []. */
export const losingLines = (losing = {}) => Object.entries(losing).filter(([, n]) => n > 0).map(([t, n]) => LIBRARY_WORDS.lose(n, t));

const listsOf = (config) => Object.fromEntries(PLAYLIST_KEYS.map((k) => [k, [...(config?.[k] ?? [])]]));
const sameLists = (a, b) => PLAYLIST_KEYS.every((k) => JSON.stringify([...(a[k] ?? [])].sort()) === JSON.stringify([...(b[k] ?? [])].sort()));

async function jsonOf(res) {
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    return body;
}

/** The page's requests: GET and POST JSON over `fetchImpl`. */
export function libraryApi(fetchImpl = (...a) => fetch(...a)) {
    const send = (method) => (url, body) => fetchImpl(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(jsonOf);
    return { get: (url) => fetchImpl(url).then(jsonOf), post: send('POST'), patch: send('PATCH') };
}

/**
 * runLibraryImport(file, { win, api, keptWords, loadWizard, onStep }) =>
 *   { state: 'imported', result, report } | { state: 'cancelled' }
 * Throws with the message to show: an ImportError's state, or the server's. Nothing is written
 * unless the server's one call succeeds.
 */
export async function runLibraryImport(file, { win = globalThis.window, api = libraryApi(), keptWords = DEFAULT_KEPT_WORDS,
    loadWizard = () => import('./import-wizard.js'), onStep = () => {} } = {}) {
    onStep('reading');
    const { profiles } = await api.get('/api/library-import');
    let read;
    try { read = await readLibraryFile(file, { kept: profiles, keptWords }); } catch (err) {
        // An ImportError's message is its state's words, or what failed.
        throw new Error(err?.message || IMPORT_STATES[err?.code] || IMPORT_STATES.failed);
    }
    const { source, measures, proposal, record, changes } = read;
    const rekordbox = source.format === 'rekordbox';
    // Playlists come into the app through the workspace: only a Rekordbox file's choices reach the map's lists.
    const shown = rekordbox ? source : { ...source, playlists: [] };
    let profile = record?.profile ?? proposal.profile;
    let before = null, choices = null;
    if (read.wizard) {
        if (rekordbox && shown.playlists.length) {
            try { before = listsOf((await api.get('/api/similarity/config')).config); } catch { before = null; }
        }
        const intro = wizardIntro({
            fileName: file?.name ?? '', source: shown, measures, proposal, profile,
            from: record ? 'kept' : 'proposal', changes, choices: before ?? {},
        });
        const model = createWizardModel(shown, { keptWords, locator: workspaceLocator(shown.playlists) });
        const { openImportWizard } = await loadWizard();
        const picked = await new Promise((resolve) => {
            openImportWizard({
                win, intro, backend: localBackend(model),
                onImport: (p, c) => resolve({ profile: p, choices: c }),
                onCancel: () => resolve(null),
            });
        });
        if (!picked) return { state: 'cancelled' };
        ({ profile, choices } = picked);
    }

    const { rows, report } = mapLibrary(source, profile, { keptWords });
    const body = {
        file: { name: file?.name ?? '', size: Number(file?.size) || 0 },
        profile, kept: (({ filled, fits }) => ({ filled, fits }))(keptRecord(profile, measures)), rows, report,
    };
    // A newer revision may blank what it no longer reads: said before anything is written.
    if (record && profile.revision > record.profile.revision) {
        const lines = losingLines((await api.post('/api/library-import', { ...body, dryRun: true })).losing);
        if (lines.length && !win.confirm?.(lines.join('\n'))) return { state: 'cancelled' };
    }
    onStep('importing');
    const result = await api.post('/api/library-import', body);
    if (before && choices && !sameLists(before, choices)) {
        try { await api.patch('/api/similarity/config', listsOf(choices)); } catch (err) { console.warn('[library import] playlist choices not saved', err); }
    }
    return { state: 'imported', result, report };
}

/** The card after an import: Imported N tracks., the values left out as a link to their list, and the play folders found. */
export function importedHtml(result, report) {
    const leftOut = report?.leftOut ?? [];
    const folders = result?.playFolders ?? [];
    const list = leftOut.length ? `<ul class="library-left-out" data-library-left-out-list hidden>${leftOut.map((x) => `<li><span>${esc(x.value)}</span> <span class="muted">${num(x.count)}</span></li>`).join('')}</ul>` : '';
    const play = folders.length ? `<div class="library-play" data-library-play>
        <h3 class="settings-subhead">${LIBRARY_WORDS.playFrom}</h3>
        <ul class="settings-folder-list">${folders.map((f) => `<li class="settings-folder"><label><input type="checkbox" data-library-folder="${esc(f.folder)}"> <span class="settings-folder-path">${esc(f.folder)}</span></label><span class="muted">${LIBRARY_WORDS.files(f.files)}</span></li>`).join('')}</ul>
        <div class="settings-actions"><button type="button" class="btn btn-sm btn-secondary" data-library-allow>${LIBRARY_WORDS.allow}</button><span class="muted settings-status" data-library-allow-problem></span></div>
    </div>` : '';
    const link = leftOut.length ? ` <button type="button" class="btn-link" data-library-left-out aria-expanded="false">${LIBRARY_WORDS.leftOut(leftOut.length)}</button>` : '';
    return { status: `${LIBRARY_WORDS.imported(result?.imported ?? 0)}${link}`, more: `${list}${play}` };
}

/** The kept words: Unified's, and the install's own Exploreme word. */
const installKeptWords = () => keptWordsWith(capabilitiesNow()?.words?.exploreme);
/** The saved Play from list. */
const savedPlayFolders = () => (capabilitiesNow()?.states?.playFolders || []).map((f) => f.path);

/**
 * Wires Library file… in `root` (the Other imports card): the picker, the result line, the
 * left-out list and Allow. `savePlayFolders(list)` saves the whole Play from list (null when
 * saved, else the refused folders) and paints Settings › Folders; `onImported()` follows a
 * written import.
 */
export function wireLibraryImport(root, { win = globalThis.window, api = libraryApi(), keptWords = installKeptWords,
    playFolders = savedPlayFolders, onImported = () => {}, loadWizard, problemWord = folderProblem,
    savePlayFolders = async (list) => { const refused = await savePlayList(list); if (!refused) paintSetup(win.document); return refused; } } = {}) {
    const $ = (sel) => root.querySelector?.(sel);
    const status = () => $('[data-library-status]');
    const more = () => $('[data-library-more]');
    const show = (text, { error = false, html = false } = {}) => {
        const el = status();
        if (!el) return;
        if (html) el.innerHTML = text; else el.textContent = text;
        el.className = `import-status${error ? ' error' : ''}`;
    };
    let running = false;
    const pick = () => { if (!running) $('#libraryFileInput')?.click(); };
    $('#libraryFilePickBtn')?.addEventListener('click', pick);
    $('#libraryFileInput')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file || running) return;
        running = true;
        const button = $('#libraryFilePickBtn');
        if (button) button.disabled = true;
        if (more()) more().innerHTML = '';
        try {
            const out = await runLibraryImport(file, {
                win, api, keptWords: keptWords(), ...(loadWizard ? { loadWizard } : {}),
                onStep: (step) => show(step === 'reading' ? LIBRARY_WORDS.reading : LIBRARY_WORDS.importing),
            });
            if (out.state === 'cancelled') { show(''); return; }
            const { status: line, more: rest } = importedHtml(out.result, out.report);
            show(line, { html: true });
            if (more()) more().innerHTML = rest;
            onImported(out.result);
        } catch (err) {
            show(err?.message || String(err), { error: true });
        } finally {
            running = false;
            if (button) button.disabled = false;
        }
    });
    root.addEventListener?.('click', async (e) => {
        const link = e.target?.closest?.('[data-library-left-out]');
        if (link) {
            const list = $('[data-library-left-out-list]');
            if (list) { list.hidden = !list.hidden; link.setAttribute('aria-expanded', String(!list.hidden)); }
            return;
        }
        if (!e.target?.closest?.('[data-library-allow]') || !savePlayFolders) return;
        const ticked = [...(root.querySelectorAll?.('[data-library-folder]') ?? [])].filter((i) => i.checked).map((i) => i.dataset.libraryFolder);
        if (!ticked.length) return;
        const problem = $('[data-library-allow-problem]');
        try {
            const refused = await savePlayFolders([...new Set([...playFolders(), ...ticked])]);
            if (!refused) { $('[data-library-play]')?.remove(); return; }
            const bad = refused.find((f) => f.problem && ticked.includes(f.path));
            if (problem) problem.textContent = bad ? `${bad.path}: ${problemWord(bad.problem)}` : '';
        } catch (err) {
            if (problem) problem.textContent = err?.message || String(err);
        }
    });
}
