// A library file that could not be read, by state. Each state is a failure: a file
// that ends early or does not decode is never reported as a shorter library.

export const IMPORT_STATES = {
  'not-a-library': 'This file is not a music library.',
  'no-tracks': 'No tracks with a title and an artist.',
  'too-large': 'This library is too large.',
  'cut-short': 'This file is cut short.',
  encoding: "This file's text encoding could not be read.",
  'bad-profile': 'This profile could not be read.',
  failed: 'This file could not be read.',
};

export class ImportError extends Error {
  /** `code` is a key of IMPORT_STATES; `message` defaults to that state's words. */
  constructor(code, message = IMPORT_STATES[code] ?? code, { details } = {}) {
    super(message);
    this.name = 'ImportError';
    this.code = code in IMPORT_STATES ? code : 'failed';
    if (details) this.details = details;
  }
}
