import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AUTO_DEDUP_STORAGE_KEY,
  AUTO_GROUP_STORAGE_KEY,
  AUTO_CLOSED_COUNT_KEY,
  deduplicateTab,
  deduplicateAllWindows,
  processTabEvent,
  setAutoCloseEnabled,
  setAutoGroupEnabled,
  getAutoDedupSettings
} from '../src/lib/autoDedup.js';

function createMockChrome(initialTabs, initialStorage = {}) {
  let tabs = initialTabs.map((t) => ({ ...t }));
  const storageData = { ...initialStorage };
  const removed = [];
  const updated = [];

  const mockChrome = {
    storage: {
      local: {
        async get(keys) {
          if (Array.isArray(keys)) {
            const out = {};
            for (const key of keys) {
              if (key in storageData) out[key] = storageData[key];
            }
            return out;
          }
          if (keys && typeof keys === 'object') {
            const out = { ...keys };
            for (const key of Object.keys(keys)) {
              if (key in storageData) out[key] = storageData[key];
            }
            return out;
          }
          return { ...storageData };
        },
        async set(patch) {
          Object.assign(storageData, patch);
        }
      }
    },
    tabs: {
      async query(filter = {}) {
        return tabs
          .filter((t) => filter.windowId === undefined || t.windowId === filter.windowId)
          .map((t) => ({ ...t }));
      },
      async remove(ids) {
        const list = Array.isArray(ids) ? ids : [ids];
        for (const id of list) {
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
        }
        updated.push({ tabId, ...props });
        return { ...target };
      }
    }
  };

  return {
    mockChrome,
    removed,
    updated,
    getTabs: () => tabs,
    getStorage: () => storageData
  };
}

test('deduplicateTab closes newly opened active duplicate and focuses existing tab', async () => {
  const { mockChrome, removed, updated, getStorage } = createMockChrome([
    { id: 1, windowId: 1, index: 0, url: 'https://github.com/org/repo', active: false, pinned: false },
    { id: 2, windowId: 1, index: 1, url: 'https://github.com/org/repo/#readme', active: true, pinned: false }
  ]);

  const result = await deduplicateTab(
    { id: 2, windowId: 1, url: 'https://github.com/org/repo/#readme', active: true, pinned: false },
    mockChrome
  );

  assert.equal(result.closedCount, 1);
  assert.equal(result.focusedTabId, 1);
  assert.deepEqual(removed, [2]);
  assert.deepEqual(updated, [{ tabId: 1, active: true }]);
  assert.equal(getStorage()[AUTO_CLOSED_COUNT_KEY], 1);
});

test('deduplicateTab closes background duplicate silently without stealing focus', async () => {
  const { mockChrome, removed, updated } = createMockChrome([
    { id: 1, windowId: 1, index: 0, url: 'https://svelte.dev/docs', active: false, pinned: false },
    { id: 2, windowId: 1, index: 1, url: 'https://news.ycombinator.com/', active: true, pinned: false },
    { id: 3, windowId: 1, index: 2, url: 'https://svelte.dev/docs/', active: false, pinned: false }
  ]);

  const result = await deduplicateTab(
    { id: 3, windowId: 1, url: 'https://svelte.dev/docs/', active: false, pinned: false },
    mockChrome
  );

  assert.equal(result.closedCount, 1);
  assert.equal(result.focusedTabId, null);
  assert.deepEqual(removed, [3]);
  assert.deepEqual(updated, []);
});

test('deduplicateTab never closes pinned tab and respects autoCloseDuplicates=false', async () => {
  const { mockChrome, removed } = createMockChrome(
    [
      { id: 1, windowId: 1, index: 0, url: 'https://mail.google.com/', active: false, pinned: true },
      { id: 2, windowId: 1, index: 1, url: 'https://mail.google.com/', active: true, pinned: true }
    ]
  );

  const pinnedRes = await deduplicateTab(
    { id: 2, windowId: 1, url: 'https://mail.google.com/', active: true, pinned: true },
    mockChrome
  );
  assert.equal(pinnedRes.closedCount, 0);
  assert.deepEqual(removed, []);

  // When paused via setting, unpinned duplicates are also left alone
  const paused = createMockChrome(
    [
      { id: 10, windowId: 1, index: 0, url: 'https://example.com/a', active: false, pinned: false },
      { id: 11, windowId: 1, index: 1, url: 'https://example.com/a', active: true, pinned: false }
    ],
    { [AUTO_DEDUP_STORAGE_KEY]: false }
  );

  const pausedRes = await deduplicateTab(
    { id: 11, windowId: 1, url: 'https://example.com/a', active: true, pinned: false },
    paused.mockChrome
  );
  assert.equal(pausedRes.closedCount, 0);
  assert.deepEqual(paused.removed, []);
});

