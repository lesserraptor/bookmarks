import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadDataDir } from '../scripts/lib/data.js';

const ID1 = '11111111-1111-4111-8111-111111111111';
const IDA = '11111111-1111-4111-a111-111111111111';
const IDB = '11111111-1111-4111-b111-111111111111';
const ID2 = '22222222-2222-4222-9222-222222222222';
const ID3 = '33333333-3333-4333-8333-333333333333';
const ID4 = '44444444-4444-4444-8444-444444444444';
const TS1 = '2026-12-20T12:34:56.789Z';
const TS_DEC_START = '2026-12-01T00:00:00.000Z';
const TS_NOV_END = '2026-11-30T23:59:59.999Z';

function makeRecord(overrides = {}) {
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

async function writeText(root, relativePath, content) {
  const filePath = path.join(root, ...relativePath.split('/'));
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, content);
  return filePath;
}

async function writeRecordFile(root, record, relativePath = null) {
  const rel = relativePath ?? `${record.created_at.slice(0, 4)}/${record.created_at.slice(5, 7)}/${record.id}.json`;
  await writeText(root, rel, JSON.stringify(record));
  return rel;
}

async function tempDir(t, prefix = 'bookmark-data-') {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('loadDataDir treats a missing directory as an empty valid data set', async (t) => {
  const temp = await tempDir(t);
  const result = await loadDataDir(path.join(temp, 'missing'));
  assert.deepEqual(result, { records: [], errors: [] });
});

test('loadDataDir treats an existing empty directory as an empty valid data set', async (t) => {
  const temp = await tempDir(t);
  const dataDir = path.join(temp, 'data');
  await mkdir(dataDir);
  const result = await loadDataDir(dataDir);
  assert.deepEqual(result, { records: [], errors: [] });
});

test('loadDataDir loads valid records, allows duplicate URLs, and sorts newest created_at then id', async (t) => {
  const temp = await tempDir(t);
  const dataDir = path.join(temp, 'data');
  const oldRecord = makeRecord({
    id: ID1,
    url: 'https://example.com/shared',
    title: 'Old',
    created_at: TS_NOV_END,
    updated_at: TS_NOV_END,
  });
  const newA = makeRecord({
    id: IDA,
    url: 'https://example.com/shared',
    title: 'New A',
    created_at: TS_DEC_START,
    updated_at: TS_DEC_START,
  });
  const newB = makeRecord({
    id: IDB,
    url: 'https://example.com/shared',
    title: 'New B',
    created_at: TS_DEC_START,
    updated_at: TS_DEC_START,
  });

  await writeRecordFile(dataDir, oldRecord);
  await writeRecordFile(dataDir, newB);
  await writeRecordFile(dataDir, newA);

  const result = await loadDataDir(dataDir);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.records, [newA, newB, oldRecord]);
});

test('loadDataDir collects all errors with relative paths and still returns valid records', async (t) => {
  const temp = await tempDir(t);
  const dataDir = path.join(temp, 'data');

  await writeText(dataDir, 'stray.txt', 'not a bookmark');
  await writeText(dataDir, '2026/12/nested/extra.json', '{}');
  await writeText(dataDir, '2026/13/11111111-1111-4111-8111-111111111111.json', '{}');

  await writeText(dataDir, '2026/12/not-json.json', '{ nope');

  const invalidRel = `2026/12/${ID1}.json`;
  await writeText(
    dataDir,
    invalidRel,
    JSON.stringify(makeRecord({
      url: 'javascript:alert(1)',
      title: '',
      updated_at: '2026-12-19T00:00:00.000Z',
      unknown_field: true,
    })),
  );

  const wrongMonthRel = `2026/12/${ID2}.json`;
  await writeText(
    dataDir,
    wrongMonthRel,
    JSON.stringify(makeRecord({
      id: ID2,
      created_at: TS_NOV_END,
      updated_at: TS_NOV_END,
    })),
  );

  const wrongIdRel = `2026/12/${IDB}.json`;
  await writeText(
    dataDir,
    wrongIdRel,
    JSON.stringify(makeRecord({
      id: ID3,
      created_at: TS_DEC_START,
      updated_at: TS_DEC_START,
    })),
  );

  const validRaw = makeRecord({
    id: ID4,
    title: 'Valid record',
    url: 'https://example.com/valid',
  });
  await writeRecordFile(dataDir, validRaw);

  const result = await loadDataDir(dataDir);
  assert.deepEqual(result.records, [validRaw]);

  for (const error of result.errors) {
    assert.equal(typeof error.path, 'string');
    assert.ok(error.path.length > 0);
    assert.equal(typeof error.message, 'string');
    assert.ok(error.message.length > 0);
  }

  const byPath = new Map();
  for (const error of result.errors) {
    if (!byPath.has(error.path)) {
      byPath.set(error.path, []);
    }
    byPath.get(error.path).push(error.message);
  }

  assert.ok(byPath.has('stray.txt'));
  assert.ok(byPath.has('2026/12/nested/extra.json'));
  assert.ok(byPath.has('2026/12/not-json.json'));
  assert.ok(byPath.has('2026/13/11111111-1111-4111-8111-111111111111.json'));
  assert.ok(byPath.has(invalidRel));
  assert.ok(byPath.has(wrongMonthRel));
  assert.ok(byPath.has(wrongIdRel));

  assert.match(byPath.get('2026/12/not-json.json').join('\n'), /json/i);

  const invalidMessages = byPath.get(invalidRel).join('\n');
  for (const keyword of ['url', 'title', 'updated_at', 'unknown_field']) {
    assert.match(invalidMessages, new RegExp(keyword, 'i'));
  }

  assert.match(byPath.get(wrongMonthRel).join('\n'), /path|month|created_at/i);
  assert.match(byPath.get(wrongIdRel).join('\n'), /path|id|filename/i);
});

