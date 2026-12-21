import { deriveDataPath } from './schema.js';

export const REQUEST_TIMEOUT_MS = 15_000;

const MAX_MESSAGE_LENGTH = 300;
const REDACTED = '[redacted]';
const BASE64_CHUNK_BYTES = 0x8000;
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g;
const WHITESPACE_RUN = /\s+/g;
const RATE_LIMIT_MESSAGE = /rate limit/i;
const NONNEGATIVE_INTEGER = /^\d+$/;

export function encodeUtf8Base64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += BASE64_CHUNK_BYTES) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + BASE64_CHUNK_BYTES));
  }
  return btoa(binary);
}

function dataPathFor(record) {
  return `data/${deriveDataPath(record.created_at, record.id)}`;
}

function encodePath(path) {
  return path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export function buildPutBookmarkRequest({ owner, repo, branch, token, record }) {
  const path = dataPathFor(record);
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodePath(path)}`;
  const body = JSON.stringify({
    message: `Add bookmark ${record.id}`,
    content: encodeUtf8Base64(`${JSON.stringify(record, null, 2)}\n`),
    branch,
  });
  const init = {
    method: 'PUT',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    body,
    credentials: 'omit',
  };
  return { url, init };
}

function redactToken(text, token) {
  if (typeof token !== 'string' || token.length === 0) {
    return text;
  }
  return text.split(token).join(REDACTED);
}

function sanitizeDetail(text, token) {
  if (typeof text !== 'string') {
    return '';
  }
  return redactToken(text, token)
    .replace(CONTROL_CHARS, ' ')
    .replace(WHITESPACE_RUN, ' ')
    .trim();
}

function boundMessage(base, detail, token) {
  const sanitized = sanitizeDetail(detail, token);
  const combined = sanitized.length > 0 ? `${base} ${sanitized}` : base;
  const redacted = redactToken(combined, token);
  return redacted.length <= MAX_MESSAGE_LENGTH
    ? redacted
    : `${redacted.slice(0, MAX_MESSAGE_LENGTH - 1)}…`;
}

function getHeader(response, name) {
  const headers = response && response.headers;
  if (!headers) {
    return null;
  }
  if (typeof headers.get === 'function') {
    const value = headers.get(name);
    return typeof value === 'string' ? value : null;
  }
  if (typeof headers === 'object') {
    const target = name.toLowerCase();
    for (const [key, value] of Object.entries(headers)) {
      if (key.toLowerCase() === target && typeof value === 'string') {
        return value;
      }
    }
  }
  return null;
}

async function readDetail(response) {
  if (!response || typeof response.text !== 'function') {
    return '';
  }
  let text;
  try {
    text = await response.text();
  } catch {
    return '';
  }
  if (typeof text !== 'string' || text.trim() === '') {
    return '';
  }
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && typeof parsed.message === 'string') {
      return parsed.message;
    }
  } catch {
    return text;
  }
  return text;
}

function parseRetryAfterSeconds(headers) {
  const retryAfter = headers.retryAfter;
  if (retryAfter !== null && retryAfter.trim() !== '') {
    const seconds = Number(retryAfter.trim());
    if (Number.isFinite(seconds) && seconds >= 0) {
      return seconds;
    }
  }
  const reset = headers.rateLimitReset;
  if (reset !== null) {
    const trimmed = reset.trim();
    if (NONNEGATIVE_INTEGER.test(trimmed)) {
      const resetEpoch = Number(trimmed);
      if (Number.isFinite(resetEpoch)) {
        return Math.max(0, Math.ceil(resetEpoch - Date.now() / 1000));
      }
    }
  }
  return undefined;
}

function failureResult(status, kind, baseMessage, { detail = '', token, retryAfterSeconds, headers } = {}) {
  const result = {
    ok: false,
    status,
    kind,
    message: boundMessage(baseMessage, detail, token),
  };
  if (kind === 'rate-limit') {
    const seconds = parseRetryAfterSeconds(headers || { retryAfter: null, rateLimitReset: null });
    const resolved = retryAfterSeconds !== undefined ? retryAfterSeconds : seconds;
    if (resolved !== undefined) {
      result.retryAfterSeconds = resolved;
    }
  }
  return result;
}

function isAbortError(error) {
  return Boolean(error) && error.name === 'AbortError';
}

async function handleResponse(response, token) {
  const status = response && typeof response.status === 'number' ? response.status : 0;
  if (status === 201) {
    return null;
  }
  const detail = await readDetail(response);
  const headers = {
    retryAfter: getHeader(response, 'retry-after'),
    rateLimitRemaining: getHeader(response, 'x-ratelimit-remaining'),
    rateLimitReset: getHeader(response, 'x-ratelimit-reset'),
  };

  if (status === 401) {
    return failureResult(status, 'auth', 'GitHub token is invalid, expired, or revoked.', {
      detail,
      token,
    });
  }
  if (status === 403) {
    const remainingExhausted =
      headers.rateLimitRemaining !== null && headers.rateLimitRemaining.trim() === '0';
    const hasRetryAfter = headers.retryAfter !== null && headers.retryAfter.trim() !== '';
    const detailMentionsRateLimit = RATE_LIMIT_MESSAGE.test(detail);
    if (remainingExhausted || hasRetryAfter || detailMentionsRateLimit) {
      return failureResult(status, 'rate-limit', 'GitHub rate limit reached.', {
        detail,
        token,
        headers,
      });
    }
    return failureResult(
      status,
      'forbidden',
      'GitHub denied access; check the contents permission, branch access, or SSO authorization.',
      { detail, token },
    );
  }
  if (status === 404) {
    return failureResult(
      status,
      'not-found',
      'Repository not found; check the owner, repo, branch, and token access.',
      { detail, token },
    );
  }
  if (status === 409) {
    return failureResult(
      status,
      'conflict',
      'File already exists or a conflict occurred; nothing was overwritten. Retry with a new id.',
      { detail, token },
    );
  }
  if (status === 422) {
    return failureResult(status, 'invalid', 'GitHub rejected the bookmark record as invalid.', {
      detail,
      token,
    });
  }
  if (status === 429) {
    return failureResult(status, 'rate-limit', 'GitHub rate limit reached.', {
      detail,
      token,
      headers,
    });
  }
  if (status >= 500) {
    return failureResult(
      status,
      'server',
      'The request outcome is unknown; check the repository before retrying.',
      { detail, token },
    );
  }
  return failureResult(
    status,
    'unexpected',
    `Unexpected GitHub response (status ${status}); outcome unknown. Check the repository before retrying.`,
    { detail, token },
  );
}

export async function putBookmark({
  fetchImpl,
  owner,
  repo,
  branch,
  token,
  record,
  timeoutMs = REQUEST_TIMEOUT_MS,
}) {
  const path = dataPathFor(record);
  const { url, init } = buildPutBookmarkRequest({ owner, repo, branch, token, record });
  const controller = new AbortController();
  const timeoutToken = Symbol('timeout');
  let timedOut = false;
  let resolveTimeout;
  const timeoutPromise = new Promise((resolve) => {
    resolveTimeout = resolve;
  });
  const timer = setTimeout(() => {
    timedOut = true;
    clearTimeout(timer);
    controller.abort();
    resolveTimeout(timeoutToken);
  }, timeoutMs);

  try {
    let fetchOutcome;
    try {
      const fetchPromise = Promise.resolve(fetchImpl(url, { ...init, signal: controller.signal }));
      fetchOutcome = fetchPromise.then(
        (response) => ({ response }),
        (error) => ({ error, failed: true }),
      );
    } catch (error) {
      fetchOutcome = Promise.resolve({ error, failed: true });
    }

    const outcome = await Promise.race([fetchOutcome, timeoutPromise]);
    if (outcome === timeoutToken || timedOut) {
      return failureResult(
        0,
        'timeout',
        'The request timed out; outcome unknown. Check the repository before retrying.',
        { token },
      );
    }
    if (outcome.failed) {
      if (isAbortError(outcome.error)) {
        return failureResult(
          0,
          'timeout',
          'The request was aborted; outcome unknown. Check the repository before retrying.',
          { token },
        );
      }
      return failureResult(
        0,
        'network',
        'The network request failed; outcome unknown. Check the repository before retrying.',
        { token },
      );
    }

    const failure = await handleResponse(outcome.response, token);
    if (failure !== null) {
      return failure;
    }
    return { ok: true, status: 201, path };
  } finally {
    clearTimeout(timer);
  }
}
