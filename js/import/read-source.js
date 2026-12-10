// One reader for a Rekordbox XML, a Music.app Library.xml or a CSV. It produces
// source records, not rows: `{ ref, values }`, each value the text as written, plus
// the playlist tree and the list of source fields. No value is interpreted here.
// The format comes from the content, never the file's name; XML is streamed through
// the visitor tokenizer, and a file that ends inside an element is cut short.
import { xmlEvents } from '../visitor/xml-events.js';
import { csvRecordsAndEnd } from './csv-records.js';
import { textOf } from './read-text.js';
import { chooseDelimiter, findHeaderRow } from './csv-shape.js';
import { readRekordbox } from './read-rekordbox.js';
import { readMusicApp } from './read-music-app.js';
import { ImportError } from './import-error.js';

const HEAD = 4096;

/**
 * 'rekordbox', 'music-app' or 'csv' from the start of the text: a `<DJ_PLAYLISTS`
 * element in the first 4 KB is Rekordbox, a `<plist` with a `Tracks` key is Music.app,
 * anything else is tried as CSV.
 */
export function detectFormat(head) {
  const start = String(head ?? '').replace(/^﻿/, '').slice(0, HEAD);
  if (/<DJ_PLAYLISTS[\s>]/.test(start)) return 'rekordbox';
  if (/<plist[\s>]/.test(start) && /<key>\s*Tracks\s*<\/key>/.test(start)) return 'music-app';
  return 'csv';
}

/** Passes events through, throwing 'cut-short' when the text ends with an element still open. */
async function* closed(events) {
  let depth = 0, seen = false;
  for await (const e of events) {
    if (e.type === 'open' && !e.selfClosing) { depth++; seen = true; } else if (e.type === 'close') depth--;
    yield e;
  }
  if (!seen || depth > 0) throw new ImportError('cut-short');
}

/** The CSV playlists column, matched without case: `;`-separated names, each a top-level playlist. */
const PLAYLISTS_COLUMN = 'playlists';

function readCsv(text, encoding) {
  if (/^\s*</.test(text)) throw new ImportError('not-a-library', 'This file is not a library this app reads.');
  const delimiter = chooseDelimiter(text);
  if (!delimiter) throw new ImportError('not-a-library', 'This file has no columns.');
  const { records: all, openQuote } = csvRecordsAndEnd(text, delimiter);
  if (openQuote) throw new ImportError('cut-short');
  const headerRow = findHeaderRow(all);
  if (headerRow === -1) throw new ImportError('not-a-library', 'This file has no header row.');
  const header = all[headerRow].map((h) => h.trim());
  const fields = [];
  const column = header.map((h, i) => {
    let name = h || `Column ${i + 1}`;
    for (let n = 2; fields.includes(name); n++) name = `${h || `Column ${i + 1}`} (${n})`;
    fields.push(name);
    return name;
  });
  const records = [];
  all.forEach((r, i) => {
    if (i <= headerRow || r.every((f) => !f.trim())) return;
    const values = {};
    column.forEach((name, c) => { values[name] = r[c] ?? ''; });
    records.push({ ref: String(i + 1), values });
  });
  const playlistField = fields.find((f) => f.toLowerCase() === PLAYLISTS_COLUMN) ?? null;
  const playlists = [];
  if (playlistField) {
    const byName = new Map();
    for (const rec of records) {
      for (const raw of String(rec.values[playlistField]).split(';')) {
        const name = raw.trim(), key = name.toLowerCase();
        if (!name) continue;
        if (!byName.has(key)) { byName.set(key, { id: `p${byName.size + 1}`, name, kind: 'playlist', parent: null, members: [] }); playlists.push(byName.get(key)); }
        const node = byName.get(key);
        if (node.members.at(-1) !== rec.ref) node.members.push(rec.ref);
      }
    }
  }
  return { format: 'csv', fields, records, playlists, playlistField, csv: { delimiter, encoding, headerRow } };
}

/**
 * readSource(input: Blob | ArrayBuffer | ArrayBufferView | string, { maxTracks, onProgress }) =>
 *   Promise<{ format: 'rekordbox' | 'music-app' | 'csv', fields: string[], records: { ref, values }[],
 *             playlists: { id, name, kind: 'folder' | 'playlist', parent, members: ref[] }[],
 *             playlistField: string | null, csv: { delimiter, encoding, headerRow } | null }>
 * Throws ImportError: 'not-a-library', 'no-tracks', 'too-large' (with `maxTracks`), 'cut-short', 'encoding'.
 */
export async function readSource(input, { maxTracks = Infinity, onProgress } = {}) {
  let out;
  try {
    const { encoding, chunks } = await textOf(input, { onProgress });
    const head = [];
    let headText = '', finished = false;
    while (headText.length < HEAD) {
      const next = await chunks.next();
      if (next.done) { finished = true; break; }
      head.push(next.value); headText += next.value;
    }
    async function* all() { yield* head; if (!finished) yield* chunks; }
    const format = detectFormat(headText);
    if (format === 'rekordbox') out = await readRekordbox(closed(xmlEvents(all())));
    else if (format === 'music-app') out = await readMusicApp(closed(xmlEvents(all())));
    else {
      let text = '';
      for await (const c of all()) text += c;
      out = readCsv(text, encoding);
    }
  } catch (e) {
    if (e instanceof ImportError) throw e;
    throw new ImportError('failed', e?.message || undefined);
  }
  if (!out.records.length) throw new ImportError('no-tracks');
  if (out.records.length > maxTracks) throw new ImportError('too-large', `${out.records.length} tracks; the most is ${maxTracks}.`);
  return { playlistField: null, csv: null, ...out };
}