test('loadDataDir rejects symlinked files and directories without following them', async (t) => {
  const temp = await tempDir(t);
  const dataDir = path.join(temp, 'data');

  const outsideRecord = makeRecord({ id: ID1 });
  const outsideFile = await writeText(temp, `outside/${ID1}.json`, JSON.stringify(outsideRecord));
  await mkdir(path.join(dataDir, '2026', '12'), { recursive: true });
  await symlink(outsideFile, path.join(dataDir, '2026', '12', `${ID1}.json`));

  const linkedDirTarget = path.join(temp, 'linked-target');
  await writeRecordFile(linkedDirTarget, makeRecord({ id: ID2 }));
  await symlink(linkedDirTarget, path.join(dataDir, 'linked'));

  const result = await loadDataDir(dataDir);
  assert.deepEqual(result.records, []);
  const paths = result.errors.map((error) => error.path);
  assert.ok(paths.includes(`2026/12/${ID1}.json`));
  assert.ok(paths.includes('linked'));
  for (const error of result.errors) {
    assert.match(error.message, /symlink/i);
  }
});

test('loadDataDir enforces the exact 64 KiB file size limit before parsing', async (t) => {
  const temp = await tempDir(t);
  const dataDir = path.join(temp, 'data');
  const rel = `2026/12/${ID1}.json`;
  const record = makeRecord();
  const json = JSON.stringify(record);
  assert.ok(Buffer.byteLength(json) < 65536);

  const atLimit = json + ' '.repeat(65536 - Buffer.byteLength(json));
  assert.equal(Buffer.byteLength(atLimit), 65536);
  await writeText(dataDir, rel, atLimit);
  const validResult = await loadDataDir(dataDir);
  assert.deepEqual(validResult.errors, []);
  assert.deepEqual(validResult.records, [record]);

  const overLimit = atLimit + ' ';
  assert.equal(Buffer.byteLength(overLimit), 65537);
  await writeText(dataDir, rel, overLimit);
  const invalidResult = await loadDataDir(dataDir);
  assert.deepEqual(invalidResult.records, []);
  assert.equal(invalidResult.errors.length, 1);
  assert.equal(invalidResult.errors[0].path, rel);
  assert.match(invalidResult.errors[0].message, /size|large|64|65536/i);
});

test('loadDataDir rejects invalid UTF-8 instead of accepting replacement characters', async (t) => {
  const temp = await tempDir(t);
  const dataDir = path.join(temp, 'data');
  const rel = `2026/12/${ID1}.json`;
  const text = [
    `{"id":"${ID1}","url":"https://example.com/page","title":"Example","note":"bad `,
    'BYTE',
    `","tags":[],"created_at":"${TS1}","updated_at":"${TS1}"}`,
  ].join('');
  const invalidBytes = Buffer.from(text.replace('BYTE', '\u00ff'), 'latin1');
  assert.equal(invalidBytes.includes(0xff), true);
  const filePath = path.join(dataDir, ...rel.split('/'));
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, invalidBytes);

  const result = await loadDataDir(dataDir);
  assert.deepEqual(result.records, []);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].path, rel);
  assert.match(result.errors[0].message, /utf-?8|invalid/i);
});

test('loadDataDir rejects a data path that exists but is not a directory', async (t) => {
  const temp = await tempDir(t);
  const filePath = path.join(temp, 'data-file');
  await writeFile(filePath, 'not a directory');
  const result = await loadDataDir(filePath);
  assert.deepEqual(result.records, []);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0].message, /directory|dir/i);
});

test('loadDataDir accepts the checked-in valid fixture data', async () => {
  const fixtureDir = fileURLToPath(new URL('./fixtures/valid-data', import.meta.url));
  const result = await loadDataDir(fixtureDir);
  assert.deepEqual(result.errors, []);
  assert.equal(result.records.length, 2);
  assert.deepEqual(result.records.map((record) => record.id), [ID1, ID2]);
});
