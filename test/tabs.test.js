import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CHROME_GROUP_COLORS,
  getRootDomain,
  getDomainColor,
  getTabGroupInfo
} from '../src/lib/grouping.js';
import {
  normalizeUrlForDedup,
  findDuplicateTabs,
  tidyAndGroupTabs,
  closeDuplicateTabs
} from '../src/lib/tabs.js';

const VALID_CHROME_COLORS = new Set([
  'grey',
  'blue',
  'red',
  'yellow',
  'green',
  'pink',
  'purple',
  'cyan',
  'orange'
]);

test('all configured grouping colors are valid Chrome tabGroups colors', () => {
  for (const color of CHROME_GROUP_COLORS) {
    assert.ok(VALID_CHROME_COLORS.has(color), `Invalid Chrome color "${color}"`);
  }
});

test('getRootDomain extracts root domains cleanly across subdomains, ccTLDs, and local hosts', () => {
  const cases = [
    ['https://mail.google.com/mail/u/0/#inbox', 'google.com'],
    ['https://docs.google.com/spreadsheets/d/123', 'google.com'],
    ['https://www.github.com/sveltejs/svelte', 'github.com'],
    ['https://us-east-1.console.aws.amazon.com/ec2', 'amazon.com'],
    ['https://shop.daraz.com.bd/products/123', 'daraz.com.bd'],
    ['https://news.bbc.co.uk/world', 'bbc.co.uk'],
    ['https://portal.du.ac.bd/login', 'du.ac.bd'],
    ['https://en.wikipedia.org/wiki/Svelte', 'wikipedia.org'],
    ['http://localhost:5173/dashboard', 'localhost'],
    ['http://app.localhost:3000/', 'localhost'],
    ['http://127.0.0.1:8080/api', '127.0.0.1'],
    ['http://[::1]:4000/', '[::1]'],
    ['file:///home/user/notes.pdf', 'local files']
  ];

  for (const [url, expected] of cases) {
    assert.equal(getRootDomain(url), expected, url);
  }
});

test('getTabGroupInfo assigns a deterministic valid color per root domain', () => {
  const first = getTabGroupInfo({ url: 'https://docs.google.com/document/d/1' });
  const second = getTabGroupInfo({ url: 'https://mail.google.com/mail/u/0/' });

  assert.equal(first.title, 'google.com');
  assert.equal(second.title, 'google.com');
  assert.equal(first.color, second.color);
  assert.ok(VALID_CHROME_COLORS.has(first.color));
  assert.equal(getDomainColor('github.com'), getDomainColor('github.com'));
});

test('normalizeUrlForDedup strips hash and trailing slash, preserves query, skips internal URLs', () => {
  assert.equal(
    normalizeUrlForDedup('https://example.com/docs/#intro'),
    'https://example.com/docs'
  );
  assert.equal(
    normalizeUrlForDedup('https://example.com/docs/'),
    'https://example.com/docs'
  );
  assert.equal(
    normalizeUrlForDedup('https://example.com/'),
    normalizeUrlForDedup('https://example.com')
  );
  assert.equal(
    normalizeUrlForDedup('https://example.com/page?'),
    normalizeUrlForDedup('https://example.com/page')
  );
  assert.notEqual(
    normalizeUrlForDedup('https://www.youtube.com/watch?v=111'),
    normalizeUrlForDedup('https://www.youtube.com/watch?v=222')
  );
  assert.equal(normalizeUrlForDedup('chrome://extensions/'), null);
  assert.equal(normalizeUrlForDedup('chrome-extension://abcdef/index.html'), null);
});

