export const LIMITS = Object.freeze({
  maxUrlLength: 2048,
  maxTitleLength: 300,
  maxNoteLength: 2000,
  maxTags: 20,
  maxTagLength: 50,
  maxFileBytes: 65536,
});

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const HTTP_PREFIX = /^https?:\/\//i;
const URL_FORBIDDEN_WHITESPACE = /[\s\u0000-\u001f\u007f]/;
const CREDENTIAL_AUTHORITY = /^https?:\/\/[^/?#]*@/i;
const TITLE_CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const TAG_CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const TAG_COMMA = /,/;
const WHITESPACE_RUN = /\s+/gu;

const RECORD_KEYS = Object.freeze([
  'id',
  'url',
  'title',
  'note',
  'tags',
  'created_at',
  'updated_at',
]);

export function hasXmlForbiddenChars(value) {
  if (typeof value !== 'string') {
    return false;
  }
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) {
      return true;
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        return true;
      }
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
    if (code === 0xfffe || code === 0xffff) {
      return true;
    }
  }
  return false;
}

export function validateId(value) {
  if (typeof value !== 'string' || !UUID_V4.test(value)) {
    return { ok: false, error: 'id must be a lowercase UUID v4' };
  }
  return { ok: true, value };
}

export function validateUrl(value) {
  if (typeof value !== 'string' || value.length === 0) {
    return { ok: false, error: 'url must be a non-empty string' };
  }
  if (URL_FORBIDDEN_WHITESPACE.test(value)) {
    return { ok: false, error: 'url must not contain whitespace or control characters' };
  }
  if (!HTTP_PREFIX.test(value)) {
    return { ok: false, error: 'url must start with http:// or https://' };
  }
  if (CREDENTIAL_AUTHORITY.test(value)) {
    return { ok: false, error: 'url must not contain credentials' };
  }
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false, error: 'url is not a valid absolute URL' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'url must use http or https' };
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return { ok: false, error: 'url must not contain credentials' };
  }
  const canonical = parsed.href;
  if (canonical.length > LIMITS.maxUrlLength) {
    return {
      ok: false,
      error: `url is too long: canonical length ${canonical.length} exceeds ${LIMITS.maxUrlLength}`,
    };
  }
  return { ok: true, value: canonical };
}

export function validateTitle(value) {
  if (typeof value !== 'string') {
    return { ok: false, error: 'title must be a string' };
  }
  const length = Array.from(value).length;
  if (length < 1 || length > LIMITS.maxTitleLength) {
    return { ok: false, error: `title must be 1-${LIMITS.maxTitleLength} characters long` };
  }
  if (TITLE_CONTROL.test(value) || hasXmlForbiddenChars(value)) {
    return { ok: false, error: 'title must be a single line without control or forbidden characters' };
  }
  return { ok: true, value };
}

export function validateNote(value) {
  if (typeof value !== 'string') {
    return { ok: false, error: 'note must be a string' };
  }
  const length = Array.from(value).length;
  if (length > LIMITS.maxNoteLength) {
    return { ok: false, error: `note must be at most ${LIMITS.maxNoteLength} characters long` };
  }
  if (hasXmlForbiddenChars(value)) {
    return { ok: false, error: 'note contains characters forbidden in XML' };
  }
  return { ok: true, value };
}

export function normalizeTag(value) {
  if (typeof value !== 'string') {
    return { ok: false, error: 'tag must be a string' };
  }
  if (TAG_COMMA.test(value) || TAG_CONTROL.test(value) || hasXmlForbiddenChars(value)) {
    return { ok: false, error: 'tag must not contain commas, control, or forbidden characters' };
  }
  const normalized = value.trim().toLowerCase().replace(WHITESPACE_RUN, ' ');
  if (normalized.length === 0) {
    return { ok: false, error: 'tag must not be empty' };
  }
  const length = Array.from(normalized).length;
  if (length > LIMITS.maxTagLength) {
    return { ok: false, error: `tag must be at most ${LIMITS.maxTagLength} characters long` };
  }
  return { ok: true, value: normalized };
}

function dedupeTags(tags) {
  const seen = new Set();
  const unique = [];
  for (const tag of tags) {
    if (!seen.has(tag)) {
      seen.add(tag);
      unique.push(tag);
    }
  }
  if (unique.length > LIMITS.maxTags) {
    return { ok: false, error: `tags must contain at most ${LIMITS.maxTags} unique tags` };
  }
  return { ok: true, value: unique };
}

export function parseTags(input) {
  if (typeof input === 'string') {
    const normalized = [];
    for (const segment of input.split(',')) {
      if (segment.trim() === '') {
        continue;
      }
      const result = normalizeTag(segment);
      if (!result.ok) {
        return result;
      }
      normalized.push(result.value);
    }
    return dedupeTags(normalized);
  }
  if (Array.isArray(input)) {
    const normalized = [];
    for (const item of input) {
      const result = normalizeTag(item);
      if (!result.ok) {
        return result;
      }
      normalized.push(result.value);
    }
    return dedupeTags(normalized);
  }
  return { ok: false, error: 'tags must be a comma-separated string or an array' };
}

