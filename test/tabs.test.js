import test from 'node:test';
import assert from 'node:assert/strict';

import { CATEGORIES, FALLBACK_CATEGORY, categorizeTab } from '../src/lib/categories.js';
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

test('all configured categories use valid Chrome tabGroups colors', () => {
  for (const category of [...CATEGORIES, FALLBACK_CATEGORY]) {
    assert.ok(
      VALID_CHROME_COLORS.has(category.color),
      `Invalid color "${category.color}" on category "${category.title}"`
    );
  }
});

test('categorizeTab classifies everyday URLs and falls back to Other', () => {
  const cases = [
    ['https://mail.google.com/mail/u/0/#inbox', 'Email'],
    ['https://calendar.google.com/calendar/u/0/r', 'Calendar & Tasks'],
    ['https://calendar.notion.so/', 'Calendar & Tasks'],
    ['https://docs.google.com/spreadsheets/d/123', 'Docs & Sheets'],
    ['https://www.notion.so/my-workspace', 'Docs & Sheets'],
    ['https://chatgpt.com/c/abc', 'AI Tools'],
    ['https://claude.ai/new', 'AI Tools'],
    ['https://github.com/sveltejs/svelte', 'Dev & Cloud'],
    ['https://us-east-1.console.aws.amazon.com/ec2', 'Dev & Cloud'],
    ['http://localhost:5173/', 'Dev & Cloud'],
    ['https://x.com/home', 'Social'],
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Video & Media'],
    ['https://www.amazon.com/dp/B000123', 'Shopping'],
    ['https://dashboard.stripe.com/payments', 'Finance'],
    ['https://www.theverge.com/tech', 'News & Reading'],
    ['https://en.wikipedia.org/wiki/Svelte', 'Research & Learn'],
    ['https://www.google.com/maps/place/Tokyo', 'Travel & Maps'],
    ['https://example.org/random-page', 'Other']
  ];

  for (const [url, expectedTitle] of cases) {
    assert.equal(categorizeTab({ url, title: '' }).title, expectedTitle, url);
  }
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
  // Keeps id 2 (active) over id 1; keeps id 4 (pinned) over id 3; ignores chrome://settings
  assert.deepEqual(dupIds.sort((a, b) => a - b), [1, 3]);
});

test('tidyAndGroupTabs reuses existing groups by title and creates missing groups', async () => {
  const groupCalls = [];
  const updateCalls = [];
  let nextGroupId = 200;

  const mockChrome = {
    tabs: {
      async query() {
        return [
          { id: 1, windowId: 10, url: 'https://github.com/a', pinned: false, groupId: 99 },
          { id: 2, windowId: 10, url: 'https://vercel.com/b', pinned: false, groupId: -1 },
          { id: 3, windowId: 10, url: 'https://claude.ai/chat', pinned: false, groupId: -1 },
          { id: 4, windowId: 10, url: 'https://mail.google.com', pinned: true, groupId: -1 },
          { id: 5, windowId: 10, url: 'chrome://extensions', pinned: false, groupId: -1 }
        ];
      },
      async group(opts) {
        groupCalls.push(opts);
        return opts.groupId ?? nextGroupId++;
      }
    },
    tabGroups: {
      async query() {
        return [{ id: 99, title: 'Dev & Cloud', color: 'green' }];
      },
      async update(groupId, props) {
        updateCalls.push({ groupId, ...props });
      }
    }
  };

  const result = await tidyAndGroupTabs(mockChrome);

  assert.equal(result.groupedTabCount, 3);
  assert.equal(result.movedTabCount, 2);
  assert.equal(result.reusedGroupCount, 1);
  assert.equal(result.createdGroupCount, 1);
  assert.equal(result.skippedCount, 2);

  // Tab 2 should be added to existing Dev & Cloud group (99), tab 1 already there
  assert.deepEqual(groupCalls, [
    { tabIds: [3] },
    { groupId: 99, tabIds: [2] }
  ]);
  // Only the newly created AI Tools group gets updated
  assert.deepEqual(updateCalls, [
    { groupId: 200, title: 'AI Tools', color: 'purple' }
  ]);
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

test('categorizeTab avoids keyword false positives on unlisted domains', () => {
  const falsePositiveCases = [
    { url: 'https://myblog.example/cors', title: 'Understanding CORS preflight requests' },
    { url: 'https://meta.discourse.org/t/topic', title: 'Discourse community discussion' },
    { url: 'https://janedoe.example/', title: 'Jane Doe — Portfolio' },
    { url: 'https://git-tips.example/branch', title: 'How git checkout works' },
    { url: 'https://ui-blog.example/date', title: 'Building a calendar component in Svelte' }
  ];

  for (const tab of falsePositiveCases) {
    assert.equal(categorizeTab(tab).title, 'Other', tab.title);
  }
});

test('tidyAndGroupTabs recreates a group if Chrome auto-deleted it mid-loop', async () => {
  const activeGroups = new Map([[50, { id: 50, title: 'Other', color: 'grey' }]]);
  const tabGroupMap = new Map([
    [1, 50], // Tab 1 is currently the ONLY tab in "Other", but its URL is now GitHub
    [2, -1]  // Tab 2 is ungrouped and belongs in "Other"
  ]);
  let nextGroupId = 300;
  const updates = [];

  const mockChrome = {
    tabs: {
      async query() {
        return [
          { id: 1, windowId: 1, url: 'https://github.com/org/repo', pinned: false, groupId: tabGroupMap.get(1) },
          { id: 2, windowId: 1, url: 'https://unlisted.example/page', pinned: false, groupId: tabGroupMap.get(2) }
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
          // Simulate Chrome auto-deleting emptied groups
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
  assert.equal(result.groupedTabCount, 2);
  assert.equal(result.movedTabCount, 2);
  assert.equal(result.createdGroupCount, 2);
  assert.deepEqual(
    updates.map((u) => u.title),
    ['Dev & Cloud', 'Other']
  );
});

test('tidyAndGroupTabs reports movedTabCount 0 when tabs are already organized', async () => {
  const mockChrome = {
    tabs: {
      async query() {
        return [
          { id: 1, windowId: 1, url: 'https://github.com/a', pinned: false, groupId: 77 }
        ];
      },
      async group() {
        throw new Error('Should not call tabs.group when already grouped');
      }
    },
    tabGroups: {
      async query() {
        return [{ id: 77, title: 'Dev & Cloud', color: 'green' }];
      },
      async update() {
        throw new Error('Should not call tabGroups.update when already grouped');
      }
    }
  };

  const result = await tidyAndGroupTabs(mockChrome);
  assert.equal(result.groupedTabCount, 1);
  assert.equal(result.movedTabCount, 0);
  assert.equal(result.reusedGroupCount, 1);
});
