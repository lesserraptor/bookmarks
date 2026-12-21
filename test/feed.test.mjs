import test from 'node:test';
import assert from 'node:assert/strict';

import { generateFeed, normalizeBaseUrl } from '../scripts/lib/feed.js';
import { assertWellFormedXml } from './helpers/xml.mjs';

const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const ID3 = '33333333-3333-4333-9333-333333333333';

const config = {
  title: 'Bookmarks <&> "Stuff"',
  description: 'A <curated> & "safe" feed',
  author: 'A. Author & Co',
};

function makeRecord(overrides = {}) {
  return {
    id: ID1,
    url: 'https://example.com/a?x=1&y=2',
    title: 'Fish & <Chips> "quoted"',
    note: '',
    tags: ['web dev', 'reference'],
    created_at: '2026-12-20T12:00:00.000Z',
    updated_at: '2026-12-20T12:30:00.000Z',
    ...overrides,
  };
}

function linkTag(xml, rel, href) {
  return new RegExp(
    `<link\\b(?=[^>]*\\brel="${rel}")(?=[^>]*\\bhref="${href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}")[^>]*\\/?>`,
  ).test(xml);
}

function extractEntries(xml) {
  return xml.match(/<entry\b[\s\S]*?<\/entry>/g) ?? [];
}

test('normalizeBaseUrl canonicalizes and strips trailing slashes', () => {
  assert.equal(normalizeBaseUrl('https://example.github.io/bookmarks'), 'https://example.github.io/bookmarks');
  assert.equal(normalizeBaseUrl('https://example.github.io/bookmarks/'), 'https://example.github.io/bookmarks');
  assert.equal(normalizeBaseUrl('https://example.github.io/bookmarks///'), 'https://example.github.io/bookmarks');
  assert.equal(normalizeBaseUrl('HTTPS://Example.COM:443/'), 'https://example.com');
  assert.equal(normalizeBaseUrl('https://example.com/My%20Site/'), 'https://example.com/My%20Site');
  assert.equal(normalizeBaseUrl('https://example.com/a/../b'), 'https://example.com/b');
});

test('normalizeBaseUrl rejects invalid, credentialed, query, and hash URLs', () => {
  const invalid = [
    undefined,
    null,
    42,
    '',
    'javascript:alert(1)',
    'ftp://example.com/',
    '//example.com/',
    '/bookmarks',
    'https://user:pass@example.com/',
    'https://user@example.com/',
    'https://example.com/?a=1',
    'https://example.com/#frag',
    ' https://example.com/',
    'https://example.com/a b',
  ];
  for (const value of invalid) {
    assert.throws(() => normalizeBaseUrl(value), undefined, `expected rejection for ${JSON.stringify(value)}`);
  }
});

test('generateFeed renders a well-formed empty feed with epoch updated and stable absolute identity', () => {
  const xml = generateFeed([], { baseUrl: 'https://example.github.io/bookmarks/', config });
  assertWellFormedXml(xml);
  assert.match(xml, /^\s*<\?xml version="1\.0" encoding="utf-8"\?>/);
  assert.match(xml, /<feed\b[^>]*xmlns="http:\/\/www\.w3\.org\/2005\/Atom"/);
  assert.match(xml, /<id>https:\/\/example\.github\.io\/bookmarks<\/id>/);
  assert.match(xml, /<title>Bookmarks &lt;&amp;&gt; &quot;Stuff&quot;<\/title>/);
  assert.match(xml, /<subtitle>A &lt;curated&gt; &amp; &quot;safe&quot; feed<\/subtitle>/);
  assert.match(xml, /<author>\s*<name>A\. Author &amp; Co<\/name>\s*<\/author>/);
  assert.equal(linkTag(xml, 'self', 'https://example.github.io/bookmarks/feed.xml'), true);
  assert.equal(linkTag(xml, 'alternate', 'https://example.github.io/bookmarks/'), true);
  assert.match(xml, /<updated>1970-01-01T00:00:00\.000Z<\/updated>/);
  assert.doesNotMatch(xml, /<entry\b/);
});