test('findDuplicateTabs keeps pinned or active or leftmost tab and skips internal pages', () => {
  const tabs = [
    { id: 1, index: 0, url: 'https://github.com/org/repo/', active: false, pinned: false },
    { id: 2, index: 1, url: 'https://github.com/org/repo#readme', active: true, pinned: false },
    { id: 3, index: 2, url: 'https://example.com/a', active: false, pinned: false },
    { id: 4, index: 3, url: 'https://example.com/a/', active: false, pinned: true },
    { id: 5, index: 4, url: 'chrome://settings/', active: false, pinned: false },
    { id: 6, index: 5, url: 'chrome://settings/', active: false, pinned: false }
  ];

  const dupIds = findDuplicateTabs(tabs);
  assert.deepEqual(dupIds.sort((a, b) => a - b), [1, 3]);
});

test('tidyAndGroupTabs groups domains with 2+ tabs, leaves singletons ungrouped, and reuses groups', async () => {
  const groupCalls = [];
  const updateCalls = [];
  let nextGroupId = 200;

  const mockChrome = {
    tabs: {
      async query() {
        return [
          { id: 1, index: 0, windowId: 10, url: 'https://github.com/a', pinned: false, groupId: 99 },
          { id: 2, index: 1, windowId: 10, url: 'https://github.com/b', pinned: false, groupId: -1 },
          { id: 3, index: 2, windowId: 10, url: 'https://docs.google.com/1', pinned: false, groupId: -1 },
          { id: 4, index: 3, windowId: 10, url: 'https://mail.google.com/2', pinned: false, groupId: -1 },
          { id: 5, index: 4, windowId: 10, url: 'https://only-one-site.example/', pinned: false, groupId: -1 },
          { id: 6, index: 5, windowId: 10, url: 'https://github.com/pinned', pinned: true, groupId: -1 },
          { id: 7, index: 6, windowId: 10, url: 'chrome://extensions', pinned: false, groupId: -1 }
        ];
      },
      async group(opts) {
        groupCalls.push(opts);
        return opts.groupId ?? nextGroupId++;
      }
    },
    tabGroups: {
      async query() {
        return [{ id: 99, title: 'github.com', color: 'green' }];
      },
      async update(groupId, props) {
        updateCalls.push({ groupId, ...props });
      }
    }
  };

  const result = await tidyAndGroupTabs(mockChrome);

  assert.equal(result.groupedTabCount, 4);
  assert.equal(result.movedTabCount, 3);
  assert.equal(result.reusedGroupCount, 1);
  assert.equal(result.createdGroupCount, 1);
  assert.equal(result.singletonCount, 1);
  assert.equal(result.skippedCount, 2);

  // github.com (index 0) reuses group 99 with tab 2; google.com (index 2) creates fresh group with tabs 3 & 4
  assert.deepEqual(groupCalls, [
    { groupId: 99, tabIds: [2] },
    { tabIds: [3, 4] }
  ]);
  assert.deepEqual(updateCalls, [
    { groupId: 200, title: 'google.com', color: getDomainColor('google.com') }
  ]);
});

test('tidyAndGroupTabs leaves all tabs ungrouped when every site only has 1 tab', async () => {
  const mockChrome = {
    tabs: {
      async query() {
        return [
          { id: 1, index: 0, windowId: 1, url: 'https://github.com/a', pinned: false, groupId: -1 },
          { id: 2, index: 1, windowId: 1, url: 'https://youtube.com/watch?v=1', pinned: false, groupId: -1 },
          { id: 3, index: 2, windowId: 1, url: 'https://daraz.com.bd/', pinned: false, groupId: -1 }
        ];
      },
      async group() {
        throw new Error('Should not group single-tab domains');
      }
    },
    tabGroups: {
      async query() {
        return [];
      },
      async update() {
        throw new Error('Should not update any group');
      }
    }
  };

  const result = await tidyAndGroupTabs(mockChrome);
  assert.equal(result.groupedTabCount, 0);
  assert.equal(result.movedTabCount, 0);
  assert.equal(result.singletonCount, 3);
});

