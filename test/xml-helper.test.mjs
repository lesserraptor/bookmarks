import test from 'node:test';
import assert from 'node:assert/strict';
import { assertWellFormedXml } from './helpers/xml.mjs';

test('assertWellFormedXml rejects malformed XML documents', () => {
  const malformed = [
    ['raw ampersand in text', '<root>Tom & Jerry</root>'],
    ['mismatched closing tag', '<root><a></b></root>'],
    ['unclosed element', '<root><a>'],
    ['raw less-than inside attribute value', '<root attr="x<y"/>'],
    ['duplicate attributes', '<root a="1" a="2"/>'],
    ['forbidden control character', '<root>\u0001</root>'],
    ['lone surrogate', '<root>\uD800</root>'],
  ];
  for (const [label, xml] of malformed) {
    assert.throws(() => assertWellFormedXml(xml), Error, label);
  }
});

test('assertWellFormedXml rejects non-string input', () => {
  for (const value of [null, undefined, 42, ['<root/>']]) {
    assert.throws(() => assertWellFormedXml(value), TypeError);
  }
});

test('assertWellFormedXml accepts a valid Atom-ish document', () => {
  const document = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">
  <title type="text">Example &amp; &lt;Page&gt; &#169; &#x1F680;</title>
  <link rel="self" type="application/atom+xml" href="https://example.com/feed.xml"/>
  <entry>
    <id>urn:uuid:11111111-1111-4111-8111-111111111111</id>
    <media:thumbnail url="https://example.com/a.png"/>
    <!-- comment -->
    <summary><![CDATA[Café 日本語 🚀]]></summary>
  </entry>
</feed>`;
  assert.equal(assertWellFormedXml(document), document);
});
