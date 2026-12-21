import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  LIMITS,
  hasXmlForbiddenChars,
  validateId,
  validateUrl,
  validateTitle,
  validateNote,
  normalizeTag,
  parseTags,
  validateTimestamp,
  deriveDataPath,
  matchesRecordPath,
  validateRecord,
  buildRecord,
} from '../extension/lib/schema.js';

const ID1 = '11111111-1111-4111-8111-11111111111a';
const ID2 = '22222222-2222-4222-9222-222222222222';
const TS1 = '2026-12-20T12:34:56.789Z';

function rawRecord(overrides = {}) {
  return {
    id: ID1,
    url: 'https://example.com/page',
    title: 'Example page',
    note: '',
    tags: ['reference'],
    created_at: TS1,
    updated_at: TS1,
    ...overrides,
  };
}

function expectOk(result) {
  assert.equal(result.ok, true, result.error);
  return result.value;
}

function expectError(result, pattern) {
  assert.equal(result.ok, false);
  assert.equal(typeof result.error, 'string');
  assert.match(result.error, pattern);
}

test('LIMITS exposes exact frozen contract limits', () => {
  assert.deepEqual(LIMITS, {
    maxUrlLength: 2048,
    maxTitleLength: 300,
    maxNoteLength: 2000,
    maxTags: 20,
    maxTagLength: 50,
    maxFileBytes: 65536,
  });
  assert.equal(Object.isFrozen(LIMITS), true);
});

test('validateUrl canonicalizes absolute http(s) URLs', () => {
  assert.equal(expectOk(validateUrl('https://example.com/page?x=1&y=2')), 'https://example.com/page?x=1&y=2');
  assert.equal(expectOk(validateUrl('HTTP://EXAMPLE.COM:80/a')), 'http://example.com/a');
  assert.equal(expectOk(validateUrl('https://example.com')), 'https://example.com/');
  assert.equal(expectOk(validateUrl('https://example.com:443/path')), 'https://example.com/path');
  assert.equal(expectOk(validateUrl('https://example.com/café')), 'https://example.com/caf%C3%A9');
});

test('validateUrl enforces the 2048 character canonical limit', () => {
  const prefix = 'https://example.com/';
  const atLimit = prefix + 'a'.repeat(LIMITS.maxUrlLength - prefix.length);
  assert.equal(atLimit.length, LIMITS.maxUrlLength);
  assert.equal(expectOk(validateUrl(atLimit)), atLimit);
  expectError(validateUrl(`${atLimit}a`), /2048|long/i);
});

test('validateUrl rejects unsafe schemes, credentials, and malformed input', () => {
  const invalid = [
    undefined,
    null,
    42,
    '',
    '   ',
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'about:blank',
    'ftp://example.com/file',
    '//example.com/page',
    '/relative/path',
    'http://',
    'https://user:pass@example.com/',
    'https://user@example.com/',
    'https://@example.com/',
    ' https://example.com/',
    'https://example.com/ ',
    'https://example.com/a b',
    'https://example.com/\n',
    'https://example.com/\u0000',
  ];
  for (const value of invalid) {
    const result = validateUrl(value);
    assert.equal(result.ok, false, `expected rejection for ${JSON.stringify(value)}`);
    assert.equal(typeof result.error, 'string');
  }
});

test('validateTitle accepts 1-300 Unicode code points on one line', () => {
  assert.equal(expectOk(validateTitle('Example page')), 'Example page');
  assert.equal(expectOk(validateTitle('A')), 'A');
  assert.equal(expectOk(validateTitle('a'.repeat(LIMITS.maxTitleLength))), 'a'.repeat(LIMITS.maxTitleLength));
  assert.equal(expectOk(validateTitle('🚀'.repeat(LIMITS.maxTitleLength))), '🚀'.repeat(LIMITS.maxTitleLength));
  assert.equal(expectOk(validateTitle('  padded title  ')), '  padded title  ');
});

