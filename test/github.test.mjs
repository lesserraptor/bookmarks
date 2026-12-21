import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';

import {
  REQUEST_TIMEOUT_MS,
  encodeUtf8Base64,
  buildPutBookmarkRequest,
  putBookmark,
} from '../extension/lib/github.js';

const ID = '11111111-1111-4111-8111-111111111111';
const CREATED = '2026-12-20T12:34:56.789Z';
const TOKEN = 'ghp_SECRET_TOKEN_abc123';
const PARAMS = {
  owner: 'lesserraptor',
  repo: 'bookmarks',
  branch: 'main',
  token: TOKEN,
};

function baseRecord(overrides = {}) {
  return {
    id: ID,
    url: 'https://example.com/page',
    title: 'Example page',
    note: '',
    tags: ['reference'],
    created_at: CREATED,
    updated_at: CREATED,
    ...overrides,
  };
}

function jsonResponse(status, { headers = {}, body } = {}) {
  return new Response(body === undefined ? '' : JSON.stringify(body), { status, headers });
}

function capturingFetch(response) {
  const calls = [];
  return {
    calls,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return response;
    },
  };
}

async function failWith(status, { headers, body, record = baseRecord(), token = TOKEN } = {}) {
  const fetchImpl = async () => jsonResponse(status, { headers, body });
  return putBookmark({ ...PARAMS, record, token, fetchImpl });
}

function assertSafeFailure(result, token = TOKEN) {
  assert.equal(result.ok, false);
  assert.equal(typeof result.message, 'string');
  assert.ok(result.message.length > 0, 'message must not be empty');
  assert.ok(result.message.length <= 300, `message too long: ${result.message.length}`);
  assert.ok(!JSON.stringify(result).includes(token), 'token leaked in result');
  assert.ok(!result.message.includes(token), 'token leaked in message');
}

test('REQUEST_TIMEOUT_MS is 15000', () => {
  assert.equal(REQUEST_TIMEOUT_MS, 15_000);
});

test('encodeUtf8Base64 handles ASCII, empty string, CJK, and emoji', () => {
  for (const sample of ['', 'hello world', '日本語のブックマーク', '🚀 bookmark 📌']) {
    const encoded = encodeUtf8Base64(sample);
    assert.match(encoded, /^[A-Za-z0-9+/]*={0,2}$/);
    assert.equal(Buffer.from(encoded, 'base64').toString('utf8'), sample);
  }
  assert.equal(encodeUtf8Base64('hello'), Buffer.from('hello', 'utf8').toString('base64'));
});

test('buildPutBookmarkRequest builds encoded URL, headers, body, and credentials', () => {
  const record = baseRecord();
  const { url, init } = buildPutBookmarkRequest({
    owner: 'owner name',
    repo: 'repo/x',
    branch: 'feature/branch',
    token: TOKEN,
    record,
  });

  assert.equal(
    url,
    `https://api.github.com/repos/owner%20name/repo%2Fx/contents/data/2026/12/${ID}.json`,
  );
  assert.deepEqual(Object.keys(init).sort(), ['body', 'credentials', 'headers', 'method']);
  assert.equal(init.method, 'PUT');
  assert.deepEqual(init.headers, {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${TOKEN}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
  });
  assert.equal(init.credentials, 'omit');
  assert.deepEqual(JSON.parse(init.body), {
    message: `Add bookmark ${record.id}`,
    content: Buffer.from(`${JSON.stringify(record, null, 2)}\n`, 'utf8').toString('base64'),
    branch: 'feature/branch',
  });
});

test('buildPutBookmarkRequest derives path from record.created_at in UTC, not the current clock', () => {
  const record = baseRecord({
    created_at: '2020-01-02T00:15:00.000Z',
    updated_at: '2020-01-02T00:15:00.000Z',
  });
  const first = buildPutBookmarkRequest({ ...PARAMS, record });
  const second = buildPutBookmarkRequest({ ...PARAMS, record });

  assert.equal(first.url, `https://api.github.com/repos/lesserraptor/bookmarks/contents/data/2020/01/${ID}.json`);
  assert.equal(first.url, second.url);
  assert.equal(first.init.body, second.init.body);
});

