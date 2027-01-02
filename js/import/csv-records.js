// CSV records per RFC 4180: quoted fields may hold the delimiter, line breaks and
// doubled quotes; CRLF or LF ends a record.

/** `openQuote` is true when the text ends inside a quoted field. */
export function csvRecordsAndEnd(text, delimiter = ',') {
  const records = [];
  let record = [], field = '', quoted = false, started = false;
  const endField = () => { record.push(field); field = ''; started = true; };
  const endRecord = () => { endField(); records.push(record); record = []; started = false; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delimiter) endField();
    else if (c === '\n') endRecord();
    else if (c === '\r') { if (text[i + 1] === '\n') i++; endRecord(); } else field += c;
  }
  const openQuote = quoted;
  if (field || started || quoted) endRecord();
  return { records, openQuote };
}

/** The records of `csvRecordsAndEnd`, comma-separated unless told otherwise. */
export const csvRecords = (text, delimiter = ',') => csvRecordsAndEnd(text, delimiter).records;
