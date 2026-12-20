import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeUrl,
  findDuplicateTabs,
  closeIfDuplicate,
  closeAllDuplicates
} from '../extension/dedup.js';

function createMockChrome(initialTabs) {
  const tabs = initialTabs.map((t) => ({ ...t }));
  const removed = [];
  const focused = [];

  const chromeApi = {
    tabs: {
      async query(filter = {}) {
        return tabs
          .filter((t) => filter.windowId === undefined || t.windowId === filter.windowId)
          .map((t) => ({ ...t }));
      },
      async remove(ids) {
        for (const id of Array.isArray(ids) ? ids : [ids]) {
          const idx = tabs.findIndex((t) => t.id === id);
          if (idx === -1) throw new Error(`No tab with id: ${id}`);
          tabs.splice(idx, 1);
          removed.push(id);
        }
      },
      async update(tabId, props) {
        const target = tabs.find((t) => t.id === tabId);
        if (!target) throw new Error(`No tab with id: ${tabId}`);
        if (props.active) {
          for (const t of tabs) {
            if (t.windowId === target.windowId) t.active = t.id === tabId;
          }
          focused.push(tabId);
        }
      }
    }
  };

  return { chromeApi, removed, focused, getTabs: () => tabs };
}

test('normalizeUrl ignores #hash and trailing slash, keeps query, skips internal pages', () => {
  assert.equal(normalizeUrl('https://example.com/docs/#intro'), 'https://example.com/docs');
  assert.equal(normalizeUrl('https://example.com/docs/'), 'https://example.com/docs');
  assert.equal(normalizeUrl('https://example.com/'), normalizeUrl('https://example.com'));
  assert.equal(normalizeUrl('https://example.com/page?'), normalizeUrl('https://example.com/page'));
  assert.notEqual(
    normalizeUrl('https://www.youtube.com/watch?v=111'),
    normalizeUrl('https://www.youtube.com/watch?v=222')
  );
  assert.equal(normalizeUrl('chrome://extensions/'), null);
  assert.equal(normalizeUrl('chrome-extension://abcdef/index.html'), null);
  assert.equal(normalizeUrl('not a url'), null);
});

test('findDuplicateTabs keeps the pinned, then active, then leftmost tab', () => {
  const tabs = [
    { id: 1, index: 0, url: 'https://github.com/org/repo/', active: false, pinned: false },
    { id: 2, index: 1, url: 'https://github.com/org/repo#readme', active: true, pinned: false },
    { id: 3, index: 2, url: 'https://example.com/a', active: false, pinned: false },
    { id: 4, index: 3, url: 'https://example.com/a/', active: false, pinned: true },
    { id: 5, index: 4, url: 'chrome://settings/', active: false, pinned: false },
    { id: 6, index: 5, url: 'chrome://settings/', active: false, pinned: false }
  ];
  assert.deepEqual(findDuplicateTabs(tabs).sort((a, b) => a - b), [1, 3]);
});

test('closeIfDuplicate closes the new tab and switches to the existing one', async () => {
  const { chromeApi, removed, focused } = createMockChrome([
    { id: 1, windowId: 1, index: 0, url: 'https://github.com/hijal', active: false },
    { id: 2, windowId: 1, index: 1, url: 'https://github.com/hijal/', active: true }
  ]);

  const closed = await closeIfDuplicate({ id: 2, windowId: 1, url: 'https://github.com/hijal/' }, chromeApi);
  assert.equal(closed, 1);
  assert.deepEqual(removed, [2]);
  assert.deepEqual(focused, [1]);
});

test('closeIfDuplicate closes a background duplicate without changing the active tab', async () => {
  const { chromeApi, removed, focused } = createMockChrome([
    { id: 1, windowId: 1, index: 0, url: 'https://svelte.dev/docs', active: false },
    { id: 2, windowId: 1, index: 1, url: 'https://news.ycombinator.com/', active: true },
    { id: 3, windowId: 1, index: 2, url: 'https://svelte.dev/docs/', active: false }
  ]);

  assert.equal(await closeIfDuplicate({ id: 3, windowId: 1, url: 'https://svelte.dev/docs/' }, chromeApi), 1);
  assert.deepEqual(removed, [3]);
  assert.deepEqual(focused, []);
});

test('closeIfDuplicate never closes a pinned tab', async () => {
  const { chromeApi, removed } = createMockChrome([
    { id: 1, windowId: 1, index: 0, url: 'https://mail.google.com/', pinned: true },
    { id: 2, windowId: 1, index: 1, url: 'https://mail.google.com/', pinned: true, active: true }
  ]);
  assert.equal(await closeIfDuplicate({ id: 2, windowId: 1, url: 'https://mail.google.com/' }, chromeApi), 0);
  assert.deepEqual(removed, []);
});

test('closeIfDuplicate on a pinned tab closes the unpinned copy instead', async () => {
  const { chromeApi, removed } = createMockChrome([
    { id: 1, windowId: 1, index: 0, url: 'https://mail.google.com/', pinned: false },
    { id: 2, windowId: 1, index: 1, url: 'https://mail.google.com/', pinned: true }
  ]);
  assert.equal(await closeIfDuplicate({ id: 2, windowId: 1, url: 'https://mail.google.com/' }, chromeApi), 1);
  assert.deepEqual(removed, [1]);
});

test('closeIfDuplicate leaves the same URL in another window alone', async () => {
  const { chromeApi, removed } = createMockChrome([
    { id: 1, windowId: 1, index: 0, url: 'https://example.com/a' },
    { id: 2, windowId: 2, index: 0, url: 'https://example.com/a' }
  ]);
  assert.equal(await closeIfDuplicate({ id: 2, windowId: 2, url: 'https://example.com/a' }, chromeApi), 0);
  assert.deepEqual(removed, []);
});

test('two duplicate tabs firing at the same time never both get closed', async () => {
  const { chromeApi, getTabs } = createMockChrome([
    { id: 1, windowId: 7, index: 0, url: 'https://example.com/race' },
    { id: 2, windowId: 7, index: 1, url: 'https://example.com/race', active: true }
  ]);

  const [a, b] = await Promise.all([
    closeIfDuplicate({ id: 1, windowId: 7, url: 'https://example.com/race' }, chromeApi),
    closeIfDuplicate({ id: 2, windowId: 7, url: 'https://example.com/race' }, chromeApi)
  ]);
  assert.equal(a + b, 1);
  assert.equal(getTabs().length, 1);
});

test('closeAllDuplicates cleans each window separately', async () => {
  const { chromeApi, removed } = createMockChrome([
    { id: 1, windowId: 1, index: 0, url: 'https://example.com/doc' },
    { id: 2, windowId: 1, index: 1, url: 'https://example.com/doc/' },
    { id: 3, windowId: 2, index: 0, url: 'https://example.com/doc' },
    { id: 4, windowId: 2, index: 1, url: 'chrome://newtab/' },
    { id: 5, windowId: 2, index: 2, url: 'chrome://newtab/' }
  ]);
  assert.equal(await closeAllDuplicates(chromeApi), 1);
  assert.deepEqual(removed, [2]);
});