test('validateTitle rejects empty, overlong, multiline, and control characters', () => {
  const invalid = [
    undefined,
    null,
    123,
    '',
    'a'.repeat(LIMITS.maxTitleLength + 1),
    '🚀'.repeat(LIMITS.maxTitleLength + 1),
    'line one\nline two',
    'line one\rline two',
    'tab\there',
    'nul\u0000here',
    'del\u007fhere',
    'c1\u0085here',
  ];
  for (const value of invalid) {
    const result = validateTitle(value);
    assert.equal(result.ok, false, `expected title rejection for ${JSON.stringify(value)}`);
  }
});

test('validateNote accepts empty, 2000 code points, tabs, and newlines', () => {
  assert.equal(expectOk(validateNote('')), '');
  assert.equal(expectOk(validateNote('line 1\n\tline 2\r\nline 3')), 'line 1\n\tline 2\r\nline 3');
  assert.equal(expectOk(validateNote('a'.repeat(LIMITS.maxNoteLength))), 'a'.repeat(LIMITS.maxNoteLength));
  assert.equal(expectOk(validateNote('🚀'.repeat(LIMITS.maxNoteLength))), '🚀'.repeat(LIMITS.maxNoteLength));
  assert.equal(expectOk(validateNote('Café 日本語 <tag> & "quote"')), 'Café 日本語 <tag> & "quote"');
});

test('validateNote rejects overlong values, non-strings, and XML 1.0 forbidden characters', () => {
  const invalid = [
    undefined,
    null,
    12,
    'a'.repeat(LIMITS.maxNoteLength + 1),
    '🚀'.repeat(LIMITS.maxNoteLength + 1),
    'bad\u0000char',
    'bad\u0008char',
    'bad\u000Bchar',
    'bad\u000Cchar',
    'bad\u001Fchar',
    'bad\uFFFEchar',
    'bad\uFFFFchar',
    'bad\uD800char',
  ];
  for (const value of invalid) {
    const result = validateNote(value);
    assert.equal(result.ok, false, `expected note rejection for ${JSON.stringify(value)}`);
  }
});

test('hasXmlForbiddenChars matches the XML 1.0 Char production', () => {
  for (const value of ['\u0000', '\u0008', '\u000B', '\u000C', '\u000E', '\u001F', '\uD800', '\uFFFE', '\uFFFF']) {
    assert.equal(hasXmlForbiddenChars(value), true, JSON.stringify(value));
  }
  for (const value of ['', 'plain', '\t', '\n', '\r', '\u0020', '\uFFFD', '🚀', '日本語']) {
    assert.equal(hasXmlForbiddenChars(value), false, JSON.stringify(value));
  }
});

test('normalizeTag trims, lowercases, and collapses internal whitespace', () => {
  assert.equal(expectOk(normalizeTag('  Web   Dev  ')), 'web dev');
  assert.equal(expectOk(normalizeTag('REFERENCE')), 'reference');
  assert.equal(expectOk(normalizeTag('a\u00A0\u00A0b')), 'a b');
  assert.equal(expectOk(normalizeTag('x'.repeat(LIMITS.maxTagLength))), 'x'.repeat(LIMITS.maxTagLength));
  assert.equal(expectOk(normalizeTag('🚀'.repeat(LIMITS.maxTagLength))), '🚀'.repeat(LIMITS.maxTagLength));
});

test('normalizeTag rejects empty, overlong, comma, control, XML-forbidden, and non-string input', () => {
  const invalid = [
    undefined,
    null,
    42,
    '',
    '   ',
    'a,b',
    'a\tb',
    'a\nb',
    'a\u0000b',
    'a\uFFFEb',
    'x'.repeat(LIMITS.maxTagLength + 1),
    '🚀'.repeat(LIMITS.maxTagLength + 1),
  ];
  for (const value of invalid) {
    const result = normalizeTag(value);
    assert.equal(result.ok, false, `expected tag rejection for ${JSON.stringify(value)}`);
  }
});

