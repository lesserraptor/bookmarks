import { compareRecords } from './data.js';
import { assertSafeHttpUrl, escapeXml } from './html.js';

const HTTP_PREFIX = /^https?:\/\//i;
const URL_FORBIDDEN_WHITESPACE = /[\s\u0000-\u001f\u007f]/;
const CREDENTIAL_AUTHORITY = /^https?:\/\/[^/?#]*@/i;
const EPOCH = '1970-01-01T00:00:00.000Z';

export function normalizeBaseUrl(input) {
  if (typeof input !== 'string' || input.length === 0) {
    throw new Error('base URL must be a non-empty string');
  }
  if (URL_FORBIDDEN_WHITESPACE.test(input)) {
    throw new Error('base URL must not contain whitespace or control characters');
  }
  if (!HTTP_PREFIX.test(input)) {
    throw new Error('base URL must start with http:// or https://');
  }
  if (CREDENTIAL_AUTHORITY.test(input)) {
    throw new Error('base URL must not contain credentials');
  }
  if (input.includes('?') || input.includes('#')) {
    throw new Error('base URL must not contain a query or hash');
  }
  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    throw new Error('base URL is not a valid absolute URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('base URL must use http or https');
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error('base URL must not contain credentials');
  }
  if (parsed.search !== '' || parsed.hash !== '') {
    throw new Error('base URL must not contain a query or hash');
  }
  const stripped = parsed.href.replace(/\/+$/, '');
  if (stripped.length === 0) {
    throw new Error('base URL is invalid');
  }
  return stripped;
}

export function generateFeed(records, { baseUrl, config } = {}) {
  if (!Array.isArray(records)) {
    throw new Error('records must be an array');
  }
  if (config === null || typeof config !== 'object') {
    throw new Error('config must be an object');
  }
  const base = normalizeBaseUrl(baseUrl);
  const sorted = [...records].sort(compareRecords);
  let updated = EPOCH;
  if (sorted.length > 0) {
    updated = sorted[0].updated_at;
    for (const record of sorted) {
      if (record.updated_at > updated) {
        updated = record.updated_at;
      }
    }
  }
  const lines = [];
  lines.push('<?xml version="1.0" encoding="utf-8"?>');
  lines.push('<feed xmlns="http://www.w3.org/2005/Atom">');
  lines.push(`  <id>${escapeXml(base)}</id>`);
  lines.push(`  <title>${escapeXml(config.title)}</title>`);
  if (typeof config.description === 'string' && config.description.length > 0) {
    lines.push(`  <subtitle>${escapeXml(config.description)}</subtitle>`);
  }
  lines.push(`  <updated>${escapeXml(updated)}</updated>`);
  lines.push(`  <author><name>${escapeXml(config.author)}</name></author>`);
  lines.push(`  <link rel="self" type="application/atom+xml" href="${escapeXml(`${base}/feed.xml`)}"/>`);
  lines.push(`  <link rel="alternate" type="text/html" href="${escapeXml(`${base}/`)}"/>`);
  for (const record of sorted) {
    lines.push('  <entry>');
    lines.push(`    <id>urn:uuid:${escapeXml(record.id)}</id>`);
    lines.push(`    <title>${escapeXml(record.title)}</title>`);
    const safeUrl = assertSafeHttpUrl(record.url);
    lines.push(`    <link rel="alternate" href="${escapeXml(safeUrl)}"/>`);
    lines.push(`    <published>${escapeXml(record.created_at)}</published>`);
    lines.push(`    <updated>${escapeXml(record.updated_at)}</updated>`);
    if (typeof record.note === 'string' && record.note.length > 0) {
      lines.push(`    <summary>${escapeXml(record.note)}</summary>`);
    }
    const tags = Array.isArray(record.tags) ? record.tags : [];
    for (const tag of tags) {
      lines.push(`    <category term="${escapeXml(tag)}"/>`);
    }
    lines.push('  </entry>');
  }
  lines.push('</feed>');
  return `${lines.join('\n')}\n`;
}
