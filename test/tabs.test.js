import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CHROME_GROUP_COLORS,
  getRootDomain,
  formatSiteName,
  getDomainColor,
  getTabGroupInfo
} from '../src/lib/grouping.js';
import {
  normalizeUrlForDedup,
  findDuplicateTabs,
  getWindowTabView,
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
    ['https://facebook.com/hijal', 'facebook.com'],
    ['https://www.facebook.com/settings/information', 'facebook.com'],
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

test('formatSiteName turns root domains into readable group names', () => {
  assert.equal(formatSiteName('facebook.com'), 'Facebook');
  assert.equal(formatSiteName('github.com'), 'Github');
  assert.equal(formatSiteName('daraz.com.bd'), 'Daraz');
  assert.equal(formatSiteName('my-app.dev'), 'My App');
  assert.equal(formatSiteName('localhost'), 'Localhost');
  assert.equal(formatSiteName('127.0.0.1'), '127.0.0.1');
  assert.equal(formatSiteName('local files'), 'Local Files');
});

test('getTabGroupInfo assigns clean site title and deterministic valid color', () => {
  const first = getTabGroupInfo({ url: 'https://www.facebook.com/hijal' });
  const second = getTabGroupInfo({ url: 'https://www.facebook.com/settings/information' });

  assert.equal(first.domain, 'facebook.com');
  assert.equal(first.title, 'Facebook');
  assert.equal(second.title, 'Facebook');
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

test('getWindowTabView builds grouped and ungrouped vertical tab lists with titles and URLs', async () => {
  const mockChrome = {
    tabs: {
      async query() {
        return [
          {
            id: 1,
            index: 0,
            windowId: 5,
            title: 'Hijal | Facebook',
            url: 'https://www.facebook.com/hijal',
            active: true,
            pinned: false,
            groupId: 10
          },
          {
            id: 2,
            index: 1,
            windowId: 5,
            title: 'Settings',
            url: 'https://www.facebook.com/settings/information',
            active: false,
            pinned: false,
            groupId: 10
          },
          {
            id: 3,
            index: 2,
            windowId: 5,
            title: 'Daraz Online Shopping',
            url: 'https://www.daraz.com.bd/',
            active: false,
            pinned: false,
            groupId: -1
          }
        ];
      }
    },
    tabGroups: {
      async query() {
        return [{ id: 10, title: 'Facebook', color: 'blue', collapsed: true }];
      }
    }
  };

  const view = await getWindowTabView(mockChrome);
  assert.equal(view.totalTabs, 3);
  assert.equal(view.groupCount, 1);
  assert.equal(view.groups[0].title, 'Facebook');
  assert.equal(view.groups[0].collapsed, true);
  assert.equal(view.groups[0].tabs.length, 2);
  assert.equal(view.groups[0].tabs[0].title, 'Hijal | Facebook');
  assert.equal(view.groups[0].tabs[1].displayUrl, 'facebook.com/settings/information');
  assert.equal(view.groups[0].tabs[1].url, 'https://www.facebook.com/settings/information');
  assert.equal(view.ungroupedTabs.length, 1);
  assert.equal(view.ungroupedTabs[0].title, 'Daraz Online Shopping');
});

test('tidyAndGroupTabs groups domains with 2+ tabs as site names, skips singletons, and reuses groups', async () => {
  const groupCalls = [];
  const updateCalls = [];
  let nextGroupId = 200;

  const mockChrome = {
    tabs: {
      async query() {
        return [
          { id: 1, index: 0, windowId: 10, url: 'https://github.com/hijal', pinned: false, groupId: 99 },
          { id: 2, index: 1, windowId: 10, url: 'https://github.com/test', pinned: false, groupId: -1 },
          { id: 3, index: 2, windowId: 10, url: 'https://www.facebook.com/hijal', pinned: false, groupId: -1 },
          { id: 4, index: 3, windowId: 10, url: 'https://www.facebook.com/settings', pinned: false, groupId: -1 },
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
        return [{ id: 99, title: 'Github', color: 'green' }];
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

  assert.deepEqual(groupCalls, [
    { groupId: 99, tabIds: [2] },
    { tabIds: [3, 4] }
  ]);
  assert.deepEqual(updateCalls, [
    { groupId: 200, title: 'Facebook', color: getDomainColor('facebook.com') }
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
  const activeGroups = new Map([[50, { id: 50, title: 'Example', color: 'blue' }]]);
  const tabGroupMap = new Map([
    [1, 50],
    [2, -1],
    [3, -1],
    [4, -1]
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
    ['Github', 'Example']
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
        return [{ id: 77, title: 'Github', color: 'green' }];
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

test('stripGroupCount and formatGroupTitle round-trip "Site · N" titles', async () => {
  const { stripGroupCount, formatGroupTitle } = await import('../src/lib/grouping.js');
  assert.equal(formatGroupTitle('Github', 4), 'Github · 4');
  assert.equal(stripGroupCount('Github · 4'), 'Github');
  assert.equal(stripGroupCount('Github'), 'Github');
  assert.equal(stripGroupCount('My App · 12'), 'My App');
  assert.equal(stripGroupCount(''), '');
});

test('syncGroupTitles adds tab counts to site groups and leaves custom groups alone', async () => {
  const { syncGroupTitles } = await import('../src/lib/tabs.js');
  const updates = [];
  const mockChrome = {
    tabs: {
      query: async () => [
        { id: 1, windowId: 1, groupId: 10, url: 'https://github.com/hijal' },
        { id: 2, windowId: 1, groupId: 10, url: 'https://github.com/test' },
        { id: 3, windowId: 1, groupId: 10, url: 'https://github.com/test1' },
        { id: 4, windowId: 1, groupId: 20, url: 'https://facebook.com/hijal' },
        { id: 5, windowId: 1, groupId: 20, url: 'https://facebook.com/settings' },
        { id: 6, windowId: 1, groupId: 30, url: 'https://example.com/' },
        { id: 7, windowId: 1, groupId: 30, url: 'https://news.ycombinator.com/' }
      ]
    },
    tabGroups: {
      query: async () => [
        { id: 10, title: 'Github' },
        { id: 20, title: 'Facebook · 2' },
        { id: 30, title: 'Work' }
      ],
      update: async (id, props) => updates.push({ id, ...props })
    }
  };

  const updated = await syncGroupTitles(1, mockChrome);
  assert.equal(updated, 1);
  assert.deepEqual(updates, [{ id: 10, title: 'Github · 3' }]);
});

test('tidyAndGroupTabs reuses a group whose title already has a tab count', async () => {
  const grouped = [];
  const mockChrome = {
    tabs: {
      query: async () => [
        { id: 1, index: 0, windowId: 1, groupId: 99, url: 'https://github.com/hijal' },
        { id: 2, index: 1, windowId: 1, groupId: -1, url: 'https://github.com/test' }
      ],
      group: async (opts) => {
        grouped.push(opts);
        return opts.groupId ?? 500;
      }
    },
    tabGroups: {
      query: async () => [{ id: 99, title: 'Github · 1', color: 'green' }],
      update: async () => {}
    }
  };

  const result = await tidyAndGroupTabs(mockChrome);
  assert.deepEqual(grouped, [{ groupId: 99, tabIds: [2] }]);
  assert.equal(result.createdGroupCount, 0);
});