test('parseTags normalizes comma-separated input and deduplicates after normalization', () => {
  assert.deepEqual(expectOk(parseTags('  Web   Dev, Reference, web dev ,, ')), ['web dev', 'reference']);
  assert.deepEqual(expectOk(parseTags('')), []);
  assert.deepEqual(expectOk(parseTags(' , , ')), []);
  assert.deepEqual(expectOk(parseTags([])), []);
  assert.deepEqual(expectOk(parseTags(['Web', 'web', ' Reference '])), ['web', 'reference']);
  const twenty = Array.from({ length: LIMITS.maxTags }, (_, index) => `tag-${index}`);
  assert.deepEqual(expectOk(parseTags(twenty)), twenty);
  const repeated = Array.from({ length: 25 }, () => 'Same Tag');
  assert.deepEqual(expectOk(parseTags(repeated)), ['same tag']);
});

test('parseTags rejects invalid inputs and enforces per-tag and total limits', () => {
  const twentyOne = Array.from({ length: LIMITS.maxTags + 1 }, (_, index) => `tag-${index}`);
  assert.equal(parseTags(twentyOne).ok, false);
  assert.equal(parseTags(42).ok, false);
  assert.equal(parseTags(['ok', 7]).ok, false);
  assert.equal(parseTags(['a,b']).ok, false);
  assert.equal(parseTags(['a\tb']).ok, false);
  assert.equal(parseTags('x'.repeat(LIMITS.maxTagLength + 1)).ok, false);
  assert.equal(parseTags('ok, x' + 'y'.repeat(LIMITS.maxTagLength)).ok, false);
});

test('validateId requires lowercase UUID v4', () => {
  assert.equal(expectOk(validateId(ID1)), ID1);
  assert.equal(expectOk(validateId('11111111-1111-4111-a111-111111111111')), '11111111-1111-4111-a111-111111111111');
  assert.equal(validateId(crypto.randomUUID()).ok, true);

  const invalid = [
    undefined,
    null,
    42,
    '',
    ID1.toUpperCase(),
    '11111111-1111-1111-8111-111111111111',
    '11111111-1111-4111-c111-111111111111',
    '11111111-1111-4111-8111-11111111111',
    ' 11111111-1111-4111-8111-111111111111',
    '11111111-1111-4111-8111-111111111111 ',
  ];
  for (const value of invalid) {
    assert.equal(validateId(value).ok, false, `expected rejection for ${JSON.stringify(value)}`);
  }
});

test('validateTimestamp requires canonical UTC ISO 8601 with milliseconds', () => {
  for (const value of ['1970-01-01T00:00:00.000Z', TS1, '2024-02-29T00:00:00.000Z', '2025-12-31T23:59:59.999Z']) {
    assert.equal(expectOk(validateTimestamp(value)), value);
  }

  const invalid = [
    undefined,
    null,
    42,
    '',
    '2026-12-20T12:34:56Z',
    '2026-12-20T12:34:56.789+00:00',
    '2026-12-20 12:34:56.789Z',
    '2026-12-20t12:34:56.789z',
    '2026-02-30T00:00:00.000Z',
    '2026-02-29T00:00:00.000Z',
    '2026-13-01T00:00:00.000Z',
    '2026-12-20T24:00:00.000Z',
    '2026-12-20',
    '2026-12-20T12:34:56.789Z\n',
    ' 2026-12-20T12:34:56.789Z',
    '+010000-12-20T12:34:56.789Z',
  ];
  for (const value of invalid) {
    assert.equal(validateTimestamp(value).ok, false, `expected rejection for ${JSON.stringify(value)}`);
  }
});

test('deriveDataPath uses UTC year and month boundaries', () => {
  assert.equal(deriveDataPath(TS1, ID1), `2026/12/${ID1}.json`);
  assert.equal(deriveDataPath('2026-01-01T00:00:00.000Z', ID1), `2026/01/${ID1}.json`);
  assert.equal(deriveDataPath('2025-12-31T23:59:59.999Z', ID1), `2025/12/${ID1}.json`);
  assert.equal(deriveDataPath('2026-03-01T00:00:00.000Z', ID2), `2026/03/${ID2}.json`);
  assert.throws(() => deriveDataPath('not-a-date', ID1));
  assert.throws(() => deriveDataPath(TS1, ID1.toUpperCase()));
  assert.throws(() => deriveDataPath(TS1, 'bad-id'));
});

