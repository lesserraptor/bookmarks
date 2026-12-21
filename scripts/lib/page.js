import { readFileSync } from 'node:fs';

import { compareRecords } from './data.js';
import { assertSafeHttpUrl, escapeHtml } from './html.js';

const DEFAULT_TEMPLATE = readFileSync(new URL('../../site/index.template.html', import.meta.url), 'utf8');
const PLACEHOLDER = /\{\{(TITLE|DESCRIPTION|AUTHOR|TAG_OPTIONS|BOOKMARKS|COUNT|EMPTY_STATE_HIDDEN)\}\}/g;

function renderCard(record) {
  const safeUrl = assertSafeHttpUrl(record.url);
  const id = escapeHtml(record.id);
  const createdAt = escapeHtml(record.created_at);
  const updatedAt = escapeHtml(record.updated_at);
  const title = escapeHtml(record.title);
  const lines = [];
  lines.push(`<article class="bookmark" data-id="${id}" data-created-at="${createdAt}">`);
  lines.push(
    `  <h2 class="bookmark-title"><a class="bookmark-link" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${title}</a></h2>`,
  );
  if (typeof record.note === 'string' && record.note.length > 0) {
    lines.push(`  <p class="bookmark-note">${escapeHtml(record.note)}</p>`);
  }
  if (Array.isArray(record.tags) && record.tags.length > 0) {
    lines.push('  <ul class="bookmark-tags">');
    for (const tag of record.tags) {
      const escapedTag = escapeHtml(tag);
      lines.push(`    <li class="tag" data-tag="${escapedTag}">${escapedTag}</li>`);
    }
    lines.push('  </ul>');
  }
  lines.push(
    `  <p class="bookmark-meta"><time datetime="${createdAt}">${createdAt}</time> <span aria-hidden="true">·</span> <time datetime="${updatedAt}">${updatedAt}</time></p>`,
  );
  lines.push('</article>');
  return lines.join('\n');
}

function renderTagOptions(records) {
  const uniqueTags = new Set();
  for (const record of records) {
    if (!Array.isArray(record.tags)) {
      continue;
    }
    for (const tag of record.tags) {
      uniqueTags.add(tag);
    }
  }
  return [...uniqueTags]
    .sort((a, b) => a.localeCompare(b))
    .map((tag) => {
      const escapedTag = escapeHtml(tag);
      return `<option value="${escapedTag}">${escapedTag}</option>`;
    })
    .join('');
}

export function renderPage({ records = [], config, template } = {}) {
  const sorted = [...records].sort(compareRecords);
  const cards = sorted.map(renderCard).join('\n');
  const count = sorted.length === 1 ? '1 bookmark' : `${sorted.length} bookmarks`;
  const placeholders = {
    TITLE: escapeHtml(config.title),
    DESCRIPTION: escapeHtml(config.description),
    AUTHOR: escapeHtml(config.author),
    TAG_OPTIONS: renderTagOptions(sorted),
    BOOKMARKS: cards,
    COUNT: count,
    EMPTY_STATE_HIDDEN: sorted.length > 0 ? ' hidden' : '',
  };
  const shell = template ?? DEFAULT_TEMPLATE;
  return shell.replace(PLACEHOLDER, (match, key) => placeholders[key]);
}