test('putBookmark sends the built PUT request and returns 201 success with path', async () => {
  const record = baseRecord();
  const { calls, fetchImpl } = capturingFetch(jsonResponse(201, { body: { content: {} } }));

  const result = await putBookmark({ ...PARAMS, record, fetchImpl });

  assert.deepEqual(result, { ok: true, status: 201, path: `data/2026/12/${ID}.json` });
  assert.equal(calls.length, 1);
  const expected = buildPutBookmarkRequest({ ...PARAMS, record });
  assert.equal(calls[0].url, expected.url);
  assert.equal(calls[0].init.method, expected.init.method);
  assert.deepEqual(calls[0].init.headers, expected.init.headers);
  assert.equal(calls[0].init.body, expected.init.body);
  assert.equal(calls[0].init.credentials, 'omit');
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.equal(calls[0].init.signal.aborted, false);
});

test('putBookmark maps 401 to auth without leaking the token', async () => {
  const result = await failWith(401, { body: { message: 'Bad credentials' } });

  assertSafeFailure(result);
  assert.equal(result.status, 401);
  assert.equal(result.kind, 'auth');
  assert.match(result.message, /token/i);
});

test('putBookmark maps 403 with exhausted rate limit header to rate-limit', async () => {
  const result = await failWith(403, {
    headers: { 'x-ratelimit-remaining': '0' },
    body: { message: 'Forbidden' },
  });

  assertSafeFailure(result);
  assert.equal(result.status, 403);
  assert.equal(result.kind, 'rate-limit');
});

test('putBookmark maps 403 with Retry-After header to rate-limit with retryAfterSeconds', async () => {
  const result = await failWith(403, {
    headers: { 'retry-after': '60' },
    body: { message: 'Forbidden' },
  });

  assertSafeFailure(result);
  assert.equal(result.kind, 'rate-limit');
  assert.equal(result.retryAfterSeconds, 60);
});

test('putBookmark maps 403 with rate-limit message to rate-limit', async () => {
  const result = await failWith(403, {
    body: { message: 'API rate limit exceeded for user' },
  });

  assertSafeFailure(result);
  assert.equal(result.status, 403);
  assert.equal(result.kind, 'rate-limit');
});

test('putBookmark maps plain 403 to forbidden', async () => {
  const result = await failWith(403, {
    headers: { 'x-ratelimit-remaining': '4999' },
    body: { message: 'Resource not accessible by personal access token' },
  });

  assertSafeFailure(result);
  assert.equal(result.status, 403);
  assert.equal(result.kind, 'forbidden');
  assert.match(result.message, /contents|permission|access|sso/i);
});

test('putBookmark maps 404 to not-found', async () => {
  const result = await failWith(404, { body: { message: 'Not Found' } });

  assertSafeFailure(result);
  assert.equal(result.status, 404);
  assert.equal(result.kind, 'not-found');
  assert.match(result.message, /owner|repo|branch|access/i);
});

test('putBookmark maps 409 to conflict', async () => {
  const result = await failWith(409, { body: { message: 'sha does not match' } });

  assertSafeFailure(result);
  assert.equal(result.status, 409);
  assert.equal(result.kind, 'conflict');
  assert.match(result.message, /exist|conflict/i);
});

test('putBookmark maps 422 to invalid', async () => {
  const result = await failWith(422, { body: { message: 'Validation Failed' } });

  assertSafeFailure(result);
  assert.equal(result.status, 422);
  assert.equal(result.kind, 'invalid');
});

test('putBookmark maps 429 to rate-limit with parsed Retry-After seconds', async () => {
  const result = await failWith(429, { headers: { 'retry-after': '120' } });

  assertSafeFailure(result);
  assert.equal(result.status, 429);
  assert.equal(result.kind, 'rate-limit');
  assert.equal(result.retryAfterSeconds, 120);
});

test('putBookmark omits retryAfterSeconds when no valid nonnegative number is parseable', async () => {
  const missing = await failWith(429);
  assertSafeFailure(missing);
  assert.equal(missing.kind, 'rate-limit');
  assert.equal('retryAfterSeconds' in missing, false);

  const invalid = await failWith(429, { headers: { 'retry-after': 'soon' } });
  assertSafeFailure(invalid);
  assert.equal(invalid.kind, 'rate-limit');
  assert.equal('retryAfterSeconds' in invalid, false);

  const negative = await failWith(429, { headers: { 'retry-after': '-5' } });
  assertSafeFailure(negative);
  assert.equal(negative.kind, 'rate-limit');
  assert.equal('retryAfterSeconds' in negative, false);
});