test('matchesRecordPath checks id and created_at path consistency', () => {
  assert.equal(matchesRecordPath(`2026/12/${ID1}.json`, TS1, ID1), true);
  assert.equal(matchesRecordPath(`2026/01/${ID1}.json`, '2026-01-01T00:00:00.000Z', ID1), true);
  assert.equal(matchesRecordPath(`2026/12/${ID1}.json`, '2026-11-30T23:59:59.999Z', ID1), false);
  assert.equal(matchesRecordPath(`2025/12/${ID1}.json`, '2026-01-01T00:00:00.000Z', ID1), false);
  assert.equal(matchesRecordPath(`2026/12/${ID2}.json`, TS1, ID1), false);
  assert.equal(matchesRecordPath(`2026/12/${ID1}.txt`, TS1, ID1), false);
  assert.equal(matchesRecordPath(`2026/13/${ID1}.json`, TS1, ID1), false);
  assert.equal(matchesRecordPath(`data/2026/12/${ID1}.json`, TS1, ID1), false);
  assert.equal(matchesRecordPath(`2026\\12\\${ID1}.json`, TS1, ID1), false);
  assert.equal(matchesRecordPath(null, TS1, ID1), false);
  assert.equal(matchesRecordPath(`2026/12/${ID1}.json`, 'bad-date', ID1), false);
  assert.equal(matchesRecordPath(`2026/12/${ID1}.json`, TS1, 'bad-id'), false);
});

test('validateRecord accepts a complete valid record and returns it', () => {
  const record = rawRecord({ note: '', tags: [] });
  const result = validateRecord(record);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, record);
});

test('validateRecord rejects non-object records and missing or unknown keys', () => {
  for (const value of [null, undefined, [], 'record', 42, true]) {
    const result = validateRecord(value);
    assert.equal(result.ok, false);
    assert.ok(Array.isArray(result.errors));
    assert.ok(result.errors.length > 0);
  }

  const missing = rawRecord();
  delete missing.note;
  delete missing.tags;
  const missingResult = validateRecord(missing);
  assert.equal(missingResult.ok, false);
  const missingText = missingResult.errors.join('\n');
  assert.match(missingText, /missing/i);
  assert.match(missingText, /note/);
  assert.match(missingText, /tags/);

  const unknownResult = validateRecord(rawRecord({ extra: 'nope' }));
  assert.equal(unknownResult.ok, false);
  const unknownText = unknownResult.errors.join('\n');
  assert.match(unknownText, /unknown/i);
  assert.match(unknownText, /extra/);
});

test('validateRecord collects errors for every invalid field at once', () => {
  const invalid = rawRecord({
    id: ID1.toUpperCase(),
    url: 'javascript:alert(1)',
    title: '',
    note: 'x'.repeat(LIMITS.maxNoteLength + 1),
    tags: ['Web', 'Web'],
    created_at: 'not-a-date',
    updated_at: '2026-12-20T00:00:00Z',
  });
  const result = validateRecord(invalid);
  assert.equal(result.ok, false);
  assert.ok(result.errors.length >= 7, result.errors.join('\n'));
  const text = result.errors.join('\n');
  for (const field of ['id', 'url', 'title', 'note', 'tags', 'created_at', 'updated_at']) {
    assert.match(text, new RegExp(field), `missing error for ${field}`);
  }
});

test('validateRecord rejects updated_at earlier than created_at', () => {
  const result = validateRecord(rawRecord({ updated_at: '2026-12-19T23:59:59.999Z' }));
  assert.equal(result.ok, false);
  const text = result.errors.join('\n');
  assert.match(text, /updated_at/);
  assert.match(text, /created_at/);
});

