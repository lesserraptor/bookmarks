import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';

import { renderPage } from '../scripts/lib/page.js';
import { escapeHtml } from '../scripts/lib/html.js';

const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-9222-222222222222';
const ID3 = '33333333-3333-4333-8333-333333333333';

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'";

const config = {
  title: 'My <Bookmarks> & "Notes"',
  description: 'Notes & links "curated" <safely>',
  author: 'Ada & Bob',
};

function makeRecord(overrides = {}) {
  return {
    id: ID1,
    url: 'https://example.com/path?a=1&b=2',
    title: 'Example page',
    note: '',
    tags: ['reference'],
    created_at: '2026-12-20T12:34:56.789Z',
    updated_at: '2026-12-20T12:34:56.789Z',
    ...overrides,
  };
}

test('renderPage emits the locked-down CSP, relative assets, feed link, and noscript fallback', () => {
  const html = renderPage({ records: [makeRecord()], config });
  assert.match(html, /^<!DOCTYPE html>/i);
  assert.match(html, /<meta charset="utf-8">/i);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/i);
  assert.ok(html.includes(`<meta http-equiv="Content-Security-Policy" content="${CSP}">`));
  assert.match(html, /<link rel="stylesheet" href="\.\/styles\.css">/);
  assert.match(html, /<link rel="icon" href="\.\/favicon\.ico">/);
  assert.match(html, /<script type="module" src="\.\/app\.js"><\/script>/);
  assert.match(html, /<link[^>]*rel="alternate"[^>]*href="\.\/feed\.xml"[^>]*>/);
  assert.match(html, /<noscript>[\s\S]*<\/noscript>/);
  assert.match(html, /<title>My &lt;Bookmarks&gt; &amp; &quot;Notes&quot;<\/title>/);
  assert.ok(html.includes('content="Notes &amp; links &quot;curated&quot; &lt;safely&gt;"'));
  assert.ok(html.includes('Ada &amp; Bob'));
  assert.doesNotMatch(html, /<style\b/i);
  assert.doesNotMatch(html, /\sstyle=/i);
});

test('renderPage escapes hostile bookmark fields and re-asserts safe hrefs', () => {
  const hostile = makeRecord({
    id: ID1,
    url: 'https://example.com/path?a=1&b=2',
    title: '"><script>alert(\'x\')</script> Hostile & "quoted"',
    note: '<img src=x onerror=alert(1)> & "q"',
    tags: ['web dev', '<b>bold</b>', 'a&b'],
    created_at: '2026-12-20T12:34:56.789Z',
    updated_at: '2026-12-20T13:00:00.000Z',
  });
  const older = makeRecord({
    id: ID2,
    url: 'https://example.org/older',
    title: 'Older page',
    tags: [],
    created_at: '2026-12-19T00:00:00.000Z',
    updated_at: '2026-12-19T00:00:00.000Z',
  });

  const html = renderPage({ records: [older, hostile], config });

  assert.doesNotMatch(html, /<script>alert/);
  assert.doesNotMatch(html, /<img\b/);
  assert.doesNotMatch(html, /<b>bold<\/b>/);
  assert.ok(html.includes('&lt;script&gt;alert'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(html.includes('&amp; &quot;q&quot;'));
  assert.ok(html.includes('&lt;b&gt;bold&lt;/b&gt;'));
  assert.ok(html.includes('a&amp;b'));
  assert.ok(html.includes('value="&lt;b&gt;bold&lt;/b&gt;"'));

  assert.equal((html.match(/<article\b/g) ?? []).length, 2);
  assert.ok(html.indexOf('Hostile') < html.indexOf('Older page'));

  const anchors = html.match(/<a\b[^>]*>/g) ?? [];
  const bookmarkAnchor = anchors.find((anchor) => anchor.includes('href="https://example.com/path?a=1&amp;b=2"'));
  assert.ok(bookmarkAnchor);
  assert.match(bookmarkAnchor, /\btarget="_blank"/);
  assert.match(bookmarkAnchor, /\brel="noopener noreferrer"/);
  assert.ok(html.includes('datetime="2026-12-20T13:00:00.000Z"'));
  assert.ok(html.includes('datetime="2026-12-20T12:34:56.789Z"'));
  assert.ok(html.includes('2026-12-20T12:34:56.789Z'));
});

test('renderPage renders functional controls and sorted unique tag options', () => {
  const records = [
    makeRecord({ id: ID1, title: 'One', tags: ['beta', 'alpha'], created_at: '2026-12-20T00:00:00.000Z', updated_at: '2026-12-20T00:00:00.000Z' }),
    makeRecord({ id: ID2, title: 'Two', tags: ['web dev', 'alpha', 'beta'], created_at: '2026-12-19T00:00:00.000Z', updated_at: '2026-12-19T00:00:00.000Z' }),
  ];
  const html = renderPage({ records, config });

  assert.match(html, /<input\b[^>]*\bid="search"[^>]*\btype="search"[^>]*>/);
  assert.match(html, /<select\b[^>]*\bid="tag-filter"[^>]*>/);
  assert.match(html, /<select\b[^>]*\bid="sort"[^>]*>/);
  assert.match(html, /<div\b[^>]*\bid="bookmark-list"[^>]*>/);
  assert.match(html, /<p\b[^>]*\bid="result-count"[^>]*>/);
  assert.match(html, /<p\b[^>]*\bid="empty-state"[^>]*\bhidden\b[^>]*>/);

  const tagSelect = html.match(/<select\b[^>]*\bid="tag-filter"[^>]*>([\s\S]*?)<\/select>/)?.[1] ?? '';
  assert.match(tagSelect, /<option value="">All tags<\/option>/);
  const tagValues = [...tagSelect.matchAll(/<option\b[^>]*\bvalue="([^"]*)"/g)].map((match) => match[1]);
  assert.deepEqual(tagValues, ['', 'alpha', 'beta', 'web dev']);

  const sortSelect = html.match(/<select\b[^>]*\bid="sort"[^>]*>([\s\S]*?)<\/select>/)?.[1] ?? '';
  assert.match(sortSelect, /<option\b[^>]*\bvalue="newest"[^>]*\bselected\b[^>]*>/);
  assert.match(sortSelect, /<option\b[^>]*\bvalue="oldest"[^>]*>/);
  assert.match(sortSelect, /<option\b[^>]*\bvalue="title"[^>]*>/);
});

test('renderPage renders a visible empty state and no cards for an empty data set', () => {
  const html = renderPage({ records: [], config });
  assert.equal((html.match(/<article\b/g) ?? []).length, 0);
  assert.match(html, /<p\b[^>]*\bid="empty-state"(?![^>]*\bhidden\b)[^>]*>[\s\S]*No bookmarks yet\.[\s\S]*<\/p>/);
  assert.ok(html.includes('0 bookmarks'));
  assert.match(html, /<noscript>[\s\S]*<\/noscript>/);
});

test('renderPage throws instead of emitting unsafe URLs', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd', 'https://user:pass@example.com/']) {
    assert.throws(() => renderPage({ records: [makeRecord({ url })], config }));
  }
});

