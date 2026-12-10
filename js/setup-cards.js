// Settings' setup switches, Folders and This Mac (any-library spec, Parts 4 to 6): the Inbox
// watcher in the Inbox card; Folders' Play from list, the folders Unified writes in and Tag
// writes; and what this Mac has. Each switch posts to /api/setup and the Play from list to
// /api/play-folders; the answer is the new capabilities, which setCapabilities passes to the page.
import { capabilitiesNow, setCapabilities } from './capabilities.js';
import { foldersLineHtml } from './inbox-card.js';
import { escapeHtml as esc } from './html.js';

const check = (key, label, { on = false, disabled = false, state = '' } = {}) => `
                <label class="settings-check"><input type="checkbox" data-setup="${key}"${on ? ' checked' : ''}${disabled ? ' disabled' : ''}><span>${esc(label)}${state ? ` <span class="muted">${esc(state)}</span>` : ''}</span></label>`;

const notFound = (names) => names.map((n) => `${n} not found`).join(' · ');

/** The Inbox card's switch, or the missing tools' names in its place; '' before an answer. */
export function inboxSetupHtml(caps = capabilitiesNow()) {
    const inbox = caps?.states?.inbox;
    if (!inbox) return '';
    if (inbox.missing?.length) return `<p class="settings-status" data-setup-missing>${esc(notFound(inbox.missing))}</p>`;
    if (inbox.envOff) return check('inboxWatch', 'Inbox watcher', { disabled: true, state: 'Off in .env' });
    return check('inboxWatch', 'Inbox watcher', { on: inbox.on });
}

// What keeps a play folder from being read (the server's playFolderProblem), in a word or two.
const PROBLEM = {
    empty: 'Empty', 'not-absolute': 'Not a full path', 'too-wide': 'Too wide', 'not-a-folder': 'Not a folder', missing: 'Not found',
};
export const problemWord = (problem) => PROBLEM[problem] || problem || '';

// The folders Unified writes in, from GET /api/ingest/paths (set in .env); null until read.
const WRITE_FOLDERS = [['inbox', 'Inbox'], ['library', 'Library'], ['lossless', 'Lossless']];
let writePaths = null;

/** Play from: each folder with its problem and ✕, then Add… and its typed path. */
function playFromHtml(folders = []) {
    const rows = folders.map(({ path, problem }) => `
                    <li class="settings-folder${problem ? ' is-unread' : ''}" data-play-folder="${esc(path)}"><span class="settings-folder-path">${esc(path)}</span>${problem ? `<span class="muted">${esc(problemWord(problem))}</span>` : ''}<button type="button" class="settings-folder-x" data-play-remove="${esc(path)}" aria-label="Remove" title="Remove">✕</button></li>`).join('');
    return `
                <h3 class="settings-subhead">Play from</h3>
                ${rows ? `<ul class="settings-folder-list" data-play-folders>${rows}
                </ul>` : ''}
                <form class="settings-folder-add" data-play-add-form hidden>
                    <input type="text" class="settings-input" data-play-add-input aria-label="Folder path" placeholder="Folder path" spellcheck="false" autocomplete="off">
                    <button type="submit" class="btn btn-sm">Add</button>
                    <span class="muted settings-status" data-play-add-problem></span>
                </form>
                <div class="settings-actions settings-folder-actions"><button type="button" class="btn btn-sm btn-secondary" data-play-add>Add…</button></div>`;
}

/** The three folders Unified writes in, each with its full path; '' until read. */
function writesToHtml(paths = writePaths) {
    const rows = WRITE_FOLDERS.filter(([key]) => paths?.[key]).map(([key, label]) => `
                    <li class="settings-folder"><span class="settings-folder-label">${label}</span><span class="settings-folder-path">${esc(paths[key])}</span></li>`).join('');
    if (!rows) return '';
    return `
                <h3 class="settings-subhead">Writes to <span class="settings-folders-info" title="Set in .env; restart with npm run app:restart.">ⓘ</span></h3>
                <ul class="settings-folder-list" data-write-folders>${rows}
                </ul>`;
}

/** Folders: Play from, the folders Unified writes in, and the Tag writes switch with its state. */
export function foldersCardHtml(caps = capabilitiesNow(), { paths = writePaths } = {}) {
    const writes = caps?.states?.tagWrites;
    if (!writes) return '';
    const mac = caps.mac || {};
    let row;
    if (writes.state === 'env-off') row = check('tagWrites', 'Tag writes', { disabled: true, state: 'Off in .env' });
    else if (writes.state === 'on' && !writes.on) row = check('tagWrites', 'Tag writes', { on: true, disabled: true, state: 'On in .env' });
    else {
        const missing = writes.state === 'no-python' ? notFound(mac.python ? ['mutagen'] : ['Python']) : '';
        row = check('tagWrites', 'Tag writes', { on: writes.on, state: missing });
    }
    return `
            <section class="settings-card" id="settingsFolders" aria-labelledby="settingsFoldersTitle">
                <div class="settings-section-head"><h2 id="settingsFoldersTitle">Folders</h2></div>${playFromHtml(caps.states.playFolders)}${writesToHtml(paths)}
                <div class="settings-checks" data-setup-folders>${row}</div>
            </section>`;
}

// What this Mac has, in the startup report's order, with the features that wait on each.
const MAC = [
    ['ffmpeg', 'ffmpeg', ['Inbox']],
    ['ffprobe', 'ffprobe', ['Inbox']],
    ['python', 'Python', ['Tag writes', 'DJ history']],
    ['mutagen', 'mutagen', ['Tag writes']],
    ['pyrekordbox', 'pyrekordbox', ['DJ history']],
    ['rekordbox', 'Rekordbox', ['Rekordbox', 'DJ history']],
];

