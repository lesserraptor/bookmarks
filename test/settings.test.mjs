import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAndValidateSettings } from '../extension/lib/settings.js';

const VALID_INPUT = {
  owner: 'lesserraptor',
  repo: 'bookmarks',
  branch: 'main',
  token: 'ghp_token',
};

test('normalizeAndValidateSettings preserves Git branch case', () => {
  for (const branch of ['main', 'Release', 'Feature/Foo', 'HOTFIX/2026.12']) {
    const result = normalizeAndValidateSettings({ ...VALID_INPUT, branch });
    assert.equal(result.errors.branch, null);
    assert.ok(result.values);
    assert.equal(result.values.branch, branch);
  }
});

test('normalizeAndValidateSettings trims branch without changing case', () => {
  const result = normalizeAndValidateSettings({ ...VALID_INPUT, branch: '  Feature/Foo  ' });
  assert.equal(result.errors.branch, null);
  assert.equal(result.values.branch, 'Feature/Foo');
});

test('normalizeAndValidateSettings rejects branch names with illegal characters or spaces', () => {
  for (const branch of ['re lease', 'feat@ure', 'main~1', 'a//b', 'bad..branch', '/main', 'main/', '.hidden', 'main.lock']) {
    const result = normalizeAndValidateSettings({ ...VALID_INPUT, branch });
    assert.equal(result.values, null, branch);
    assert.equal(typeof result.errors.branch, 'string', branch);
    assert.ok(result.errors.branch.length > 0, branch);
  }
});

test('normalizeAndValidateSettings rejects branches over 255 characters', () => {
  const result = normalizeAndValidateSettings({ ...VALID_INPUT, branch: 'a'.repeat(256) });
  assert.equal(result.values, null);
  assert.match(result.errors.branch, /255/);
});

test('normalizeAndValidateSettings lowercases owner and repo and trims all inputs', () => {
  const result = normalizeAndValidateSettings({
    owner: '  LesserRaptor  ',
    repo: '  Bookmarks  ',
    branch: '  Release  ',
    token: '  ghp_abc  ',
  });
  assert.deepEqual(result.errors, { owner: null, repo: null, branch: null, token: null });
  assert.deepEqual(result.values, {
    owner: 'lesserraptor',
    repo: 'bookmarks',
    branch: 'Release',
    token: 'ghp_abc',
  });
});

test('normalizeAndValidateSettings keeps the existing token when a saved token exists and input is blank', () => {
  const result = normalizeAndValidateSettings(
    { ...VALID_INPUT, token: '   ' },
    { existingToken: true },
  );
  assert.deepEqual(result.errors, { owner: null, repo: null, branch: null, token: null });
  assert.ok(result.values);
  assert.equal(result.values.token, null);
});

test('normalizeAndValidateSettings rejects a blank token when no token is saved', () => {
  for (const options of [undefined, { existingToken: false }]) {
    const result = normalizeAndValidateSettings({ ...VALID_INPUT, token: '   ' }, options);
    assert.equal(result.values, null);
    assert.match(result.errors.token, /token/i);
  }
});

test('normalizeAndValidateSettings rejects missing owner, repo, and branch', () => {
  const result = normalizeAndValidateSettings({ owner: '', repo: '', branch: '', token: '' });
  assert.equal(result.values, null);
  assert.match(result.errors.owner, /owner/i);
  assert.match(result.errors.repo, /repository/i);
  assert.match(result.errors.branch, /branch/i);
  assert.match(result.errors.token, /token/i);
});

test('normalizeAndValidateSettings treats non-string inputs as empty', () => {
  const result = normalizeAndValidateSettings(
    { owner: null, repo: undefined, branch: 42, token: null },
    { existingToken: false },
  );
  assert.equal(result.values, null);
  assert.equal(typeof result.errors.owner, 'string');
  assert.equal(typeof result.errors.repo, 'string');
  assert.equal(typeof result.errors.branch, 'string');
  assert.equal(typeof result.errors.token, 'string');
});