test('deduplicateTab serializes concurrent events so both duplicate tabs are never closed', async () => {
  const { mockChrome, getTabs } = createMockChrome([
    { id: 1, windowId: 7, index: 0, url: 'https://example.com/race', active: false, pinned: false },
    { id: 2, windowId: 7, index: 1, url: 'https://example.com/race', active: true, pinned: false }
  ]);

  // Simulate both tabs triggering onCreated/onUpdated at the exact same tick
  const [res1, res2] = await Promise.all([
    deduplicateTab({ id: 1, windowId: 7, url: 'https://example.com/race' }, mockChrome),
    deduplicateTab({ id: 2, windowId: 7, url: 'https://example.com/race' }, mockChrome)
  ]);

  assert.equal(res1.closedCount + res2.closedCount, 1);
  assert.equal(getTabs().length, 1);
});

test('deduplicateAllWindows cleans duplicates per window without touching cross-window matches', async () => {
  const { mockChrome, removed, getStorage } = createMockChrome([
    { id: 1, windowId: 1, index: 0, url: 'https://example.com/doc', active: false, pinned: false },
    { id: 2, windowId: 1, index: 1, url: 'https://example.com/doc/', active: false, pinned: false },
    { id: 3, windowId: 2, index: 0, url: 'https://example.com/doc', active: false, pinned: false },
    { id: 4, windowId: 2, index: 1, url: 'chrome://newtab/', active: false, pinned: false },
    { id: 5, windowId: 2, index: 2, url: 'chrome://newtab/', active: false, pinned: false }
  ]);

  const result = await deduplicateAllWindows(mockChrome);
  assert.equal(result.closedCount, 1);
  assert.deepEqual(removed, [2]);
  assert.equal(getStorage()[AUTO_CLOSED_COUNT_KEY], 1);

  await setAutoCloseEnabled(false, mockChrome);
  await setAutoGroupEnabled(false, mockChrome);
  const settings = await getAutoDedupSettings(mockChrome);
  assert.equal(settings.autoCloseDuplicates, false);
  assert.equal(settings.autoGroupTabs, false);
  assert.equal(settings.autoClosedCount, 1);
});

test('processTabEvent auto-groups 2+ tabs from the same site and respects autoGroupTabs=false', async () => {
  const groups = new Map();
  let nextGroupId = 100;
  let tabs = [
    { id: 1, windowId: 3, index: 0, url: 'https://www.facebook.com/hijal', active: false, pinned: false, groupId: -1 },
    { id: 2, windowId: 3, index: 1, url: 'https://www.facebook.com/settings', active: true, pinned: false, groupId: -1 }
  ];
  const storageData = { [AUTO_GROUP_STORAGE_KEY]: true };

  const mockChrome = {
    storage: {
      local: {
        async get(defaults) {
          return { ...defaults, ...storageData };
        },
        async set(patch) {
          Object.assign(storageData, patch);
        }
      }
    },
    tabs: {
      async query(filter = {}) {
        return tabs
          .filter((t) => filter.windowId === undefined || t.windowId === filter.windowId)
          .map((t) => ({ ...t }));
      },
      async remove() {},
      async group({ groupId, tabIds }) {
        const targetId = groupId ?? nextGroupId++;
        if (!groups.has(targetId)) {
          groups.set(targetId, { id: targetId, title: '', color: 'grey' });
        }
        for (const id of tabIds) {
          const tab = tabs.find((t) => t.id === id);
          if (tab) tab.groupId = targetId;
        }
        return targetId;
      }
    },
    tabGroups: {
      async query() {
        return [...groups.values()];
      },
      async update(groupId, props) {
        groups.set(groupId, { ...groups.get(groupId), ...props });
      }
    }
  };

  const res = await processTabEvent(tabs[1], mockChrome);
  assert.equal(res.closedCount, 0);
  assert.equal(res.movedTabCount, 2);
  assert.equal(groups.get(100).title, 'Facebook');

  // When autoGroupTabs is paused, new pairs are not auto-grouped
  storageData[AUTO_GROUP_STORAGE_KEY] = false;
  tabs.push(
    { id: 3, windowId: 3, index: 2, url: 'https://github.com/hijal', active: false, pinned: false, groupId: -1 },
    { id: 4, windowId: 3, index: 3, url: 'https://github.com/test', active: true, pinned: false, groupId: -1 }
  );

  const pausedRes = await processTabEvent(tabs[3], mockChrome);
  assert.equal(pausedRes.movedTabCount, 0);
  assert.equal(groups.size, 1);
});
