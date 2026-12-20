const BOOKS = [
  'Genesis','Exodus','Leviticus','Numbers','Deuteronomy','Joshua','Judges','Ruth',
  'Samuel','Kings','Chronicles','Ezra','Nehemiah','Esther','Job','Psalms?','Proverbs',
  'Ecclesiastes','Song of Solomon','Song of Songs','Isaiah','Jeremiah','Lamentations',
  'Ezekiel','Daniel','Hosea','Joel','Amos','Obadiah','Jonah','Micah','Nahum','Habakkuk',
  'Zephaniah','Haggai','Zechariah','Malachi','Matthew','Mark','Luke','John','Acts',
  'Romans','Corinthians','Galatians','Ephesians','Philippians','Colossians',
  'Thessalonians','Timothy','Titus','Philemon','Hebrews','James','Peter','Jude','Revelation',
];

// Optional leading 1/2/3, a book name, chapter, optional verse or verse range.
const REF_RE = new RegExp(
  '\\b((?:[1-3]\\s)?(?:' + BOOKS.join('|') + '))\\s+(\\d{1,3})(?::(\\d{1,3})(?:\\s?[\\u2013\\u2014-]\\s?(\\d{1,3}))?)?\\b',
  'gi'
);

function normalise(match) {
  return match.replace(/\s+/g, ' ').replace(/\s?[\u2014-]\s?/g, '\u2013').trim();
}

/** Find scripture references in free text, e.g. "Romans 5:1-5", "1 John 4:7". */
export function findScriptureRefs(text) {
  const found = new Map();
  for (const m of (text || '').matchAll(REF_RE)) {
    const ref = normalise(m[0]);
    found.set(ref.toLowerCase(), ref);
  }
  return [...found.values()];
}
