import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, stat, cp } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { escapeHtml } from '../scripts/lib/html.js';
import { assertWellFormedXml } from './helpers/xml.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_DATA = path.join(ROOT, 'test', 'fixtures', 'valid-data');
const ID1 = '11111111-1111-4111-8111-111111111111';
const TS1 = '2026-12-20T12:34:56.789Z';

function runNode(args, options = {}) {
  return spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: 'utf8',
    ...options,
  });
}

function combinedOutput(result) {
  return `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
}

async function tempDir(t, prefix = 'bookmark-cli-') {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function writeAt(root, relativePath, content) {
  const filePath = path.join(root, ...relativePath.split('/'));
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, content);
  return filePath;
}

function invalidRecord() {
  return {
    id: ID1,
    url: 'javascript:alert(1)',
    title: '',
    note: '',
    tags: [],
    created_at: TS1,
    updated_at: TS1,
  };
}

test('package.json declares a private zero-dependency ESM project with required scripts', async () => {
  const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.private, true);
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.dependencies === undefined || Object.keys(pkg.dependencies).length === 0, true);
  assert.equal(pkg.devDependencies === undefined || Object.keys(pkg.devDependencies).length === 0, true);
  for (const script of ['test', 'validate', 'build']) {
    assert.equal(typeof pkg.scripts?.[script], 'string');
    assert.ok(pkg.scripts[script].trim().length > 0);
  }
  assert.match(pkg.scripts.test, /node\s+--test/);
});

test('scripts/validate.mjs exits 0 for valid fixture data and missing data directories', async (t) => {
  const valid = runNode(['scripts/validate.mjs', '--data', FIXTURE_DATA]);
  assert.equal(valid.status, 0, combinedOutput(valid));

  const temp = await tempDir(t);
  const missing = runNode(['scripts/validate.mjs', '--data', path.join(temp, 'missing')]);
  assert.equal(missing.status, 0, combinedOutput(missing));
});

test('scripts/validate.mjs exits 1 and prints all errors for invalid data', async (t) => {
  const temp = await tempDir(t);
  const dataDir = path.join(temp, 'data');
  await writeAt(dataDir, 'stray.txt', 'stray');
  const invalidRel = `2026/12/${ID1}.json`;
  await writeAt(dataDir, invalidRel, JSON.stringify(invalidRecord()));
  await writeAt(dataDir, '2026/12/broken.json', '{ nope');

  const result = runNode(['scripts/validate.mjs', '--data', dataDir]);
  assert.equal(result.status, 1, combinedOutput(result));
  const output = combinedOutput(result);
  assert.ok(output.includes('stray.txt'));
  assert.ok(output.includes(invalidRel));
  assert.ok(output.includes('2026/12/broken.json'));
  assert.match(output, /url/i);
  assert.match(output, /title/i);
  assert.match(output, /json/i);
});

test('scripts/build.mjs requires --base-url', async (t) => {
  const temp = await tempDir(t);
  const result = runNode(['scripts/build.mjs', '--data', FIXTURE_DATA, '--out', path.join(temp, 'out')]);
  assert.notEqual(result.status, 0);
  assert.match(combinedOutput(result), /base-url/i);
});

test('scripts/build.mjs validates before touching the output directory', async (t) => {
  const temp = await tempDir(t);
  const dataDir = path.join(temp, 'data');
  await writeAt(dataDir, 'stray.txt', 'stray');
  const invalidRel = `2026/12/${ID1}.json`;
  await writeAt(dataDir, invalidRel, JSON.stringify(invalidRecord()));

  const outDir = path.join(temp, 'out');
  await mkdir(outDir, { recursive: true });
  const sentinel = path.join(outDir, 'keep.txt');
  await writeFile(sentinel, 'do not delete');

  const result = runNode([
    'scripts/build.mjs',
    '--data', dataDir,
    '--out', outDir,
    '--base-url', 'https://example.github.io/bookmarks',
  ]);
  assert.equal(result.status, 1, combinedOutput(result));
  const output = combinedOutput(result);
  assert.ok(output.includes('stray.txt'));
  assert.ok(output.includes(invalidRel));
  assert.equal(await readFile(sentinel, 'utf8'), 'do not delete');
  await assert.rejects(stat(path.join(outDir, 'index.html')));
  await assert.rejects(stat(path.join(outDir, 'feed.xml')));
});

test('scripts/build.mjs cleans output, emits page/feed, and copies site assets', async (t) => {
  const temp = await tempDir(t);
  const outDir = path.join(temp, 'out');
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, 'stale.txt'), 'stale');

  const result = runNode([
    'scripts/build.mjs',
    '--data', FIXTURE_DATA,
    '--out', outDir,
    '--base-url', 'https://example.github.io/bookmarks/',
  ]);
  assert.equal(result.status, 0, combinedOutput(result));

  await assert.rejects(stat(path.join(outDir, 'stale.txt')));

  const indexHtml = await readFile(path.join(outDir, 'index.html'), 'utf8');
  const feedXml = await readFile(path.join(outDir, 'feed.xml'), 'utf8');
  assertWellFormedXml(feedXml);

  const config = JSON.parse(await readFile(path.join(ROOT, 'site', 'config.json'), 'utf8'));
  assert.ok(indexHtml.includes(escapeHtml(config.title)));
  assert.ok(indexHtml.includes('Example &amp; &lt;Page&gt;'));
  assert.ok(indexHtml.includes('Another page'));
  assert.equal((indexHtml.match(/<article\b/g) ?? []).length, 2);
  assert.ok(indexHtml.includes('Café 日本語 🚀'));

  assert.match(feedXml, /<id>https:\/\/example\.github\.io\/bookmarks<\/id>/);
  assert.match(feedXml, /href="https:\/\/example\.github\.io\/bookmarks\/feed\.xml"/);
  assert.match(feedXml, /href="https:\/\/example\.github\.io\/bookmarks\/"/);
  assert.ok(feedXml.includes(`urn:uuid:${ID1}`));
  assert.ok(feedXml.includes('urn:uuid:22222222-2222-4222-9222-222222222222'));
  assert.ok(feedXml.includes('Café 日本語 🚀'));

  const copiedApp = await readFile(path.join(outDir, 'app.js'));
  const sourceApp = await readFile(path.join(ROOT, 'site', 'app.js'));
  assert.deepEqual(copiedApp, sourceApp);
  const copiedStyles = await readFile(path.join(outDir, 'styles.css'));
  const sourceStyles = await readFile(path.join(ROOT, 'site', 'styles.css'));
  assert.deepEqual(copiedStyles, sourceStyles);
  const copiedFavicon = await readFile(path.join(outDir, 'favicon.ico'));
  const sourceFavicon = await readFile(path.join(ROOT, 'site', 'favicon.ico'));
  assert.deepEqual(copiedFavicon, sourceFavicon);
  assert.ok(copiedFavicon.length > 0);
});

test('scripts/build.mjs builds an empty site when the data directory is missing', async (t) => {
  const temp = await tempDir(t);
  const outDir = path.join(temp, 'out');
  const result = runNode([
    'scripts/build.mjs',
    '--data', path.join(temp, 'missing-data'),
    '--out', outDir,
    '--base-url', 'https://example.com',
  ]);
  assert.equal(result.status, 0, combinedOutput(result));

  const indexHtml = await readFile(path.join(outDir, 'index.html'), 'utf8');
  const feedXml = await readFile(path.join(outDir, 'feed.xml'), 'utf8');
  assertWellFormedXml(feedXml);

  assert.equal((indexHtml.match(/<article\b/g) ?? []).length, 0);
  assert.match(indexHtml, /<p\b[^>]*\bid="empty-state"(?![^>]*\bhidden\b)[^>]*>/);
  assert.ok(indexHtml.includes('No bookmarks yet.'));
  assert.match(feedXml, /<updated>1970-01-01T00:00:00\.000Z<\/updated>/);
  assert.doesNotMatch(feedXml, /<entry\b/);
  assert.match(feedXml, /<id>https:\/\/example\.com<\/id>/);
  assert.match(feedXml, /href="https:\/\/example\.com\/feed\.xml"/);
  assert.match(feedXml, /href="https:\/\/example\.com\/"/);
});

test('scripts/build.mjs refuses output directories inside the repository and leaves them untouched', async (t) => {
  const repo = await tempDir(t, 'bookmark-build-guard-');
  await cp(path.join(ROOT, 'scripts'), path.join(repo, 'scripts'), { recursive: true });
  await cp(path.join(ROOT, 'site'), path.join(repo, 'site'), { recursive: true });
  await cp(path.join(ROOT, 'extension', 'lib'), path.join(repo, 'extension', 'lib'), { recursive: true });

  const sentinels = {
    data: path.join(repo, 'data', 'keep.txt'),
    site: path.join(repo, 'site', 'keep.txt'),
    '.github': path.join(repo, '.github', 'keep.txt'),
  };
  for (const sentinel of Object.values(sentinels)) {
    await mkdir(path.dirname(sentinel), { recursive: true });
    await writeFile(sentinel, 'do not delete');
  }

  for (const target of Object.keys(sentinels)) {
    const result = runNode([
      path.join(repo, 'scripts', 'build.mjs'),
      '--data', path.join(repo, 'missing-data'),
      '--out', path.join(repo, target),
      '--base-url', 'https://example.com',
    ], { cwd: repo });
    assert.notEqual(result.status, 0, `${target}: ${combinedOutput(result)}`);
    assert.match(combinedOutput(result), /unsafe|refus/i, target);
    assert.equal(await readFile(sentinels[target], 'utf8'), 'do not delete', target);
  }
});

test('scripts/build.mjs allows _site, _site subdirectories, and paths outside the repository', async (t) => {
  const repo = await tempDir(t, 'bookmark-build-allow-');
  await cp(path.join(ROOT, 'scripts'), path.join(repo, 'scripts'), { recursive: true });
  await cp(path.join(ROOT, 'site'), path.join(repo, 'site'), { recursive: true });
  await cp(path.join(ROOT, 'extension', 'lib'), path.join(repo, 'extension', 'lib'), { recursive: true });

  const defaultOut = path.join(repo, '_site');
  await mkdir(defaultOut, { recursive: true });
  await writeFile(path.join(defaultOut, 'stale.txt'), 'stale');
  const defaultResult = runNode([
    path.join(repo, 'scripts', 'build.mjs'),
    '--data', path.join(repo, 'missing-data'),
    '--base-url', 'https://example.com',
  ], { cwd: repo });
  assert.equal(defaultResult.status, 0, combinedOutput(defaultResult));
  await assert.rejects(stat(path.join(defaultOut, 'stale.txt')));
  assertWellFormedXml(await readFile(path.join(defaultOut, 'feed.xml'), 'utf8'));

  const nestedOut = path.join(repo, '_site', 'nested');
  const nestedResult = runNode([
    path.join(repo, 'scripts', 'build.mjs'),
    '--data', path.join(repo, 'missing-data'),
    '--out', nestedOut,
    '--base-url', 'https://example.com',
  ], { cwd: repo });
  assert.equal(nestedResult.status, 0, combinedOutput(nestedResult));
  assertWellFormedXml(await readFile(path.join(nestedOut, 'feed.xml'), 'utf8'));

  const outside = await tempDir(t, 'bookmark-build-outside-');
  const outsideOut = path.join(outside, 'out');
  const outsideResult = runNode([
    path.join(repo, 'scripts', 'build.mjs'),
    '--data', path.join(repo, 'missing-data'),
    '--out', outsideOut,
    '--base-url', 'https://example.com',
  ], { cwd: repo });
  assert.equal(outsideResult.status, 0, combinedOutput(outsideResult));
  assertWellFormedXml(await readFile(path.join(outsideOut, 'feed.xml'), 'utf8'));
});
