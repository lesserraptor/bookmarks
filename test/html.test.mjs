import test from 'node:test';
import assert from 'node:assert/strict';

import { escapeHtml, escapeXml, assertSafeHttpUrl } from '../scripts/lib/html.js';

test('escapeHtml escapes HTML text and attribute metacharacters', () => {
  assert.equal(
    escapeHtml('<script>alert("x") & \'y\'</script>'),
    '&lt;script&gt;alert(&quot;x&quot;) &amp; &#39;y&#39;&lt;/script&gt;',
  );
  assert.equal(escapeHtml('&amp;'), '&amp;amp;');
  assert.equal(escapeHtml(''), '');
  assert.equal(escapeHtml('plain café 日本語 🚀'), 'plain café 日本語 🚀');
});

test('escapeXml escapes XML text and attribute metacharacters', () => {
  assert.equal(
    escapeXml('a & b < c > d "e" \'f\''),
    'a &amp; b &lt; c &gt; d &quot;e&quot; &apos;f&apos;',
  );
  assert.equal(escapeXml('&lt;'), '&amp;lt;');
  assert.equal(escapeXml(''), '');
  assert.equal(escapeXml('non-ASCII café 日本語 🚀'), 'non-ASCII café 日本語 🚀');
});

test('escapeHtml and escapeXml reject XML 1.0 forbidden characters', () => {
  for (const value of ['bad\u0000', 'bad\u000b', 'bad\u001f', 'bad\uFFFE', 'bad\uD800']) {
    assert.throws(() => escapeHtml(value));
    assert.throws(() => escapeXml(value));
  }
});

test('assertSafeHttpUrl canonicalizes safe http(s) URLs', () => {
  assert.equal(assertSafeHttpUrl('https://example.com/a?x=1&y=2'), 'https://example.com/a?x=1&y=2');
  assert.equal(assertSafeHttpUrl('HTTP://EXAMPLE.COM:80'), 'http://example.com/');
  assert.equal(assertSafeHttpUrl('https://example.com'), 'https://example.com/');
});

test('assertSafeHttpUrl rejects unsafe and malformed URLs', () => {
  const invalid = [
    undefined,
    null,
    42,
    '',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'about:blank',
    'ftp://example.com/',
    '//example.com/',
    '/relative',
    'https://user:pass@example.com/',
    'https://user@example.com/',
    'https://example.com/a\nb',
    ' https://example.com/',
  ];
  for (const value of invalid) {
    assert.throws(() => assertSafeHttpUrl(value), undefined, `expected rejection for ${JSON.stringify(value)}`);
  }
});
