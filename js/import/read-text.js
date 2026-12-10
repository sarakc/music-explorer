// A library file's bytes as text. The encoding comes from a byte-order mark
// (UTF-8, UTF-16 in either order), else UTF-8. Decoding is strict: bytes that do
// not decode are a failure, never replacement characters. A binary file, and
// UTF-16 without its mark, are told apart from text by their NUL and control bytes.
import { ImportError } from './import-error.js';
import { SNIFF_BYTES, NUL_SHARE_UTF16, NUL_PARITY_UTF16, CONTROL_SHARE_BINARY } from './thresholds.js';

/** The encoding of a file from its first bytes; throws ImportError 'not-a-library' (binary) or 'encoding'. */
export function sniffEncoding(head) {
  const b = head instanceof Uint8Array ? head : new Uint8Array(head);
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return 'utf-8';
  if (b[0] === 0xff && b[1] === 0xfe) return 'utf-16le';
  if (b[0] === 0xfe && b[1] === 0xff) return 'utf-16be';
  const n = Math.min(b.length, SNIFF_BYTES);
  let nul = 0, even = 0, control = 0;
  for (let i = 0; i < n; i++) {
    const c = b[i];
    if (c === 0) { nul++; if (i % 2 === 0) even++; } else if (c < 0x20 && c !== 9 && c !== 10 && c !== 12 && c !== 13) control++;
  }
  if (n && nul / n >= NUL_SHARE_UTF16 && Math.max(even, nul - even) / nul >= NUL_PARITY_UTF16) {
    throw new ImportError('encoding', undefined, { details: 'UTF-16 without a byte-order mark' });
  }
  if (nul || (n && control / n > CONTROL_SHARE_BINARY)) throw new ImportError('not-a-library', 'This file is not text.');
  return 'utf-8';
}

const isBlob = (x) => x && typeof x.stream === 'function' && typeof x.slice === 'function' && typeof x.size === 'number';
const asBytes = (x) => (x instanceof Uint8Array ? x : ArrayBuffer.isView(x) ? new Uint8Array(x.buffer, x.byteOffset, x.byteLength) : new Uint8Array(x));

function decoderFor(encoding) {
  const decoder = new TextDecoder(encoding, { fatal: true });
  return (bytes, stream) => {
    try { return decoder.decode(bytes, { stream }); } catch { throw new ImportError('encoding'); }
  };
}

/**
 * textOf(input: Blob | ArrayBuffer | ArrayBufferView | string, { onProgress(bytesRead, size) }) =>
 *   { encoding, chunks: AsyncGenerator<string> }
 * A string is taken as already decoded (a leading U+FEFF is dropped). Throws ImportError as it reads.
 */
export async function textOf(input, { onProgress = () => {} } = {}) {
  if (typeof input === 'string') {
    return { encoding: 'utf-8', chunks: (async function* one() { yield input.replace(/^﻿/, ''); })() };
  }
  if (isBlob(input)) {
    const encoding = sniffEncoding(new Uint8Array(await input.slice(0, SNIFF_BYTES).arrayBuffer()));
    const decode = decoderFor(encoding);
    const total = input.size;
    async function* chunks() {
      const reader = input.stream().getReader();
      let done = 0;
      try {
        for (;;) {
          const { value, done: end } = await reader.read();
          if (end) break;
          done += value.byteLength;
          onProgress(done, total);
          const s = decode(value, true);
          if (s) yield s;
        }
      } finally { reader.releaseLock(); }
      const rest = decode(new Uint8Array(0), false);
      if (rest) yield rest;
    }
    return { encoding, chunks: chunks() };
  }
  if (input instanceof ArrayBuffer || ArrayBuffer.isView(input)) {
    const bytes = asBytes(input);
    const encoding = sniffEncoding(bytes.subarray(0, SNIFF_BYTES));
    const decode = decoderFor(encoding);
    async function* chunks() { onProgress(bytes.byteLength, bytes.byteLength); yield decode(bytes, false); }
    return { encoding, chunks: chunks() };
  }
  throw new ImportError('not-a-library', 'Nothing to read.');
}
