function compareIds(a, b) {
  if (a.id === b.id) {
    return 0;
  }
  return a.id < b.id ? -1 : 1;
}

export function filterBookmarks(bookmarks, options = {}) {
  const { query = '', tag = '' } = options ?? {};
  const normalizedQuery = String(query ?? '').trim().toLowerCase();
  const normalizedTag = String(tag ?? '').trim().toLowerCase();
  return bookmarks.filter((bookmark) => {
    const tags = Array.isArray(bookmark.tags) ? bookmark.tags : [];
    if (normalizedTag !== '') {
      const matchesTag = tags.some((item) => String(item).toLowerCase() === normalizedTag);
      if (!matchesTag) {
        return false;
      }
    }
    if (normalizedQuery !== '') {
      const haystack = [bookmark.title, bookmark.url, bookmark.note, tags.join(' ')]
        .map((part) => String(part ?? ''))
        .join('\n')
        .toLowerCase();
      if (!haystack.includes(normalizedQuery)) {
        return false;
      }
    }
    return true;
  });
}

export function sortBookmarks(bookmarks, sort = 'newest') {
  const mode = sort === 'oldest' || sort === 'title' ? sort : 'newest';
  const copy = [...bookmarks];
  copy.sort((a, b) => {
    if (mode === 'title') {
      const titleA = String(a.title ?? '').toLowerCase();
      const titleB = String(b.title ?? '').toLowerCase();
      if (titleA !== titleB) {
        return titleA < titleB ? -1 : 1;
      }
      return compareIds(a, b);
    }
    const createdA = String(a.created_at ?? '');
    const createdB = String(b.created_at ?? '');
    if (createdA !== createdB) {
      if (mode === 'oldest') {
        return createdA < createdB ? -1 : 1;
      }
      return createdA < createdB ? 1 : -1;
    }
    return compareIds(a, b);
  });
  return copy;
}

function readCard(card) {
  const titleElement = card.querySelector('.bookmark-title');
  const linkElement = card.querySelector('.bookmark-link');
  const noteElement = card.querySelector('.bookmark-note');
  const tagElements = Array.from(card.querySelectorAll('.tag'));
  return {
    card,
    bookmark: {
      id: card.dataset.id ?? '',
      created_at: card.dataset.createdAt ?? '',
      title: titleElement ? titleElement.textContent ?? '' : '',
      url: linkElement ? linkElement.getAttribute('href') ?? '' : '',
      note: noteElement ? noteElement.textContent ?? '' : '',
      tags: tagElements.map((tagElement) => tagElement.textContent ?? ''),
    },
  };
}

function initApp() {
  const list = document.getElementById('bookmark-list');
  if (!list) {
    return;
  }
  const entries = Array.from(list.querySelectorAll('.bookmark')).map(readCard);
  const entryByBookmark = new Map(entries.map((entry) => [entry.bookmark, entry]));
  const bookmarks = entries.map((entry) => entry.bookmark);
  const search = document.getElementById('search');
  const tagFilter = document.getElementById('tag-filter');
  const sortControl = document.getElementById('sort');
  const resultCount = document.getElementById('result-count');
  const emptyState = document.getElementById('empty-state');

  function applyFilters() {
    const filtered = filterBookmarks(bookmarks, {
      query: search ? search.value : '',
      tag: tagFilter ? tagFilter.value : '',
    });
    const sorted = sortBookmarks(filtered, sortControl ? sortControl.value : 'newest');
    const visible = new Set(sorted);
    for (const entry of entries) {
      entry.card.hidden = !visible.has(entry.bookmark);
    }
    for (const bookmark of sorted) {
      const entry = entryByBookmark.get(bookmark);
      if (entry) {
        list.append(entry.card);
      }
    }
    if (resultCount) {
      resultCount.textContent = sorted.length === 1 ? '1 bookmark' : `${sorted.length} bookmarks`;
    }
    if (emptyState) {
      emptyState.hidden = sorted.length > 0;
      emptyState.textContent = bookmarks.length === 0 ? 'No bookmarks yet.' : 'No bookmarks match your search.';
    }
  }

  if (search) {
    search.addEventListener('input', applyFilters);
  }
  if (tagFilter) {
    tagFilter.addEventListener('change', applyFilters);
  }
  if (sortControl) {
    sortControl.addEventListener('change', applyFilters);
  }
  applyFilters();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }
}