test('closeDuplicateTabs removes only duplicate tab IDs', async () => {
  const removed = [];
  const mockChrome = {
    tabs: {
      async query() {
        return [
          { id: 10, index: 0, url: 'https://svelte.dev/docs/', active: false, pinned: false },
          { id: 11, index: 1, url: 'https://svelte.dev/docs#runes', active: false, pinned: false },
          { id: 12, index: 2, url: 'chrome://newtab/', active: false, pinned: false },
          { id: 13, index: 3, url: 'chrome://newtab/', active: false, pinned: false }
        ];
      },
      async remove(ids) {
        removed.push(...ids);
      }
    },
    tabGroups: {
      async query() {
        return [];
      }
    }
  };

  const result = await closeDuplicateTabs(mockChrome);
  assert.equal(result.closedCount, 1);
  assert.equal(result.remainingCount, 3);
  assert.deepEqual(removed, [11]);
});

test('tidyAndGroupTabs recreates a group if Chrome auto-deleted it mid-loop', async () => {
  const activeGroups = new Map([[50, { id: 50, title: 'example.com', color: 'blue' }]]);
  const tabGroupMap = new Map([
    [1, 50], // Tab 1 is currently the ONLY tab in "example.com", but navigated to github.com
    [2, -1], // Tab 2 is also github.com
    [3, -1], // Tab 3 is example.com
    [4, -1]  // Tab 4 is example.com
  ]);
  let nextGroupId = 300;
  const updates = [];

  const mockChrome = {
    tabs: {
      async query() {
        return [
          { id: 1, index: 0, windowId: 1, url: 'https://github.com/org/repo', pinned: false, groupId: tabGroupMap.get(1) },
          { id: 2, index: 1, windowId: 1, url: 'https://github.com/org/issues', pinned: false, groupId: tabGroupMap.get(2) },
          { id: 3, index: 2, windowId: 1, url: 'https://example.com/a', pinned: false, groupId: tabGroupMap.get(3) },
          { id: 4, index: 3, windowId: 1, url: 'https://example.com/b', pinned: false, groupId: tabGroupMap.get(4) }
        ];
      },
      async group({ groupId, tabIds }) {
        if (groupId !== undefined && !activeGroups.has(groupId)) {
          throw new Error(`No group with id: ${groupId}`);
        }
        const targetId = groupId ?? nextGroupId++;
        if (!activeGroups.has(targetId)) {
          activeGroups.set(targetId, { id: targetId, title: '', color: 'grey' });
        }
        for (const id of tabIds) {
          const prev = tabGroupMap.get(id);
          tabGroupMap.set(id, targetId);
          if (prev && prev !== -1 && ![...tabGroupMap.values()].includes(prev)) {
            activeGroups.delete(prev);
          }
        }
        return targetId;
      }
    },
    tabGroups: {
      async query() {
        return [...activeGroups.values()];
      },
      async update(groupId, props) {
        updates.push({ groupId, ...props });
        activeGroups.set(groupId, { id: groupId, ...props });
      }
    }
  };

  const result = await tidyAndGroupTabs(mockChrome);
  assert.equal(result.groupedTabCount, 4);
  assert.equal(result.movedTabCount, 4);
  assert.equal(result.createdGroupCount, 2);
  assert.deepEqual(
    updates.map((u) => u.title),
    ['github.com', 'example.com']
  );
});

test('tidyAndGroupTabs reports movedTabCount 0 when tabs are already organized', async () => {
  const mockChrome = {
    tabs: {
      async query() {
        return [
          { id: 1, index: 0, windowId: 1, url: 'https://github.com/a', pinned: false, groupId: 77 },
          { id: 2, index: 1, windowId: 1, url: 'https://github.com/b', pinned: false, groupId: 77 }
        ];
      },
      async group() {
        throw new Error('Should not call tabs.group when already grouped');
      }
    },
    tabGroups: {
      async query() {
        return [{ id: 77, title: 'github.com', color: 'green' }];
      },
      async update() {
        throw new Error('Should not call tabGroups.update when already grouped');
      }
    }
  };

  const result = await tidyAndGroupTabs(mockChrome);
  assert.equal(result.groupedTabCount, 2);
  assert.equal(result.movedTabCount, 0);
  assert.equal(result.reusedGroupCount, 1);
});
