// Settings › Map sources (view and address `similarity`): what builds the map. Lists by folder,
// each list's name a switch (on counts); the most used tags, each a switch (off is left out);
// Artists; Engine, folded (minScore and Why); Status. Changes collect in one draft and Rebuild
// sends one PATCH /api/similarity/config, one full run. Weights, Prior and the caps are Tune's.
// Spec: docs/guide/tools-and-tagging.md.
import { escapeHtml as esc } from './html.js';
import { glyphSvg, itemColour } from './kind-glyph.js';
import { entityId } from './credits-graph.js';
import { AtlasData } from './graph/atlas-data.js';
import { FacetPicker } from './facet-picker.js';

const num = (x, d = 3) => (x == null ? '—' : Number(x).toFixed(d).replace(/\.?0+$/, '') || '0');
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const linesOf = (text) => String(text || '').split('\n').map((t) => t.trim()).filter(Boolean);

function detailText(detail) {
  if (!detail) return '';
  return Object.entries(detail).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`).join(' · ');
}

function statusText(status) {
  if (!status) return '';
  const r = status.lastRun;
  const last = !r ? 'No run yet' : r.error ? `Last run failed: ${r.error}`
    : `Last run ${new Date(r.finished_at).toLocaleString()} · ${r.entities} entities · ${r.pairs} pairs · ${Math.round((r.finished_at - r.started_at) / 1000)}s`;
  const progress = status.state === 'running' && status.progress?.total ? ` · ${status.progress.done} of ${status.progress.total}` : '';
  return [`${status.state}${progress}`, last, layoutText(status.layout)].filter(Boolean).join(' · ');
}

// How far the map's places are behind the scores; nothing when they are the last run's own.
function layoutText(l) {
  if (!l) return '';
  if (l.error) return `The last layout failed, so the map keeps its places: ${l.error}`;
  if (l.waiting) return 'A new layout is waiting for facts to finish loading';
  return l.runsSince ? `Map laid out ${new Date(l.at).toLocaleString()}, ${plural(l.runsSince, 'score update')} since` : '';
}

// A curation group's classifier state in words (honest similarity spec 1.4).
export function groupStateText(g, nameOf = (id) => id) {
  const d = g.detail || {};
  switch (g.state) {
    case 'counted': return ['counted', d.gig ? 'gig playlist' : d.automatic ? 'automatic' : '', d.by === 'setting' ? 'switched on' : ''].filter(Boolean).join(', ');
    case 'restates': return `restates ${d.field}: ${typeof d.value === 'number' ? `${Math.round(d.value)} BPM` : d.value}`;
    case 'folder': return d.by === 'setting' ? 'switched off' : 'folder excluded';
    case 'duplicate': return d.union != null ? `every track of ${d.union}` : `duplicate of ${nameOf(d.of)}`;
    case 'size': return (d.size ?? g.size) < 2 ? 'too small' : 'too big';
    default: return g.state;
  }
}
const GROUP_STATES = ['counted', 'gig', 'restates', 'folder', 'duplicate', 'size'];
const inState = (g, state) => (state === 'gig' ? Boolean(g.detail?.gig) : g.state === state);

/**
 * The one PATCH a Rebuild sends: the draft over the saved settings. `saved` is the merged config;
 * `draft` is { lists: Map(locator → on), tags: Map(tag → leftOut), never: string[]|null, minScore: number|null }.
 * A list switched on is in `includedPlaylists`, off in `excludedPlaylists`; the lists are sent whole.
 */
export function patchFrom(saved, draft) {
  const body = {};
  if (draft.lists.size) {
    const inc = new Set(saved.includedPlaylists || []), exc = new Set(saved.excludedPlaylists || []);
    for (const [loc, on] of draft.lists) { inc.delete(loc); exc.delete(loc); (on ? inc : exc).add(loc); }
    body.includedPlaylists = [...inc];
    body.excludedPlaylists = [...exc];
  }
  if (draft.tags.size) {
    const tags = new Set(saved.excludedTags || []);
    for (const [tag, out] of draft.tags) { if (out) tags.add(tag); else tags.delete(tag); }
    body.excludedTags = [...tags];
  }
  if (draft.never) body.neverSplitArtists = draft.never;
  if (draft.minScore != null) body.minScore = draft.minScore;
  return body;
}

/** How many changes the draft holds: each list and tag switched, the never-split list, minScore. */
export const draftChanges = (draft) => draft.lists.size + draft.tags.size + (draft.never ? 1 : 0) + (draft.minScore != null ? 1 : 0);

function historyText(h) {
  if (!h) return '';
  const last = h.at ? `${new Date(h.at).toLocaleDateString()} · ${h.sessions} sessions · ${h.matched} matched` : 'Not imported yet';
  return [last, h.error ? `Last import failed: ${h.error}` : '', h.disabled ? `Cannot run: ${h.disabled}` : ''].filter(Boolean).join(' · ');
}

export async function renderSimilarityTool(container, { fetchJson, poll = true } = {}) {
  const get = (path) => fetchJson(`/api/similarity/${path}`);
  const send = (path, method, body) => fetchJson(`/api/similarity/${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  let [cfg, status, stats, groupsOut, history, splits] = await Promise.all([get('config'), get('status'), get('stats').catch(() => ({ coverage: {}, topTags: [] })),
    get('groups').catch(() => ({ groups: [] })), fetchJson('/api/rekordbox-history/status').catch(() => null), get('splits').catch(() => null)]);
  const groups = groupsOut?.groups || [];
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const rbGroups = groups.filter((g) => g.origin === 'rekordbox');
  const atlas = new AtlasData({ fetchJson: async () => null }).atlas;
  const colourFor = (name) => (atlas ? itemColour(atlas, entityId('tag', name)) : null);

  const draft = { lists: new Map(), tags: new Map(), never: null, minScore: null };
  const open = new Set();      // folders unfolded
  let stateFilter = '';
  const savedTags = () => new Set(cfg.config.excludedTags || []);
  const listOn = (g) => (draft.lists.has(g.locator) ? draft.lists.get(g.locator) : g.state === 'counted');
  const tagOut = (name) => (draft.tags.has(name) ? draft.tags.get(name) : savedTags().has(name));

  const listHtml = (g) => {
    const on = listOn(g);
    const hidden = stateFilter && !inState(g, stateFilter);
    return `<div class="ms-list${hidden ? ' is-hidden' : ''}" data-group="${esc(g.id)}" data-state="${esc(g.state)}"${hidden ? ' hidden' : ''}>`
      + `<button type="button" class="ms-switch${on ? '' : ' is-off'}" data-list-switch="${esc(g.id)}" aria-pressed="${on}"${g.locator ? '' : ' disabled'}>${esc(g.name)}</button>`
      + `<span class="ms-state">${esc(groupStateText(g, (id) => groupName.get(id) ?? id))}</span><span class="ms-n">${g.size}</span></div>`;
  };
  const listsHtml = () => {
    if (!rbGroups.length) return '<p class="ms-empty">No lists</p>';
    const byFolder = new Map();
    for (const g of rbGroups) {
      const key = (g.folder || []).join(' › ');
      if (!byFolder.has(key)) byFolder.set(key, []);
      byFolder.get(key).push(g);
    }
    return [...byFolder].map(([folder, list]) => {
      if (!folder) return list.map(listHtml).join('');
      const unfolded = open.has(folder) || Boolean(stateFilter);
      const shown = list.filter((g) => !stateFilter || inState(g, stateFilter));
      if (stateFilter && !shown.length) return '';
      return `<div class="ms-folder" data-folder="${esc(folder)}"><button type="button" class="ms-folder-name" data-fold="${esc(folder)}" aria-expanded="${unfolded}">${unfolded ? '▾' : '▸'} ${esc(folder)} <span class="ms-n">${list.length}</span></button>`
        + (unfolded ? list.map(listHtml).join('') : '') + '</div>';
    }).join('');
  };
  const tagsHtml = () => (stats.topTags || []).map((t) => {
    const out = tagOut(t.name), c = colourFor(t.name);
    return `<button type="button" class="ms-switch ms-tag${out ? ' is-off' : ''}" data-tag-switch="${esc(t.name)}" aria-pressed="${!out}"${c?.fill ? ` style="--c:${esc(c.fill)}"` : ''} title="${t.tracks}">${glyphSvg('tag', { fill: c?.fill || null, soft: c?.soft || null })}<span class="tx">${esc(t.name)}</span></button>`;
  }).join('');
  const neverText = () => (draft.never || cfg.config.neverSplitArtists || []).join('\n');
  const minScore = () => (draft.minScore != null ? draft.minScore : cfg.config.minScore);

  container.innerHTML = `
    <div class="similarity-tool map-sources">
      <section data-groups><h3 class="ms-k">Lists</h3>
        ${rbGroups.length ? '<div class="ms-bar"><button type="button" class="filter-select facet-btn" data-filter-cat="ms-state" data-state-filter aria-haspopup="listbox" aria-expanded="false">State</button></div>' : ''}
        <div data-lists>${listsHtml()}</div>
        <p data-history class="ms-history">Rekordbox DJ history · <span data-history-text>${esc(historyText(history))}</span>
          <button type="button" class="ms-link" data-action="import-history">Import now</button></p>
      </section>
      <section><h3 class="ms-k">Tags left out</h3><div class="ms-tags" data-tags>${tagsHtml()}</div></section>
      <section data-artist-splits><h3 class="ms-k">Artists</h3>
        <p class="ms-sub">Never split</p>
        <textarea rows="4" data-setting="neverSplitArtists" aria-label="Never split">${esc(neverText())}</textarea>
        <p class="ms-sub">Newly split</p>
        <table class="similarity-table" data-newly-split><tbody>
          ${(splits?.newlySplit || []).map((x) => `<tr><td>${esc(x.credit)}</td> <td>→ ${esc(x.parts.join(' · '))}</td> <td class="muted">(${x.tracks})</td></tr>`).join('')}
        </tbody></table>
      </section>
      <details class="ms-engine"><summary class="ms-k">Engine</summary>
        <label class="ms-number">minScore <input type="number" step="0.01" min="0" data-setting="minScore" value="${esc(minScore())}"></label>
        <div class="similarity-why">
          <input type="search" list="similarityEntities" data-pick="a" placeholder="A" autocomplete="off">
          <input type="search" list="similarityEntities" data-pick="b" placeholder="B" autocomplete="off">
          <datalist id="similarityEntities"></datalist>
          <button type="button" class="ms-link" data-action="why">Why</button>
        </div>
        <div data-why-result></div>
      </details>
      <section><h3 class="ms-k">Status</h3><p data-status>${esc(statusText(status))}</p></section>
      <div class="ms-foot" data-ms-foot hidden><span data-ms-count></span> · <button type="button" class="ms-rebuild" data-action="rebuild">Rebuild</button><button type="button" class="ms-link" data-action="discard">Discard</button></div>
    </div>`;
  const $ = (sel) => container.querySelector(sel);
  const picked = { a: null, b: null };
  const options = new Map();

  const paintFoot = () => {
    const n = draftChanges(draft);
    const foot = $('[data-ms-foot]');
    foot.hidden = !n;
    $('[data-ms-count]').textContent = plural(n, 'change');
  };
  const paintLists = () => { $('[data-lists]').innerHTML = listsHtml(); paintFoot(); };
  const paintTags = () => { $('[data-tags]').innerHTML = tagsHtml(); paintFoot(); };

  const refreshStatus = async () => { status = await get('status'); const el = $('[data-status]'); if (el) el.textContent = statusText(status); return status; };
  let timer = null;
  // `onRun`: called once a run under `hash` is over, whatever is queued behind it.
  let onRun = null;
  const watch = (then = null, hash = null) => {
    if (then) onRun = { then, hash };
    if (!poll || timer) return;
    timer = setInterval(async () => {
      if (!container.isConnected) { clearInterval(timer); timer = null; return; }
      const s = await refreshStatus().catch(() => null);
      const ran = s && onRun && s.state !== 'running' && s.lastRun?.config_hash === onRun.hash;
      if (ran || s?.state === 'idle') { clearInterval(timer); timer = null; onRun?.then(); onRun = null; }
    }, 2000);
  };

  /** Rebuild: the draft as one PATCH, one full run; the page reads again when the run ends. */
  async function rebuild() {
    const body = patchFrom(cfg.config, draft);
    if (!Object.keys(body).length) return null;
    const out = await send('config', 'PATCH', body);
    if (out?.error) { $('[data-ms-count]').textContent = out.error; return out; }
    cfg = { ...cfg, config: out.config, overrides: out.overrides, configHash: out.configHash };
    discard();
    await refreshStatus();
    watch(() => renderSimilarityTool(container, { fetchJson, poll }), out.configHash);
    return out;
  }
  function discard() {
    draft.lists.clear(); draft.tags.clear(); draft.never = null; draft.minScore = null;
    const never = $('[data-setting="neverSplitArtists"]'), min = $('[data-setting="minScore"]');
    if (never) never.value = neverText();
    if (min) min.value = minScore();
    paintLists(); paintTags();
  }

  async function lookup(input) {
    const q = input.value.trim();
    if (q.length < 2) return;
    const hits = await get(`entities?q=${encodeURIComponent(q)}&limit=20`);
    for (const h of hits) options.set(`${h.name} (${h.type})`, h.id);
    $('#similarityEntities').innerHTML = hits.map((h) => `<option value="${esc(`${h.name} (${h.type})`)}"></option>`).join('');
  }
  const resolvePick = (input) => options.get(input.value) || (input.value.includes(':') ? input.value.trim() : null);

  async function why() {
    picked.a = resolvePick($('[data-pick="a"]')); picked.b = resolvePick($('[data-pick="b"]'));
    const out = $('[data-why-result]');
    if (!picked.a || !picked.b) { out.textContent = 'Pick two'; return; }
    const r = await get(`why?a=${encodeURIComponent(picked.a)}&b=${encodeURIComponent(picked.b)}`);
    if (!r?.breakdown) { out.textContent = r?.error || 'Not found'; return; }
    out.innerHTML = `<p>${esc(r.a.name)} · ${esc(r.b.name)}: <strong>${num(r.score)}</strong>${r.floor === 'curation' ? ', from the gig playlist they share' : ''}</p>
      <table class="similarity-table"><thead><tr><th>Signal</th><th>Weight</th><th>Covered</th><th>Score</th><th>Baseline</th><th>Lift</th><th>Detail</th></tr></thead><tbody>
      ${r.breakdown.map((x) => `<tr${x.covered ? '' : ' class="muted"'}><td>${esc(x.signal)}</td><td>${num(x.w, 2)}</td><td>${x.covered ? 'yes' : 'no'}</td><td>${x.covered ? num(x.s) : '—'}</td><td>${x.covered ? num(x.baseline) : '—'}</td><td>${x.covered ? num(x.lift) : '—'}</td><td>${esc(detailText(x.detail))}</td></tr>`).join('')}
      </tbody></table>`;
  }

  function filterGroups(want = '') { stateFilter = want; paintLists(); }
  let picker = null;
  function openStatePicker(button) {
    if (picker?.isOpen) { picker.close({ restoreFocus: true }); return; }
    const counts = new Map(GROUP_STATES.map((st) => [st, rbGroups.filter((g) => inState(g, st)).length]));
    const pick = (v) => {
      picker.close({ silent: true });
      filterGroups(v && v !== stateFilter ? v : '');
      const b = $('[data-state-filter]');
      if (b) { b.innerHTML = stateFilter ? `State <b>${esc(stateFilter)}</b>` : 'State'; b.classList.toggle('set', Boolean(stateFilter)); }
    };
    picker ||= new FacetPicker({ doc: container.ownerDocument, onToggle: (_, v) => pick(v), onOnly: (_, v) => pick(v), onClear: () => pick('') });
    picker.open(button, { cat: 'ms-state', label: 'State', values: GROUP_STATES.filter((st) => counts.get(st)), counts, active: stateFilter ? [stateFilter] : [] });
  }

  async function importHistory() {
    const el = $('[data-history-text]');
    if (el) el.textContent = 'Importing…';
    const out = await fetchJson('/api/rekordbox-history/import', { method: 'POST' }).catch((err) => ({ error: err.message }));
    history = out?.error && !out.at ? { ...(out.status || history || {}), error: out.error } : out;
    if (el) el.textContent = historyText(history);
    return history;
  }

  function switchList(id) {
    const g = rbGroups.find((x) => x.id === id);
    if (!g?.locator) return;
    const next = !listOn(g);
    if (next === (g.state === 'counted')) draft.lists.delete(g.locator); else draft.lists.set(g.locator, next);
    paintLists();
  }
  function switchTag(name) {
    const next = !tagOut(name);
    if (next === savedTags().has(name)) draft.tags.delete(name); else draft.tags.set(name, next);
    paintTags();
  }

  container.addEventListener('click', (e) => {
    const t = e.target;
    const list = t.closest?.('[data-list-switch]');
    if (list) return switchList(list.dataset.listSwitch);
    const tag = t.closest?.('[data-tag-switch]');
    if (tag) return switchTag(tag.dataset.tagSwitch);
    const fold = t.closest?.('[data-fold]');
    if (fold) { const f = fold.dataset.fold; if (open.has(f)) open.delete(f); else open.add(f); paintLists(); return; }
    if (t.closest?.('[data-state-filter]')) return openStatePicker(t.closest('[data-state-filter]'));
    const action = t.closest?.('[data-action]')?.dataset.action;
    if (action === 'import-history') importHistory();
    else if (action === 'why') why();
    else if (action === 'rebuild') rebuild();
    else if (action === 'discard') discard();
  });
  container.addEventListener('input', (e) => {
    const d = e.target.dataset || {};
    if (d.pick) { lookup(e.target); return; }
    if (d.setting === 'neverSplitArtists') {
      const next = linesOf(e.target.value);
      draft.never = sameList(next, cfg.config.neverSplitArtists || []) ? null : next;
      paintFoot();
    } else if (d.setting === 'minScore') {
      const v = Number(e.target.value);
      draft.minScore = e.target.value === '' || !Number.isFinite(v) || v === cfg.config.minScore ? null : v;
      paintFoot();
    }
  });
  if (status.state !== 'idle') watch();
  container.__similarity = { rebuild, discard, why, refreshStatus, filterGroups, importHistory, switchList, switchTag, draft };
}