test('putBookmark maps 5xx to server with unknown-outcome guidance', async () => {
  for (const status of [500, 503]) {
    const result = await failWith(status, { body: { message: 'Server error' } });
    assertSafeFailure(result);
    assert.equal(result.status, status);
    assert.equal(result.kind, 'server');
    assert.match(result.message, /unknown|check the repository/i);
  }
});

test('putBookmark maps an AbortError from fetch to timeout', async () => {
  const fetchImpl = async () => {
    throw new DOMException('The operation was aborted.', 'AbortError');
  };
  const result = await putBookmark({ ...PARAMS, record: baseRecord(), fetchImpl });

  assertSafeFailure(result);
  assert.equal(result.kind, 'timeout');
  assert.match(result.message, /unknown|check the repository/i);
});

test('putBookmark maps fetch network errors to network without echoing details', async () => {
  const fetchImpl = async () => {
    throw new TypeError(`Failed to fetch with ${TOKEN}`);
  };
  const result = await putBookmark({ ...PARAMS, record: baseRecord(), fetchImpl });

  assertSafeFailure(result);
  assert.equal(result.kind, 'network');
  assert.match(result.message, /unknown|check the repository/i);
});

test('putBookmark aborts at the default REQUEST_TIMEOUT_MS and returns timeout when fetch hangs', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let signal;
  const fetchImpl = (url, init) => {
    signal = init.signal;
    return new Promise(() => {});
  };

  const pending = putBookmark({ ...PARAMS, record: baseRecord(), fetchImpl });
  await Promise.resolve();
  assert.ok(signal instanceof AbortSignal);
  assert.equal(signal.aborted, false);

  t.mock.timers.tick(REQUEST_TIMEOUT_MS - 1);
  await Promise.resolve();
  assert.equal(signal.aborted, false);

  t.mock.timers.tick(1);
  const result = await pending;

  assert.equal(signal.aborted, true);
  assertSafeFailure(result);
  assert.equal(result.kind, 'timeout');
});

test('putBookmark returns timeout when fetch rejects on abort signal', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fetchImpl = (url, init) =>
    new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        reject(new DOMException('The operation was aborted.', 'AbortError'));
      });
    });

  const pending = putBookmark({ ...PARAMS, record: baseRecord(), fetchImpl, timeoutMs: 25 });
  await Promise.resolve();
  t.mock.timers.tick(25);
  const result = await pending;

  assertSafeFailure(result);
  assert.equal(result.kind, 'timeout');
});

test('putBookmark clears the timeout timer after success', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let signal;
  const fetchImpl = async (url, init) => {
    signal = init.signal;
    return jsonResponse(201);
  };

  const result = await putBookmark({ ...PARAMS, record: baseRecord(), fetchImpl });
  assert.equal(result.ok, true);
  assert.equal(signal.aborted, false);

  t.mock.timers.tick(REQUEST_TIMEOUT_MS * 2);
  assert.equal(signal.aborted, false);
});

test('putBookmark clears the timeout timer after failure', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let signal;
  const fetchImpl = async (url, init) => {
    signal = init.signal;
    return jsonResponse(500);
  };

  const result = await putBookmark({ ...PARAMS, record: baseRecord(), fetchImpl });
  assert.equal(result.kind, 'server');
  assert.equal(signal.aborted, false);

  t.mock.timers.tick(REQUEST_TIMEOUT_MS * 2);
  assert.equal(signal.aborted, false);
});

test('GitHub error detail is sanitized, bounded, and token-redacted', async () => {
  const detail = `Bad token ${TOKEN}\n\t${'x'.repeat(500)}`;
  const result = await failWith(422, { body: { message: detail } });

  assertSafeFailure(result);
  assert.equal(result.kind, 'invalid');
  assert.equal(result.message.includes('\n'), false);
  assert.ok(result.message.length <= 300);
});
