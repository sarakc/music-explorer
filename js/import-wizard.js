// The Import Wizard's sheet (Import Wizard spec, Part 5): one wide sheet on the Info
// sheet's surface, with the tabs Fields, Tags, Genres and Playlists (only with
// playlists). It shows a profile's result on the person's own tracks and hands back
// the profile and the playlist choices on Import. Everything it shows comes through a
// backend (js/import/wizard-backend.js), so the same sheet serves a visitor's map and
// the app. It is never drawn on a phone; its caller reads the file as proposed there.
import { escapeHtml as esc } from './html.js';
import { glyphSvg } from './kind-glyph.js';
import { parseProfile, serializeProfile, TARGETS } from './import/profile.js';
import { shapeKey, fieldsRead } from './import/kept-profile.js';
import { reservedChoice } from './import/kept-words.js';
import { IMPORT_STATES } from './import/import-error.js';

export const WIZARD_WORDS = Object.freeze({
  title: 'Import',
  tabs: Object.freeze({ fields: 'Fields', tags: 'Tags', genres: 'Genres', playlists: 'Playlists' }),
  import: 'Import', load: 'Load…', save: 'Save…', close: 'Close',
  check: 'check', none: 'None', differs: 'A track where this differs', notRead: 'Not read',
  noneOnTrack: '(none on this track)', usedOnce: 'Used once', leftOut: 'Left out', add: 'Add', source: 'source',
  keep: 'Keep', rename: 'Rename', otherValues: 'Other values', toTags: 'Tags', dropped: 'Dropped',
  otherShape: 'This profile is for a different kind of file.', discard: 'Discard the changes?',
  previous: 'Previous track', next: 'Next track', random: 'A random track', tracks: (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'track' : 'tracks'}`,
});

export const TARGET_NAMES = Object.freeze({
  title: 'Title', artist: 'Artist', album: 'Album', label: 'Label', genre: 'Genre', tags: 'Tags', year: 'Year', bpm: 'BPM',
  key: 'Key', added: 'Added', plays: 'Plays', lastPlayed: 'Last played', length: 'Length', path: 'Path', sourceId: 'Id',
});

const GENRE_READINGS = [
  { label: 'Genre: Subgenre', read: 'genre-subgenre', separator: ':' },
  { label: 'Genre - Subgenre', read: 'genre-subgenre', separator: ' - ' },
  { label: 'Genre / Subgenre', read: 'genre-subgenre', separator: ' / ' },
  { label: 'Genre > Subgenre', read: 'genre-subgenre', separator: ' > ' },
  { label: 'Two fields', read: 'two-fields' },
  { label: 'Flat', read: 'flat' },
  ...[';', ',', '/', '|'].map((s) => ({ label: `List ${s}`, read: 'list', separator: s })),
];
const DATE_READINGS = [['auto', 'Auto'], ['iso', 'ISO'], ['dmy', 'Day first'], ['mdy', 'Month first'], ['unix', 'Unix time']];
const LENGTH_READINGS = [['seconds', 'Seconds'], ['ms', 'Milliseconds'], ['m:ss', 'm:ss']];
const RESTATES = { tag: 'Tag', 'genre word': 'Genre', label: 'Label', artist: 'Artist', month: 'Added', bpm: 'BPM' };
const FORMAT_NAME = { rekordbox: 'Rekordbox', 'music-app': 'Music.app', csv: 'CSV' };

const clone = (v) => JSON.parse(JSON.stringify(v));
const pct = (share) => `${Math.round(share * 100)}%`;
const sepLabel = (seps) => seps.join(' ');

/** Tag readings offered for one source, the current one included. */
function tagReadings(src) {
  const out = [',', ';', '/', '|'].map((s) => ({ label: `List ${s}`, read: 'list', separators: [s] }));
  out.push({ label: 'List , ;', read: 'list', separators: [',', ';'] });
  out.push({ label: 'My Tags', read: 'my-tags' });
  out.push({ label: 'Outside My Tags ,', read: 'list-outside-my-tags', separators: [','] });
  out.push({ label: 'Hashtags', read: 'hashtags' });
  if (src && !out.some((o) => sameReading(o, src))) out.push({ label: `${src.read === 'list' ? 'List' : 'Outside My Tags'} ${sepLabel(src.separators ?? [])}`, read: src.read, separators: src.separators });
  return out;
}
const sameReading = (a, b) => a.read === b.read && JSON.stringify(a.separators ?? null) === JSON.stringify(b.separators ?? null);
const readingLabel = (src) => tagReadings(src).find((o) => sameReading(o, src))?.label ?? src.read;
/** A file name for a saved profile: its name without the characters a file name cannot hold. */
export const profileFileName = (profile) => `${String(profile?.name || 'profile').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'profile'}.unified-profile.json`;

/**
 * openImportWizard({ win, intro, backend, onImport(profile, choices), onCancel() }) =>
 *   { close(), root, profile, changed, ready }
 * `intro` is wizardIntro's. `download` and `pickFile` stand in for the page's in tests.
 */
export function openImportWizard({ win = globalThis.window, intro, backend, onImport = () => {}, onCancel = () => {},
  download = defaultDownload, pickFile = null } = {}) {
  const doc = win.document;
  const host = doc.createElement('div');
  host.className = 'iw-host';
  doc.body.appendChild(host);

  const start = clone(intro.profile);
  let profile = clone(intro.profile);
  const marks = { ...intro.marks };
  const guesses = clone(intro.tagSources ?? []);
  const guessTags = new Map(); // index in `guesses` → would-be tags
  let choices = { excludedPlaylistFolders: [], excludedPlaylists: [], includedPlaylists: [], ...clone(intro.choices ?? {}) };
  let tab = 'fields', index = 0, changed = false, closed = false;
  let sample = null, summary = null, lists = null, renaming = null, status = '';
  let version = 0;
  const fieldNames = intro.fields.map((f) => f.name);
  const share = new Map(intro.fields.map((f) => [f.name, f.filledShare]));
  const optionSets = new Map(); // data-k → the options a reading select offers

  host.innerHTML = `<div class="iw" role="dialog" aria-label="${esc(WIZARD_WORDS.title)}" data-wizard>
    <div class="iw-head">
      <h2 class="iw-title">${esc(WIZARD_WORDS.title)} · <span class="iw-file">${esc(intro.fileName)}</span> · ${esc(WIZARD_WORDS.tracks(intro.tracks))}</h2>
      <button type="button" class="iw-text-btn" data-iw-load>${WIZARD_WORDS.load}</button>
      <button type="button" class="iw-text-btn" data-iw-save>${WIZARD_WORDS.save}</button>
      <button type="button" class="iw-x" data-iw-close aria-label="${WIZARD_WORDS.close}" title="${WIZARD_WORDS.close}">✕</button>
      <input type="file" accept=".json,application/json" data-iw-file hidden>
    </div>
    <p class="iw-status" data-iw-status role="alert" hidden></p>
    <div class="iw-tabs" role="tablist" aria-label="${esc(WIZARD_WORDS.title)}" data-iw-tabs></div>
    <div class="iw-panel" role="tabpanel" data-iw-panel></div>
    <div class="iw-foot">
      <button type="button" class="iw-step" data-iw-step="-1" aria-label="${WIZARD_WORDS.previous}" title="${WIZARD_WORDS.previous} ([)">‹</button>
      <button type="button" class="iw-step" data-iw-step="1" aria-label="${WIZARD_WORDS.next}" title="${WIZARD_WORDS.next} (])">›</button>
      <button type="button" class="iw-step" data-iw-random aria-label="${WIZARD_WORDS.random}" title="${WIZARD_WORDS.random}">✦</button>
      <button type="button" class="iw-import" data-iw-import>${WIZARD_WORDS.import}</button>
    </div>
  </div>`;
  const $ = (sel) => host.querySelector(sel);
  const panel = $('[data-iw-panel]');

  const tabs = () => ['fields', 'tags', 'genres', ...(intro.hasPlaylists ? ['playlists'] : [])];

  // ---- state changes ----
  const undecided = () => (summary?.kept ?? intro.keptWords ?? []).filter((k) => !reservedChoice(profile.tagRules.reserved, k.word)).map((k) => k.word);
  const importable = () => Boolean(profile.targets.title?.from?.length && profile.targets.artist?.from?.length) && undecided().length === 0;

  function edit(fn, target = null) {
    fn(profile);
    changed = true;
    if (target) marks[target] = 'sure';
    refresh();
  }

  /** Ask the backend for what the open tab and the sample show, then draw. */
  async function refresh({ draw = true } = {}) {
    const mine = ++version;
    if (draw) render();
    const wants = [backend.sample(index, profile).then((s) => { if (mine === version) sample = s; })];
    // The summary also holds the kept words, which decide whether Import is open.
    wants.push(backend.summary(profile).then((s) => { if (mine === version) summary = s; }));
    if (tab === 'playlists') wants.push(backend.playlists(profile, choices).then((l) => { if (mine === version) lists = l; }));
    if (tab === 'tags') {
      guesses.forEach((g, i) => { if (!guessTags.has(i)) wants.push(backend.tagsOf(g).then((t) => { guessTags.set(i, t); })); });
    }
    try { await Promise.all(wants); } catch (err) { status = err?.message || String(err); }
    if (mine === version && !closed) render();
  }

  // ---- drawing ----
  function render() {
    if (closed) return;
    const active = doc.activeElement;
    const focusKey = active && host.contains(active) ? active.getAttribute('data-k') : null;
    $('[data-iw-tabs]').innerHTML = tabs().map((t) => `<button type="button" role="tab" id="iw-tab-${t}" data-k="tab:${t}" data-iw-tab="${t}" aria-selected="${t === tab}" tabindex="${t === tab ? 0 : -1}" aria-controls="iw-panel">${WIZARD_WORDS.tabs[t]}</button>`).join('');
    panel.id = 'iw-panel';
    panel.setAttribute('aria-labelledby', `iw-tab-${tab}`);
    optionSets.clear();
    panel.innerHTML = tab === 'fields' ? fieldsHtml() : tab === 'tags' ? tagsHtml() : tab === 'genres' ? genresHtml() : playlistsHtml();
    const st = $('[data-iw-status]');
    st.textContent = status; st.hidden = !status;
    $('[data-iw-import]').disabled = !importable();
    $('.iw').classList.toggle('is-busy', !sample);
    if (focusKey) host.querySelector(`[data-k="${CSS_ESCAPE(focusKey)}"]`)?.focus?.();
  }

  const dot = (target) => (marks[target] === 'guess' ? `<span class="iw-dot" title="${WIZARD_WORDS.check}" aria-label="${WIZARD_WORDS.check}" role="img">●</span>` : '<span class="iw-dot-gap"></span>');

  function sourceSelect(k, label, current, { none = true, differs = true } = {}) {
    const opts = fieldNames.map((f) => `<option value="${esc(f)}"${f === current ? ' selected' : ''}>${esc(f)} · ${pct(share.get(f) ?? 0)}</option>`);
    return `<select class="iw-sel" data-k="${esc(k)}" aria-label="${esc(label)}">`
      + (none ? `<option value=""${current ? '' : ' selected'}>${WIZARD_WORDS.none}</option>` : '')
      + opts.join('')
      + (differs ? `<option value="__differs">${WIZARD_WORDS.differs}</option>` : '')
      + '</select>';
  }

  function readingSelect(k, label, options, currentIndex) {
    optionSets.set(k, options);
    return `<select class="iw-sel iw-reading" data-k="${esc(k)}" aria-label="${esc(label)}">${options.map((o, i) => `<option value="${i}"${i === currentIndex ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
  }

  function genreReadingIndex(g) {
    if (!g) return -1;
    return GENRE_READINGS.findIndex((o) => o.read === g.read && (o.separator == null || o.separator === (g.separator ?? (g.read === 'list' ? ',' : ':'))));
  }

  const result = (view, extra = '') => {
    if (!view) return '<span class="iw-result"></span>';
    const shownText = view.differs && view.shown !== '' && view.written.trim() !== view.shown ? `${view.written.trim()} → ${view.shown}` : view.shown;
    return `<span class="iw-result" title="${esc(view.written)}">${esc(shownText)}${extra}</span>`;
  };

  function fieldsHtml() {
    const rows = [];
    const t = sample?.targets ?? {};
    for (const target of TARGETS) {
      const name = TARGET_NAMES[target];
      if (target === 'tags') {
        const sources = profile.targets.tags ?? [];
        sources.forEach((src, i) => {
          const opts = tagReadings(src);
          const view = sample?.tagSources?.[i];
          const tags = view ? (view.tags.length ? view.tags.join(' · ') : WIZARD_WORDS.noneOnTrack) : '';
          rows.push(`<div class="iw-row" data-target="tags"><span class="iw-name">${i === 0 ? name : ''}</span>${i === 0 ? dot('tags') : '<span class="iw-dot-gap"></span>'}`
            + sourceSelect(`tsrc:${i}`, `${name} source ${i + 1}`, src.from)
            + readingSelect(`tread:${i}`, `${name} reading ${i + 1}`, opts, opts.findIndex((o) => sameReading(o, src)))
            + `<span class="iw-result${view && !view.tags.length ? ' is-faint' : ''}" title="${esc(view?.written ?? '')}">${esc(tags)}</span></div>`);
        });
        rows.push(`<div class="iw-row" data-target="tags"><span class="iw-name">${sources.length ? '' : name}</span>${sources.length ? '<span class="iw-dot-gap"></span>' : dot('tags')}<button type="button" class="iw-add" data-k="tadd" data-iw-tag-add aria-label="Add a ${name.toLowerCase()} source" title="Add a ${name.toLowerCase()} source">＋</button></div>`);
        continue;
      }
      const spec = profile.targets[target];
      let reading = '';
      if (target === 'genre' && spec) {
        reading = readingSelect('read:genre', `${name} reading`, GENRE_READINGS, genreReadingIndex(spec));
        if (spec.read === 'two-fields') reading += sourceSelect('sub:genre', 'Subgenre source', spec.sub?.[0] ?? '', { none: false, differs: false });
      } else if ((target === 'added' || target === 'lastPlayed') && spec) {
        const opts = DATE_READINGS.map(([read, label]) => ({ read, label }));
        reading = readingSelect(`read:${target}`, `${name} reading`, opts, opts.findIndex((o) => o.read === (spec.read ?? 'auto')));
      } else if (target === 'length' && spec) {
        const opts = LENGTH_READINGS.map(([read, label]) => ({ read, label }));
        reading = readingSelect(`read:${target}`, `${name} reading`, opts, opts.findIndex((o) => o.read === (spec.read ?? 'seconds')));
      }
      let extra = '';
      if (target === 'genre' && t.genre?.rest?.length) extra = ` <span class="iw-rest${t.genre.restTo === 'drop' ? ' is-dropped' : ''}">· ${esc(t.genre.rest.join(' · '))}${t.genre.restTo === 'drop' ? '' : ' → tag'}</span>`;
      rows.push(`<div class="iw-row" data-target="${target}"><span class="iw-name">${name}</span>${dot(target)}`
        + sourceSelect(`src:${target}`, `${name} source`, spec?.from?.[0] ?? '')
        + `<span class="iw-reading-cell">${reading}</span>${result(spec ? t[target] : null, extra)}</div>`);
    }
    // Not read: every filled field that feeds nothing, each offering the targets it could feed.
    const read = fieldsRead(profile);
    const unread = intro.fields.filter((f) => !read.has(f.name) && f.name !== intro.playlistField && f.filledShare >= intro.notReadMin);
    if (unread.length) {
      rows.push(`<div class="iw-row iw-notread"><span class="iw-name">${WIZARD_WORDS.notRead}</span>${unread.some((f) => intro.gained?.includes(f.name)) ? `<span class="iw-dot" title="${WIZARD_WORDS.check}" aria-label="${WIZARD_WORDS.check}" role="img">●</span>` : '<span class="iw-dot-gap"></span>'}<span class="iw-unread">`
        + unread.map((f) => `<select class="iw-sel iw-unread-field" data-k="nr:${esc(f.name)}" aria-label="${esc(f.name)} ${pct(f.filledShare)}"><option value="" selected>${esc(f.name)} ${pct(f.filledShare)}</option>`
          + TARGETS.map((x) => `<option value="${x}">${TARGET_NAMES[x]}</option>`).join('') + '</select>').join('<span class="iw-sep">·</span>')
        + '</span></div>');
    }
    return `<div class="iw-fields">${rows.join('')}</div>`;
  }

  function tagItem(tag, { faded = false } = {}) {
    if (renaming === tag.name) {
      return `<span class="tg"><input class="iw-rename" data-k="rename" data-iw-rename="${esc(tag.name)}" value="${esc(tag.name)}" aria-label="Rename ${esc(tag.name)}" spellcheck="false"></span>`;
    }
    return `<span class="tg${faded ? ' is-proposed' : ''}"><button type="button" class="ik-name" data-k="tag:${esc(tag.name)}"${faded ? '' : ` data-iw-tag="${esc(tag.name)}" title="${esc(WIZARD_WORDS.rename)}"`}>${glyphSvg('tag', { proposed: faded })}<span class="tx">${esc(tag.name)}</span></button>`
      + `<span class="iw-n">${tag.count.toLocaleString('en-US')}</span>`
      + (faded ? '' : `<button type="button" class="tg-x" data-iw-drop="${esc(tag.name)}" aria-label="Drop ${esc(tag.name)}">×</button>`) + '</span>';
  }

  function tagsHtml() {
    const sources = (profile.targets.tags ?? []).map((src, i) => {
      const opts = tagReadings(src);
      return `<span class="iw-chip">${esc(src.from)} · ${readingSelect(`tread:${i}`, `${src.from} reading`, opts, opts.findIndex((o) => sameReading(o, src)))}`
        + `<button type="button" class="tg-x" data-iw-tag-remove="${i}" aria-label="Remove ${esc(src.from)}">×</button></span>`;
    });
    const guessed = guesses.map((g, i) => `<span class="iw-chip is-guess"><span class="iw-dot" title="${WIZARD_WORDS.check}" aria-label="${WIZARD_WORDS.check}" role="img">●</span>${esc(g.from)} · ${esc(readingLabel(g))}`
      + `<button type="button" class="iw-text-btn" data-k="gadd:${i}" data-iw-guess-add="${i}">${WIZARD_WORDS.add}</button></span>`
      + `<span class="tags-ctl iw-would">${(guessTags.get(i) ?? []).map((t) => tagItem(t, { faded: true })).join('')}</span>`);
    const s = summary;
    const many = s ? s.tags.filter((t) => t.count > 1) : [], once = s ? s.tags.filter((t) => t.count === 1) : [];
    const dropped = (profile.tagRules.drop ?? []).map((name) => `<span class="tg is-dropped"><button type="button" class="ik-name" data-k="undrop:${esc(name)}" data-iw-undrop="${esc(name)}" aria-label="Restore ${esc(name)}">${glyphSvg('tag', { owned: false })}<span class="tx">${esc(name)}</span></button></span>`);
    const kept = (s?.kept ?? intro.keptWords ?? []).map((k) => {
      const choice = reservedChoice(profile.tagRules.reserved, k.word);
      const button = (c, word) => `<button type="button" class="iw-switch" data-k="kw:${esc(k.word)}:${c}" data-iw-kept="${esc(k.word)}" data-choice="${c}" aria-pressed="${choice === c}">${choice ? '' : c === 'rename' ? `<span class="iw-dot" title="${WIZARD_WORDS.check}" aria-label="${WIZARD_WORDS.check}" role="img">●</span>` : ''}${word}</button>`;
      return `<div class="iw-kept"><span>${esc(k.word)} · ${WIZARD_WORDS.tracks(k.tracks)}</span><span role="group" aria-label="${esc(k.word)}">${button('keep', WIZARD_WORDS.keep)}${button('rename', WIZARD_WORDS.rename)}</span></div>`;
    });
    return `<div class="iw-tagtab">
      <div class="iw-sources">${sources.join('')}${guessed.join('')}<button type="button" class="iw-text-btn" data-k="tadd" data-iw-tag-add>＋ ${WIZARD_WORDS.source}</button></div>
      <div class="tags-ctl iw-tags">${many.map((t) => tagItem(t)).join('')}${dropped.join('')}</div>
      ${once.length ? `<details class="iw-fold"><summary>${WIZARD_WORDS.usedOnce} · ${once.length.toLocaleString('en-US')}</summary><div class="tags-ctl iw-tags">${once.map((t) => tagItem(t)).join('')}</div></details>` : ''}
      ${s?.leftOut?.length ? `<details class="iw-fold"><summary>${WIZARD_WORDS.leftOut} · ${s.leftOut.length.toLocaleString('en-US')}</summary><ul class="iw-leftout">${s.leftOut.map((p) => `<li><button type="button" class="iw-text-btn" data-iw-keep-part="${esc(p.value)}" title="${esc(WIZARD_WORDS.add)}">${esc(p.value)}</button><span class="iw-n">${p.count.toLocaleString('en-US')}</span></li>`).join('')}</ul></details>` : ''}
      ${kept.join('')}
    </div>`;
  }

  function genresHtml() {
    const g = profile.targets.genre;
    const head = `<div class="iw-row"><span class="iw-name">${TARGET_NAMES.genre}</span>${dot('genre')}${sourceSelect('src:genre', 'Genre source', g?.from?.[0] ?? '', { differs: false })}<span class="iw-reading-cell">${g ? readingSelect('read:genre', 'Genre reading', GENRE_READINGS, genreReadingIndex(g)) : ''}${g?.read === 'two-fields' ? sourceSelect('sub:genre', 'Subgenre source', g.sub?.[0] ?? '', { none: false, differs: false }) : ''}</span></div>`;
    const rest = g?.read === 'list' ? `<div class="iw-line">${WIZARD_WORDS.otherValues} <button type="button" class="iw-switch" data-k="rest:tags" data-iw-rest="tags" aria-pressed="${(g.rest ?? 'tags') === 'tags'}">${WIZARD_WORDS.toTags}</button><button type="button" class="iw-switch" data-k="rest:drop" data-iw-rest="drop" aria-pressed="${g.rest === 'drop'}">${WIZARD_WORDS.dropped}</button></div>` : '';
    const list = (summary?.genres ?? []).map((x) => `<li><span class="iw-g">${esc(x.name)}</span><span class="iw-n">${x.count.toLocaleString('en-US')}</span>${x.subs.length ? `<ul>${x.subs.map((s) => `<li><span class="iw-g">${esc(s.name)}</span><span class="iw-n">${s.count.toLocaleString('en-US')}</span></li>`).join('')}</ul>` : ''}</li>`);
    return `<div class="iw-genretab">${head}${rest}<ul class="iw-genres">${list.join('')}</ul></div>`;
  }

  function reason(n) {
    if (n.kind === 'folder' || n.on) return '';
    if (n.by === 'setting') return '';
    if (n.state === 'size') return n.size > n.max ? 'Too large' : 'Too small';
    if (n.state === 'month') return 'A month';
    if (n.state === 'restates') return `Restates ${RESTATES[n.detail.field] ?? n.detail.field}`;
    if (n.state === 'duplicate') return `Copy of ${n.detail.ofName}`;
    return '';
  }

  function playlistsHtml() {
    if (!lists) return '<div class="iw-lists"></div>';
    const byId = new Map(lists.map((n) => [n.id, n]));
    const depth = (n) => { let d = 0, p = n.parent; const seen = new Set(); while (p != null && byId.has(p) && !seen.has(p)) { seen.add(p); d++; p = byId.get(p).parent; } return d; };
    const offFolder = (n) => { let p = n.parent; const seen = new Set(); while (p != null && byId.has(p) && !seen.has(p)) { seen.add(p); if (!byId.get(p).on) return true; p = byId.get(p).parent; } return false; };
    return `<ul class="iw-lists">${lists.map((n) => {
      const off = !n.on || offFolder(n);
      const why = reason(n);
      return `<li style="--depth:${depth(n)}"><button type="button" class="iw-list${off ? ' is-off' : ''}${n.kind === 'folder' ? ' is-folder' : ''}" data-k="pl:${esc(n.id)}" data-iw-list="${esc(n.id)}" aria-pressed="${!off}">${esc(n.name || '—')}</button>`
        + `${n.kind === 'playlist' ? `<span class="iw-n">${n.size.toLocaleString('en-US')}</span>` : ''}${why ? `<span class="iw-why">${esc(why)}</span>` : ''}</li>`;
    }).join('')}</ul>`;
  }

  // ---- events ----
  const targetDefaults = (target, field) => {
    const t = { from: [field] };
    if (target === 'added' || target === 'lastPlayed') t.read = 'auto';
    if (target === 'length') t.read = 'seconds';
    if (target === 'genre') return { from: [field], read: 'flat' };
    return t;
  };

  async function jumpDiffers(target) {
    const at = await backend.differs(target, profile, index);
    if (at >= 0) { index = at; refresh(); } else render();
  }

  function onChange(e) {
    const el = e.target;
    const k = el.getAttribute?.('data-k') || '';
    const v = el.value;
    if (k.startsWith('src:')) {
      const target = k.slice(4);
      if (v === '__differs') { jumpDiffers(target); return; }
      edit((p) => {
        if (!v) { p.targets[target] = null; return; }
        const old = p.targets[target];
        if (target === 'genre' && old) p.targets.genre = { ...old, from: [v] };
        else p.targets[target] = old && old.read ? { ...old, from: [v] } : targetDefaults(target, v);
      }, target);
    } else if (k.startsWith('sub:')) {
      edit((p) => { p.targets.genre = { ...p.targets.genre, sub: [v] }; }, 'genre');
    } else if (k.startsWith('tsrc:')) {
      const i = Number(k.slice(5));
      if (v === '__differs') { jumpDiffers('tags'); return; }
      edit((p) => { if (!v) p.targets.tags.splice(i, 1); else p.targets.tags[i] = { ...p.targets.tags[i], from: v }; }, 'tags');
    } else if (k.startsWith('tread:')) {
      const i = Number(k.slice(6));
      const o = optionSets.get(k)?.[Number(v)];
      if (!o) return;
      edit((p) => { p.targets.tags[i] = { from: p.targets.tags[i].from, read: o.read, ...(o.separators ? { separators: [...o.separators] } : {}) }; }, 'tags');
    } else if (k.startsWith('read:')) {
      const target = k.slice(5);
      const o = optionSets.get(k)?.[Number(v)];
      if (!o) return;
      edit((p) => {
        const old = p.targets[target];
        if (target !== 'genre') { p.targets[target] = { ...old, read: o.read }; return; }
        const g = { from: old.from, read: o.read };
        if (o.separator != null) g.separator = o.separator;
        if (o.read === 'two-fields') g.sub = [old.sub?.[0] ?? intro.fields.find((f) => f.isText && !old.from.includes(f.name))?.name ?? old.from[0]];
        if (o.read === 'list') g.rest = old.rest ?? 'tags';
        p.targets.genre = g;
      }, target);
    } else if (k.startsWith('nr:')) {
      const field = k.slice(3);
      if (!v) return;
      edit((p) => {
        if (v === 'tags') p.targets.tags = [...(p.targets.tags ?? []), { from: field, read: 'list', separators: [','] }];
        else p.targets[v] = targetDefaults(v, field);
      }, v);
    }
  }

  function addTagSource() {
    const read = fieldsRead(profile);
    const f = intro.fields.find((x) => x.isText && !read.has(x.name) && x.name !== intro.playlistField && x.filledShare > 0) ?? intro.fields.find((x) => !read.has(x.name));
    if (!f) return;
    edit((p) => { p.targets.tags = [...(p.targets.tags ?? []), { from: f.name, read: 'list', separators: [','] }]; }, 'tags');
  }

  function originsOf(name) {
    return summary?.tags.find((t) => t.name.toLowerCase() === name.toLowerCase())?.from ?? [name.toLowerCase()];
  }

  function commitRename(from, to) {
    renaming = null;
    const next = String(to ?? '').trim();
    if (!next || next === from) { render(); return; }
    edit((p) => {
      for (const o of originsOf(from)) {
        for (const key of Object.keys(p.tagRules.rename)) if (key.toLowerCase() === o) delete p.tagRules.rename[key];
        if (next !== o) p.tagRules.rename[o] = next;
      }
    });
  }

  function onClick(e) {
    const el = e.target.closest?.('button, [data-iw-tab]');
    if (!el || !host.contains(el)) return;
    if (el.hasAttribute('data-iw-tab')) { setTab(el.getAttribute('data-iw-tab')); return; }
    if (el.hasAttribute('data-iw-close')) { cancel(); return; }
    if (el.hasAttribute('data-iw-import')) { if (importable()) finish(); return; }
    if (el.hasAttribute('data-iw-step')) { step(Number(el.getAttribute('data-iw-step'))); return; }
    if (el.hasAttribute('data-iw-random')) { index = Math.floor(Math.random() * Math.max(1, intro.tracks)); refresh(); return; }
    if (el.hasAttribute('data-iw-save')) { save(); return; }
    if (el.hasAttribute('data-iw-load')) { load(); return; }
    if (el.hasAttribute('data-iw-tag-add')) { addTagSource(); return; }
    if (el.hasAttribute('data-iw-tag-remove')) { const i = Number(el.getAttribute('data-iw-tag-remove')); edit((p) => { p.targets.tags.splice(i, 1); }, 'tags'); return; }
    if (el.hasAttribute('data-iw-guess-add')) {
      const i = Number(el.getAttribute('data-iw-guess-add'));
      const [g] = guesses.splice(i, 1);
      guessTags.clear();
      edit((p) => { p.targets.tags = [...(p.targets.tags ?? []), { from: g.from, read: g.read, ...(g.separators ? { separators: g.separators } : {}) }]; }, 'tags');
      return;
    }
    if (el.hasAttribute('data-iw-tag')) { renaming = el.getAttribute('data-iw-tag'); render(); host.querySelector('[data-iw-rename]')?.focus(); host.querySelector('[data-iw-rename]')?.select?.(); return; }
    if (el.hasAttribute('data-iw-drop')) {
      const name = el.getAttribute('data-iw-drop');
      edit((p) => { for (const o of originsOf(name)) if (!p.tagRules.drop.some((d) => d.toLowerCase() === o)) p.tagRules.drop.push(o === name.toLowerCase() ? name : o); });
      return;
    }
    if (el.hasAttribute('data-iw-undrop')) { const name = el.getAttribute('data-iw-undrop'); edit((p) => { p.tagRules.drop = p.tagRules.drop.filter((d) => d !== name); }); return; }
    if (el.hasAttribute('data-iw-keep-part')) { const part = el.getAttribute('data-iw-keep-part'); edit((p) => { p.tagRules.keep = [...(p.tagRules.keep ?? []), part]; }); return; }
    if (el.hasAttribute('data-iw-kept')) { const w = el.getAttribute('data-iw-kept'), c = el.getAttribute('data-choice'); edit((p) => { p.tagRules.reserved = { ...p.tagRules.reserved, [w]: c }; }); return; }
    if (el.hasAttribute('data-iw-rest')) { const r = el.getAttribute('data-iw-rest'); edit((p) => { p.targets.genre = { ...p.targets.genre, rest: r }; }, 'genre'); return; }
    if (el.hasAttribute('data-iw-list')) { toggleList(el.getAttribute('data-iw-list')); }
  }

  function toggleList(id) {
    const n = lists?.find((x) => x.id === id);
    if (!n) return;
    const without = (arr, v) => arr.filter((x) => x !== v);
    if (n.kind === 'folder') {
      choices.excludedPlaylistFolders = n.on ? [...without(choices.excludedPlaylistFolders, n.name), n.name] : without(choices.excludedPlaylistFolders, n.name);
    } else if (n.on) {
      if (choices.includedPlaylists.includes(n.locator)) choices.includedPlaylists = without(choices.includedPlaylists, n.locator);
      else choices.excludedPlaylists = [...choices.excludedPlaylists, n.locator];
    } else if (choices.excludedPlaylists.includes(n.locator)) choices.excludedPlaylists = without(choices.excludedPlaylists, n.locator);
    else choices.includedPlaylists = [...choices.includedPlaylists, n.locator];
    changed = true;
    refresh({ draw: false });
  }

  function setTab(next) {
    if (!tabs().includes(next)) return;
    tab = next;
    refresh();
    host.querySelector(`[data-iw-tab="${next}"]`)?.focus();
  }
  function step(by) { index = Math.max(0, index + by); if (intro.tracks) index %= intro.tracks; refresh(); }

  function onKeydown(e) {
    const t = e.target;
    if (t?.hasAttribute?.('data-iw-rename')) {
      if (e.key === 'Enter') { e.preventDefault(); commitRename(t.getAttribute('data-iw-rename'), t.value); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); renaming = null; render(); }
      return;
    }
    if (t?.getAttribute?.('role') === 'tab' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      const list = tabs(), at = list.indexOf(tab);
      e.preventDefault();
      setTab(list[(at + (e.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length]);
      return;
    }
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(t?.tagName ?? '');
    if (!typing && (e.key === '[' || e.key === ']')) { e.preventDefault(); step(e.key === ']' ? 1 : -1); return; }
    if (e.key === 'Escape' && t?.tagName !== 'SELECT') { e.preventDefault(); cancel(); }
  }

  // ---- Load, Save, Import, Cancel ----
  function currentProfile() {
    const p = clone(profile);
    if (JSON.stringify(p) !== JSON.stringify(start)) {
      if (p.id === 'unified') { p.id = `prf_${p.shape.fields}`; p.name = FORMAT_NAME[p.shape.kind] ?? p.name; }
      if (intro.from !== 'proposal') p.revision = start.revision + 1;
    }
    return p;
  }

  function save() {
    const p = currentProfile();
    try { download(win, profileFileName(p), serializeProfile(p)); status = ''; } catch (err) { status = err?.message || String(err); }
    render();
  }

  function apply(text) {
    try {
      const p = parseProfile(text);
      if (shapeKey(p.shape) !== shapeKey(intro.shape)) { status = WIZARD_WORDS.otherShape; render(); return; }
      status = '';
      profile = p;
      for (const t of Object.keys(marks)) if (marks[t] === 'guess') marks[t] = 'sure';
      changed = true;
      summary = null;
      refresh();
    } catch { status = IMPORT_STATES['bad-profile']; render(); }
  }

  function load() {
    if (pickFile) { Promise.resolve(pickFile()).then((text) => { if (text != null) apply(text); }); return; }
    const input = $('[data-iw-file]');
    input.value = '';
    input.click();
  }
  $('[data-iw-file]').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (file) apply(await file.text());
  });

  function finish() {
    const p = currentProfile();
    const c = clone(choices);
    close();
    onImport(p, c);
  }

  function cancel() {
    if (changed && !win.confirm?.(WIZARD_WORDS.discard)) return;
    close();
    onCancel();
  }

  function close() {
    if (closed) return;
    closed = true;
    host.remove();
  }

  host.addEventListener('change', onChange);
  host.addEventListener('click', onClick);
  host.addEventListener('keydown', onKeydown);
  host.addEventListener('focusout', (e) => {
    if (e.target?.hasAttribute?.('data-iw-rename') && renaming) commitRename(e.target.getAttribute('data-iw-rename'), e.target.value);
  });

  const ready = refresh();
  return {
    close, root: host, ready,
    get profile() { return currentProfile(); },
    get changed() { return changed; },
    get choices() { return clone(choices); },
    /** For tests: wait for the backend's answers to be drawn. */
    settle: () => refresh(),
  };
}

const CSS_ESCAPE = (s) => (globalThis.CSS?.escape ? globalThis.CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&'));

/** Saves `text` as a file named `name` through a link. */
function defaultDownload(win, name, text) {
  const doc = win.document;
  const url = win.URL.createObjectURL(new win.Blob([text], { type: 'application/json' }));
  const a = doc.createElement('a');
  a.href = url; a.download = name; a.hidden = true;
  doc.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => win.URL.revokeObjectURL(url), 0);
}