test('validateRecord enforces normalized tag arrays', () => {
  const invalidTags = [
    'reference',
    [1],
    [''],
    ['ok', 'ok'],
    Array.from({ length: LIMITS.maxTags + 1 }, (_, index) => `tag-${index}`),
    ['Web'],
    [' web'],
    ['web '],
    ['web  dev'],
    ['web,dev'],
    ['web\tdev'],
    ['web\ndev'],
    ['a'.repeat(LIMITS.maxTagLength + 1)],
  ];
  for (const tags of invalidTags) {
    const result = validateRecord(rawRecord({ tags }));
    assert.equal(result.ok, false, `expected tags rejection for ${JSON.stringify(tags)}`);
    assert.match(result.errors.join('\n'), /tags/);
  }

  const twenty = Array.from({ length: LIMITS.maxTags }, (_, index) => `tag-${index}`);
  assert.equal(validateRecord(rawRecord({ tags: twenty })).ok, true);
  assert.equal(validateRecord(rawRecord({ tags: ['web dev', 'reference'] })).ok, true);
});

test('buildRecord injects deterministic id and timestamp and normalizes fields', () => {
  const input = {
    url: 'https://example.com',
    title: 'Example',
    note: 'Why it matters',
    tags: [' Web  Dev ', 'Reference', 'web dev'],
  };
  const before = structuredClone(input);
  const record = buildRecord(input, { id: ID1, now: TS1 });
  assert.deepEqual(record, {
    id: ID1,
    url: 'https://example.com/',
    title: 'Example',
    note: 'Why it matters',
    tags: ['web dev', 'reference'],
    created_at: TS1,
    updated_at: TS1,
  });
  assert.deepEqual(input, before);
});

test('buildRecord accepts optional note and tags and Date now', () => {
  const record = buildRecord(
    { url: 'https://example.com/page', title: 'Example' },
    { id: ID2, now: new Date(TS1) },
  );
  assert.deepEqual(record, {
    id: ID2,
    url: 'https://example.com/page',
    title: 'Example',
    note: '',
    tags: [],
    created_at: TS1,
    updated_at: TS1,
  });
  const stringTags = buildRecord(
    { url: 'https://example.com/', title: 'Example', note: '', tags: 'One, Two, one' },
    { id: ID1, now: TS1 },
  );
  assert.deepEqual(stringTags.tags, ['one', 'two']);
});

test('buildRecord rejects invalid input, id, now, and unsafe content', () => {
  const valid = { url: 'https://example.com/', title: 'Example' };
  assert.throws(() => buildRecord(valid, { id: ID1 }));
  assert.throws(() => buildRecord(valid, { now: TS1 }));
  assert.throws(() => buildRecord(valid, { id: ID1.toUpperCase(), now: TS1 }));
  assert.throws(() => buildRecord(valid, { id: ID1, now: '2026-12-20T12:00:00Z' }));
  assert.throws(() => buildRecord(valid, { id: ID1, now: new Date('not-a-date') }));
  assert.throws(() => buildRecord({ ...valid, url: 'javascript:alert(1)' }, { id: ID1, now: TS1 }));
  assert.throws(() => buildRecord({ ...valid, title: '' }, { id: ID1, now: TS1 }));
  assert.throws(() => buildRecord({ ...valid, note: 'bad\u0000note' }, { id: ID1, now: TS1 }));
  assert.throws(() => buildRecord({ ...valid, tags: Array.from({ length: LIMITS.maxTags + 1 }, (_, index) => `tag-${index}`) }, { id: ID1, now: TS1 }));
  assert.throws(() => buildRecord({ ...valid, tags: 'x'.repeat(LIMITS.maxTagLength + 1) }, { id: ID1, now: TS1 }));
  assert.throws(() => buildRecord({ ...valid, title: 't'.repeat(LIMITS.maxTitleLength + 1) }, { id: ID1, now: TS1 }));
});

test('schema module has no Node-only imports or globals', async () => {
  const source = await readFile(new URL('../extension/lib/schema.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]node:/);
  assert.doesNotMatch(source, /import\s*\(\s*['"]node:/);
  assert.doesNotMatch(source, /\brequire\s*\(/);
  assert.doesNotMatch(source, /\bprocess\./);
  assert.doesNotMatch(source, /\bBuffer\b/);
});