test('generateFeed orders entries by created_at desc then id and maps every field', () => {
  const record1 = makeRecord({
    id: ID1,
    url: 'https://example.com/a?x=1&y=2',
    title: 'Fish & <Chips> "quoted"',
    note: '',
    tags: [],
    created_at: '2026-12-20T12:00:00.000Z',
    updated_at: '2026-12-21T00:00:00.000Z',
  });
  const record2 = makeRecord({
    id: ID2,
    url: 'https://example.com/two?x=1&y=2',
    title: 'Line <two> & "quoted"',
    note: 'Line <1> & "two" \'three\'',
    tags: ['web dev', 'reference'],
    created_at: '2026-12-20T12:00:00.000Z',
    updated_at: '2026-12-20T12:00:00.000Z',
  });
  const record3 = makeRecord({
    id: ID3,
    url: 'https://example.com/three',
    title: 'Café 日本語 🚀',
    note: 'Non-ASCII note é ü 日本語 🚀',
    tags: ['reading'],
    created_at: '2026-12-19T00:00:00.000Z',
    updated_at: '2026-12-22T00:00:00.000Z',
  });

  const xml = generateFeed([record3, record2, record1], {
    baseUrl: 'https://example.github.io/bookmarks',
    config,
  });
  assertWellFormedXml(xml);

  const entries = extractEntries(xml);
  assert.equal(entries.length, 3);

  assert.match(entries[0], new RegExp(`<id>urn:uuid:${ID1}</id>`));
  assert.match(entries[0], /<title>Fish &amp; &lt;Chips&gt; &quot;quoted&quot;<\/title>/);
  assert.match(entries[0], /<published>2026-12-20T12:00:00\.000Z<\/published>/);
  assert.match(entries[0], /<updated>2026-12-21T00:00:00\.000Z<\/updated>/);
  assert.doesNotMatch(entries[0], /<summary\b/);
  assert.doesNotMatch(entries[0], /<category\b/);

  assert.match(entries[1], new RegExp(`<id>urn:uuid:${ID2}</id>`));
  assert.match(entries[1], /<title>Line &lt;two&gt; &amp; &quot;quoted&quot;<\/title>/);
  assert.match(entries[1], /<summary>Line &lt;1&gt; &amp; &quot;two&quot; &apos;three&apos;<\/summary>/);
  assert.match(entries[1], /<published>2026-12-20T12:00:00\.000Z<\/published>/);
  assert.match(entries[1], /<updated>2026-12-20T12:00:00\.000Z<\/updated>/);
  assert.match(entries[1], /<category\b[^>]*\bterm="web dev"[^>]*\/?>/);
  assert.match(entries[1], /<category\b[^>]*\bterm="reference"[^>]*\/?>/);

  assert.match(entries[2], new RegExp(`<id>urn:uuid:${ID3}</id>`));
  assert.match(entries[2], /<title>Café 日本語 🚀<\/title>/);
  assert.match(entries[2], /<summary>Non-ASCII note é ü 日本語 🚀<\/summary>/);
  assert.match(entries[2], /<published>2026-12-19T00:00:00\.000Z<\/published>/);

  for (const entry of entries) {
    assert.match(entry, /<link\b[^>]*\brel="alternate"[^>]*\bhref="[^"]+"[^>]*\/?>/);
  }
  assert.match(entries[0], /href="https:\/\/example\.com\/a\?x=1&amp;y=2"/);
  assert.match(entries[1], /href="https:\/\/example\.com\/two\?x=1&amp;y=2"/);
  assert.match(entries[2], /href="https:\/\/example\.com\/three"/);

  assert.match(xml, /<updated>2026-12-22T00:00:00\.000Z<\/updated>/);
});

test('generateFeed keeps entry ids and ordering stable across different base URLs', () => {
  const record1 = makeRecord({ id: ID1, created_at: '2026-12-20T12:00:00.000Z', updated_at: '2026-12-20T12:00:00.000Z' });
  const record2 = makeRecord({ id: ID2, created_at: '2026-12-19T12:00:00.000Z', updated_at: '2026-12-19T12:00:00.000Z' });

  const first = generateFeed([record2, record1], { baseUrl: 'https://a.example/bookmarks', config });
  const second = generateFeed([record1, record2], { baseUrl: 'https://b.example/other/', config });
  assertWellFormedXml(first);
  assertWellFormedXml(second);

  const ids = (xml) => extractEntries(xml).map((entry) => entry.match(/<id>([^<]+)<\/id>/)?.[1]);
  assert.deepEqual(ids(first), [`urn:uuid:${ID1}`, `urn:uuid:${ID2}`]);
  assert.deepEqual(ids(second), ids(first));
  assert.match(first, /<id>https:\/\/a\.example\/bookmarks<\/id>/);
  assert.match(second, /<id>https:\/\/b\.example\/other<\/id>/);
  assert.equal(linkTag(first, 'self', 'https://a.example/bookmarks/feed.xml'), true);
  assert.equal(linkTag(second, 'alternate', 'https://b.example/other/'), true);
});

test('generateFeed refuses unsafe bookmark URLs', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd', 'https://user:pass@example.com/']) {
    assert.throws(() => generateFeed([makeRecord({ url })], {
      baseUrl: 'https://example.github.io/bookmarks',
      config,
    }));
  }
});

test('generateFeed escapes hostile config values', () => {
  const xml = generateFeed([], {
    baseUrl: 'https://example.com',
    config: {
      title: '"><script>alert(1)</script>',
      description: 'x & y < z',
      author: '<b>Author</b> & "Co"',
    },
  });
  assertWellFormedXml(xml);
  assert.doesNotMatch(xml, /<script>alert/);
  assert.match(xml, /<title>&quot;&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/title>/);
  assert.match(xml, /<name>&lt;b&gt;Author&lt;\/b&gt; &amp; &quot;Co&quot;<\/name>/);
});