/** This Mac: each tool found or not, and what waits on it; '' before an answer. */
export function thisMacCardHtml(mac = capabilitiesNow()?.mac) {
    if (!mac) return '';
    const rows = MAC.map(([key, name, features]) => `
                    <li class="settings-mac-row${mac[key] ? '' : ' is-missing'}" data-mac="${key}"><strong>${esc(name)}</strong><span>${mac[key] ? 'found' : 'not found'}</span><span class="muted">${esc(features.join(' · '))}</span></li>`).join('');
    return `
            <section class="settings-card" id="settingsMac" aria-labelledby="settingsMacTitle">
                <div class="settings-section-head"><h2 id="settingsMacTitle">This Mac</h2></div>
                <ul class="settings-mac">${rows}
                </ul>
            </section>`;
}

/** The folders line under the Inbox heading, read again after the watcher changes. */
async function refreshFoldersLine(root, fetchImpl) {
    const el = root.querySelector?.('#ingestFolders');
    if (!el) return;
    try {
        const [paths, inbox] = await Promise.all(['/api/ingest/paths', '/api/ingest/inbox'].map(async (url) => {
            const res = await fetchImpl(url);
            if (!res.ok) throw new Error(`${url} ${res.status}`);
            return res.json();
        }));
        const html = foldersLineHtml(paths, inbox?.watcher);
        if (html) { el.innerHTML = html; el.hidden = false; }
    } catch (_) { /* the line keeps what it had */ }
}

/** Paints the switches from the answer now. */
export function paintSetup(root, caps = capabilitiesNow()) {
    const inbox = root.querySelector?.('[data-setup-inbox]');
    if (inbox) inbox.innerHTML = inboxSetupHtml(caps);
    const folders = root.querySelector?.('#settingsFolders');
    if (folders) folders.outerHTML = foldersCardHtml(caps);
    const mac = root.querySelector?.('#settingsMac');
    if (mac) mac.outerHTML = thisMacCardHtml(caps?.mac);
}

/** Saves the whole Play from list: POST /api/play-folders. Returns null, or the refused answer's folders. */
export async function savePlayFolders(folders, fetchImpl = (...a) => fetch(...a)) {
    const res = await fetchImpl('/api/play-folders', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ folders }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.status === 400 && Array.isArray(body.folders)) return body.folders;
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    // `playback` follows the folders: the answer is the page's capabilities from here on.
    setCapabilities(body);
    return null;
}

/** Reads the folders Unified writes in once, and paints them into the Folders card. */
async function loadWritePaths(root, fetchImpl) {
    if (writePaths) return;
    try {
        const res = await fetchImpl('/api/ingest/paths');
        if (!res.ok) return;
        writePaths = await res.json();
        paintSetup(root);
    } catch (_) { /* the card shows Play from alone */ }
}

/**
 * Folders' Play from: Add… opens a typed path (Enter adds, Esc closes), ✕ takes a folder off.
 * Each saves the whole list; a refused path keeps the field open with its problem.
 */
export function wirePlayFolders(root, { fetchImpl = (...a) => fetch(...a), notify } = {}) {
    const saved = () => (capabilitiesNow()?.states?.playFolders || []).map((f) => f.path);
    const openAdd = (open) => {
        const form = root.querySelector?.('[data-play-add-form]');
        if (!form) return;
        form.hidden = !open;
        const actions = root.querySelector('[data-play-add]')?.closest('.settings-folder-actions');
        if (actions) actions.hidden = open;
        form.querySelector('[data-play-add-problem]').textContent = '';
        const input = form.querySelector('[data-play-add-input]');
        if (open) input?.focus?.(); else input.value = '';
    };
    // Saves the list; a refused one keeps the field open with the new folder's problem.
    const save = async (folders) => {
        let refused;
        try { refused = await savePlayFolders(folders, fetchImpl); } catch (err) {
            notify?.(`Could not save folders: ${err.message}`, 'error');
            return;
        }
        if (!refused) return paintSetup(root);
        const known = new Set(saved());
        const bad = refused.find((f) => f.problem && !known.has(f.path));
        const el = root.querySelector?.('[data-play-add-problem]');
        if (el) el.textContent = problemWord(bad?.problem);
    };
    root.addEventListener('click', (e) => {
        if (e.target?.closest?.('[data-play-add]')) return openAdd(true);
        const remove = e.target?.closest?.('[data-play-remove]');
        if (remove) save(saved().filter((p) => p !== remove.dataset.playRemove));
    });
    root.addEventListener('submit', (e) => {
        const form = e.target?.closest?.('[data-play-add-form]');
        if (!form) return;
        e.preventDefault();
        const typed = form.querySelector('[data-play-add-input]')?.value?.trim();
        if (!typed) return openAdd(false);
        save([...saved(), typed]);
    });
    root.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && e.target?.closest?.('[data-play-add-form]')) openAdd(false);
    });
    loadWritePaths(root, fetchImpl);
}

/** A switch's change: POST /api/setup, take its answer as the capabilities, paint again. */
export function wireSetupSwitches(root, { fetchImpl = (...a) => fetch(...a), notify } = {}) {
    root.addEventListener('change', async (e) => {
        const input = e.target?.closest?.('[data-setup]');
        if (!input) return;
        const key = input.dataset.setup;
        input.disabled = true;
        try {
            const res = await fetchImpl('/api/setup', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [key]: input.checked }),
            });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
            setCapabilities(body);
        } catch (err) {
            notify?.(`Could not save setting: ${err.message}`, 'error');
        }
        paintSetup(root);
        if (key === 'inboxWatch') refreshFoldersLine(root, fetchImpl);
    });
}