test('renderPage supports overriding the shell template without re-expanding user content', () => {
  const template = '<!DOCTYPE html><html><body><h1>{{TITLE}}</h1><main>{{BOOKMARKS}}</main><p>{{DESCRIPTION}}</p></body></html>';
  const record = makeRecord({ title: '{{DESCRIPTION}}' });
  const html = renderPage({ records: [record], config, template });

  assert.ok(html.includes(`<h1>${escapeHtml(config.title)}</h1>`));
  assert.ok(html.includes('{{DESCRIPTION}}'));
  assert.equal((html.match(/Notes &amp; links/g) ?? []).length, 1);
  assert.doesNotMatch(html, /\{\{TITLE\}\}/);
});

test('site template, config, and stylesheet satisfy the static shell contract', async () => {
  const template = await readFile(new URL('../site/index.template.html', import.meta.url), 'utf8');
  assert.ok(template.includes(CSP));
  for (const placeholder of ['{{TITLE}}', '{{DESCRIPTION}}', '{{AUTHOR}}', '{{TAG_OPTIONS}}', '{{BOOKMARKS}}']) {
    assert.ok(template.includes(placeholder), `template missing ${placeholder}`);
  }
  assert.match(template, /href="\.\/styles\.css"/);
  assert.match(template, /<link rel="icon" href="\.\/favicon\.ico">/);
  assert.match(template, /src="\.\/app\.js"/);
  assert.match(template, /href="\.\/feed\.xml"/);
  assert.match(template, /<noscript>/);
  assert.match(template, /\bid="search"/);
  assert.match(template, /\bid="tag-filter"/);
  assert.match(template, /\bid="sort"/);
  assert.match(template, /\bid="empty-state"/);

  const configJson = JSON.parse(await readFile(new URL('../site/config.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(configJson).sort(), ['author', 'description', 'title']);
  for (const key of ['title', 'description', 'author']) {
    assert.equal(typeof configJson[key], 'string');
    assert.ok(configJson[key].trim().length > 0);
  }

  const css = await readFile(new URL('../site/styles.css', import.meta.url), 'utf8');
  assert.ok(css.trim().length > 0);
  assert.match(css, /\[hidden\]/);

  const faviconStats = await stat(new URL('../site/favicon.ico', import.meta.url));
  assert.ok(faviconStats.isFile());
  assert.ok(faviconStats.size > 0);
});
