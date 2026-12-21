import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { filterBookmarks, sortBookmarks } from '../site/app.js';

const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-9222-222222222222';
const ID3 = '33333333-3333-4333-8333-333333333333';
const ID4 = '44444444-4444-4444-8444-444444444444';

const bookmarks = [
  {
    id: ID1,
    title: 'Alpha Guide',
    url: 'https://example.com/alpha',
    note: 'First note about apples',
    tags: ['web dev', 'reference'],
    created_at: '2026-12-20T12:00:00.000Z',
  },
  {
    id: ID2,
    title: 'Beta & Beyond',
    url: 'https://example.org/beta?x=1',
    note: 'Second note',
    tags: ['reading'],
    created_at: '2026-12-21T12:00:00.000Z',
  },
  {
    id: ID3,
    title: 'Gamma',
    url: 'https://example.net/gamma',
    note: '',
    tags: ['web dev'],
    created_at: '2026-12-19T12:00:00.000Z',
  },
];

test('filterBookmarks matches case-insensitive substrings across title, URL, note, and tags', () => {
  assert.equal(filterBookmarks(bookmarks, {}).length, 3);
  assert.equal(filterBookmarks(bookmarks, { query: '   ' }).length, 3);
  assert.deepEqual(filterBookmarks(bookmarks, { query: 'ALPHA' }).map((item) => item.id), [ID1]);
  assert.deepEqual(filterBookmarks(bookmarks, { query: 'first note' }).map((item) => item.id), [ID1]);
  assert.deepEqual(filterBookmarks(bookmarks, { query: 'example.net' }).map((item) => item.id), [ID3]);
  assert.deepEqual(filterBookmarks(bookmarks, { query: 'reference' }).map((item) => item.id), [ID1]);
  assert.deepEqual(filterBookmarks(bookmarks, { query: 'beta & beyond' }).map((item) => item.id), [ID2]);
  assert.deepEqual(filterBookmarks(bookmarks, { query: '.*' }), []);
  assert.deepEqual(filterBookmarks(bookmarks, { query: '  GAMMA  ' }).map((item) => item.id), [ID3]);
});

test('filterBookmarks applies tag filters and combines them with search queries', () => {
  assert.deepEqual(filterBookmarks(bookmarks, { tag: 'web dev' }).map((item) => item.id), [ID1, ID3]);
  assert.deepEqual(filterBookmarks(bookmarks, { tag: ' Web Dev ' }).map((item) => item.id), [ID1, ID3]);
  assert.deepEqual(filterBookmarks(bookmarks, { tag: 'missing' }), []);
  assert.deepEqual(filterBookmarks(bookmarks, { query: 'note', tag: 'web dev' }).map((item) => item.id), [ID1]);
  assert.deepEqual(filterBookmarks(bookmarks, { query: 'beta', tag: 'web dev' }), []);
  assert.deepEqual(filterBookmarks(bookmarks, { tag: '' }).map((item) => item.id), [ID1, ID2, ID3]);
});

test('filterBookmarks does not mutate its input', () => {
  const snapshot = structuredClone(bookmarks);
  const filtered = filterBookmarks(bookmarks, { query: 'alpha', tag: 'web dev' });
  assert.notEqual(filtered, bookmarks);
  assert.deepEqual(bookmarks, snapshot);
});

test('sortBookmarks orders newest, oldest, and title without mutating input', () => {
  const snapshot = structuredClone(bookmarks);

  assert.deepEqual(sortBookmarks(bookmarks, 'newest').map((item) => item.id), [ID2, ID1, ID3]);
  assert.deepEqual(sortBookmarks(bookmarks, 'oldest').map((item) => item.id), [ID3, ID1, ID2]);
  assert.deepEqual(sortBookmarks(bookmarks).map((item) => item.id), [ID2, ID1, ID3]);
  assert.deepEqual(bookmarks, snapshot);
  assert.notEqual(sortBookmarks(bookmarks, 'newest'), bookmarks);

  const titleItems = [
    { ...bookmarks[0], id: ID1, title: 'banana' },
    { ...bookmarks[1], id: ID2, title: 'Apple' },
    { ...bookmarks[2], id: ID3, title: 'cherry' },
  ];
  assert.deepEqual(sortBookmarks(titleItems, 'title').map((item) => item.title), ['Apple', 'banana', 'cherry']);
});

test('sortBookmarks uses id ascending as a deterministic tie breaker', () => {
  const tied = [
    { ...bookmarks[0], id: ID4, title: 'Same title', created_at: '2026-12-20T12:00:00.000Z' },
    { ...bookmarks[0], id: ID1, title: 'Same title', created_at: '2026-12-20T12:00:00.000Z' },
    { ...bookmarks[0], id: ID3, title: 'same title', created_at: '2026-12-20T12:00:00.000Z' },
  ];
  assert.deepEqual(sortBookmarks(tied, 'newest').map((item) => item.id), [ID1, ID3, ID4]);
  assert.deepEqual(sortBookmarks(tied, 'oldest').map((item) => item.id), [ID1, ID3, ID4]);
  assert.deepEqual(sortBookmarks(tied, 'title').map((item) => item.id), [ID1, ID3, ID4]);
});

test('site/app.js never builds HTML strings or makes network requests', async () => {
  const source = await readFile(new URL('../site/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval|Function)\b/);
  assert.doesNotMatch(source, /\bfetch\s*\(/);
  assert.match(source, /textContent/);
  assert.match(source, /hidden/);
});
