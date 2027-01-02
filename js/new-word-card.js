// Settings › Library › New: the one word in Comments that marks a track as New (setting
// `exploreme_tag`, POST /api/new-word). Blank, nothing is New and New shows nowhere. Drawn only
// where edits are allowed (not in the viewer or on the listening copy).
import { escapeHtml as esc } from './html.js';
import { canEdit, capabilitiesNow, setCapabilities } from './capabilities.js';

/** The card: one field and Save; '' where nothing may be changed. */
export function newWordCardHtml(caps = capabilitiesNow(), { editable = canEdit() } = {}) {
    if (!editable) return '';
    const word = caps?.words?.exploreme || '';
    return `
            <section class="settings-card" id="settingsNew" aria-labelledby="settingsNewTitle">
                <div class="settings-section-head"><h2 id="settingsNewTitle">New</h2></div>
                <form class="settings-folder-add settings-new-word" data-new-word-form>
                    <label class="settings-new-label" for="settingsNewWord">Word in Comments</label>
                    <input type="text" class="settings-input" id="settingsNewWord" data-new-word value="${esc(word)}" spellcheck="false" autocomplete="off">
                    <button type="submit" class="btn btn-sm">Save</button>
                    <span class="muted settings-status" data-new-word-status></span>
                </form>
            </section>`;
}

/** Saves the word (blank clears it): POST /api/new-word; the answer is the new capabilities. */
export async function saveNewWord(word, fetchImpl = (...a) => fetch(...a)) {
    const res = await fetchImpl('/api/new-word', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ word: String(word ?? '').trim() || null }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    return setCapabilities(body);
}

/** Save in the card: the word saved, the status says so; `onSaved()` follows (the page's tracks are New again). */
export function wireNewWordCard(root, { fetchImpl, notify, onSaved = () => {} } = {}) {
    root?.addEventListener('submit', async (e) => {
        const form = e.target?.closest?.('[data-new-word-form]');
        if (!form) return;
        e.preventDefault();
        const input = form.querySelector('[data-new-word]');
        const status = form.querySelector('[data-new-word-status]');
        try {
            const caps = await saveNewWord(input?.value, fetchImpl);
            if (input) input.value = caps?.words?.exploreme || '';
            if (status) status.textContent = 'Saved';
            onSaved();
        } catch (err) {
            notify?.(`Could not save the word: ${err.message}`, 'error');
        }
    });
}