export function validateTimestamp(value) {
  if (typeof value !== 'string' || !TIMESTAMP.test(value)) {
    return { ok: false, error: 'timestamp must be canonical UTC ISO 8601 with milliseconds' };
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return { ok: false, error: 'timestamp is not a valid date' };
  }
  let iso;
  try {
    iso = date.toISOString();
  } catch {
    return { ok: false, error: 'timestamp is out of range' };
  }
  if (iso !== value) {
    return { ok: false, error: 'timestamp is not a real calendar date' };
  }
  return { ok: true, value };
}

export function deriveDataPath(createdAt, id) {
  const timestamp = validateTimestamp(createdAt);
  if (!timestamp.ok) {
    throw new Error(`invalid created_at: ${timestamp.error}`);
  }
  const identifier = validateId(id);
  if (!identifier.ok) {
    throw new Error(`invalid id: ${identifier.error}`);
  }
  return `${timestamp.value.slice(0, 4)}/${timestamp.value.slice(5, 7)}/${identifier.value}.json`;
}

export function matchesRecordPath(relativePath, createdAt, id) {
  if (typeof relativePath !== 'string') {
    return false;
  }
  const timestamp = validateTimestamp(createdAt);
  if (!timestamp.ok) {
    return false;
  }
  const identifier = validateId(id);
  if (!identifier.ok) {
    return false;
  }
  return relativePath === deriveDataPath(timestamp.value, identifier.value);
}

function validateTagsField(tags) {
  if (!Array.isArray(tags)) {
    return 'tags must be an array';
  }
  if (tags.length > LIMITS.maxTags) {
    return `tags must contain at most ${LIMITS.maxTags} tags`;
  }
  const seen = new Set();
  for (let index = 0; index < tags.length; index += 1) {
    const result = normalizeTag(tags[index]);
    if (!result.ok) {
      return `tags[${index}]: ${result.error}`;
    }
    if (result.value !== tags[index]) {
      return `tags[${index}] must be normalized lowercase without extra whitespace`;
    }
    if (seen.has(result.value)) {
      return `tags[${index}] duplicates tag "${result.value}"`;
    }
    seen.add(result.value);
  }
  return null;
}

const FIELD_VALIDATORS = Object.freeze({
  id: validateId,
  url: validateUrl,
  title: validateTitle,
  note: validateNote,
  created_at: validateTimestamp,
  updated_at: validateTimestamp,
});

export function validateRecord(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['record must be an object'] };
  }
  const errors = [];
  const presentKeys = new Set(Object.keys(raw));
  for (const key of RECORD_KEYS) {
    if (!presentKeys.has(key)) {
      errors.push(`missing required key: ${key}`);
    }
  }
  for (const key of presentKeys) {
    if (!RECORD_KEYS.includes(key)) {
      errors.push(`unknown key: ${key}`);
    }
  }
  for (const key of RECORD_KEYS) {
    if (!presentKeys.has(key)) {
      continue;
    }
    if (key === 'tags') {
      const tagsError = validateTagsField(raw.tags);
      if (tagsError !== null) {
        errors.push(tagsError);
      }
      continue;
    }
    const result = FIELD_VALIDATORS[key](raw[key]);
    if (!result.ok) {
      errors.push(`${key}: ${result.error}`);
      continue;
    }
    if (key === 'url' && result.value !== raw.url) {
      errors.push(`url must be canonical: ${result.value}`);
    }
  }
  if (presentKeys.has('created_at') && presentKeys.has('updated_at')) {
    const created = validateTimestamp(raw.created_at);
    const updated = validateTimestamp(raw.updated_at);
    if (created.ok && updated.ok && updated.value < created.value) {
      errors.push('updated_at must not be earlier than created_at');
    }
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, value: raw };
}

function resolveNow(now) {
  if (now instanceof Date) {
    if (Number.isNaN(now.getTime())) {
      throw new Error('invalid now: Date is invalid');
    }
    let iso;
    try {
      iso = now.toISOString();
    } catch {
      throw new Error('invalid now: Date is out of range');
    }
    const result = validateTimestamp(iso);
    if (!result.ok) {
      throw new Error(`invalid now: ${result.error}`);
    }
    return result.value;
  }
  const result = validateTimestamp(now);
  if (!result.ok) {
    throw new Error(`invalid now: ${result.error}`);
  }
  return result.value;
}

export function buildRecord(input, { id, now } = {}) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('invalid input: expected an object');
  }
  const identifier = validateId(id);
  if (!identifier.ok) {
    throw new Error(`invalid id: ${identifier.error}`);
  }
  const timestamp = resolveNow(now);
  const url = validateUrl(input.url);
  if (!url.ok) {
    throw new Error(`invalid url: ${url.error}`);
  }
  const title = validateTitle(input.title);
  if (!title.ok) {
    throw new Error(`invalid title: ${title.error}`);
  }
  const noteInput = input.note === undefined ? '' : input.note;
  const note = validateNote(noteInput);
  if (!note.ok) {
    throw new Error(`invalid note: ${note.error}`);
  }
  const tagsInput = input.tags === undefined ? [] : input.tags;
  const tags = parseTags(tagsInput);
  if (!tags.ok) {
    throw new Error(`invalid tags: ${tags.error}`);
  }
  return {
    id: identifier.value,
    url: url.value,
    title: title.value,
    note: note.value,
    tags: tags.value,
    created_at: timestamp,
    updated_at: timestamp,
  };
}
