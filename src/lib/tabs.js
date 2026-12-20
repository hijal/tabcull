import { getTabGroupInfo } from './grouping.js';

const INTERNAL_PROTOCOLS = new Set([
  'chrome:',
  'chrome-extension:',
  'chrome-search:',
  'devtools:',
  'edge:',
  'brave:',
  'opera:',
  'vivaldi:',
  'about:',
  'view-source:'
]);

export function getTabUrl(tab) {
  return tab?.url || tab?.pendingUrl || '';
}

export function isInternalUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return true;
  try {
    const { protocol } = new URL(rawUrl);
    return INTERNAL_PROTOCOLS.has(protocol.toLowerCase());
  } catch {
    return true;
  }
}

/**
 * Normalize a URL for duplicate comparison:
 * - Skips browser/extension internal pages (returns null)
 * - Strips hash fragments (#section)
 * - Strips redundant trailing slashes on paths (/docs/ -> /docs, root stays /)
 */
export function normalizeUrlForDedup(rawUrl) {
  if (isInternalUrl(rawUrl)) return null;

  try {
    const parsed = new URL(rawUrl);
    parsed.hash = '';
    parsed.pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    const normalized = parsed.toString();
    return parsed.search === '' ? normalized.replace(/\?$/, '') : normalized;
  } catch {
    return null;
  }
}

/**
 * Find duplicate tabs in a list of tabs from the current window.
 * Keeps the highest-priority tab per normalized URL: pinned > active > leftmost.
 * Never marks pinned tabs for closing.
 */
export function findDuplicateTabs(tabs) {
  const byUrl = new Map();

  for (const tab of tabs) {
    if (typeof tab?.id !== 'number') continue;
    const normalized = normalizeUrlForDedup(getTabUrl(tab));
    if (!normalized) continue;

    if (!byUrl.has(normalized)) {
      byUrl.set(normalized, []);
    }
    byUrl.get(normalized).push(tab);
  }

  const duplicateIds = [];

  for (const group of byUrl.values()) {
    if (group.length < 2) continue;

    const sorted = [...group].sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      if (Boolean(a.active) !== Boolean(b.active)) return a.active ? -1 : 1;
      return (a.index ?? 0) - (b.index ?? 0);
    });

    for (const tab of sorted.slice(1)) {
      if (!tab.pinned) {
        duplicateIds.push(tab.id);
      }
    }
  }

  return duplicateIds;
}

export function isExtensionContext(chromeApi = globalThis.chrome) {
  return Boolean(chromeApi?.tabs?.query && chromeApi?.tabGroups?.query);
}

/**
 * Fetch quick stats for the current window.
 */
export async function getWindowSummary(chromeApi = globalThis.chrome) {
  if (!isExtensionContext(chromeApi)) {
    return {
      isExtension: false,
      totalTabs: 0,
      groupableTabs: 0,
      groupCount: 0,
      duplicateCount: 0
    };
  }

  const tabs = await chromeApi.tabs.query({ currentWindow: true });
  const windowId = tabs[0]?.windowId;
  const groups =
    typeof windowId === 'number'
      ? await chromeApi.tabGroups.query({ windowId })
      : [];

  const groupableTabs = tabs.filter(
    (tab) => typeof tab.id === 'number' && !tab.pinned && !isInternalUrl(getTabUrl(tab))
  ).length;

  const duplicateIds = findDuplicateTabs(tabs);

  return {
    isExtension: true,
    totalTabs: tabs.length,
    groupableTabs,
    groupCount: groups.length,
    duplicateCount: duplicateIds.length
  };
}

/**
 * Group eligible open tabs in the current window by root domain.
 * Only domains with at least `minTabsPerGroup` tabs (default 2) are grouped;
 * single-tab domains stay ungrouped. Reuses existing groups with the same title.
 */
export async function tidyAndGroupTabs(
  chromeApi = globalThis.chrome,
  { minTabsPerGroup = 2 } = {}
) {
  if (!isExtensionContext(chromeApi)) {
    throw new Error('Chrome tabs/tabGroups APIs are only available inside the extension.');
  }

  const tabs = await chromeApi.tabs.query({ currentWindow: true });
  const windowId = tabs[0]?.windowId;

  const groupableTabs = tabs.filter(
    (tab) => typeof tab.id === 'number' && !tab.pinned && !isInternalUrl(getTabUrl(tab))
  );
  const skippedCount = tabs.length - groupableTabs.length;

  if (groupableTabs.length === 0) {
    return {
      groupedTabCount: 0,
      movedTabCount: 0,
      groupCount: 0,
      reusedGroupCount: 0,
      createdGroupCount: 0,
      singletonCount: 0,
      skippedCount
    };
  }

  // Bucket tabs by root domain, tracking first tab index for natural window ordering
  const buckets = new Map();
  for (const tab of groupableTabs) {
    const groupInfo = getTabGroupInfo(tab);
    if (!groupInfo) continue;

    if (!buckets.has(groupInfo.id)) {
      buckets.set(groupInfo.id, {
        groupInfo,
        firstIndex: tab.index ?? Number.MAX_SAFE_INTEGER,
        tabs: []
      });
    }
    const bucket = buckets.get(groupInfo.id);
    bucket.tabs.push(tab);
    if (typeof tab.index === 'number' && tab.index < bucket.firstIndex) {
      bucket.firstIndex = tab.index;
    }
  }

  const eligibleBuckets = [];
  let singletonCount = 0;

  for (const bucket of buckets.values()) {
    if (bucket.tabs.length >= minTabsPerGroup) {
      eligibleBuckets.push(bucket);
    } else {
      singletonCount += bucket.tabs.length;
    }
  }

  if (eligibleBuckets.length === 0) {
    return {
      groupedTabCount: 0,
      movedTabCount: 0,
      groupCount: 0,
      reusedGroupCount: 0,
      createdGroupCount: 0,
      singletonCount,
      skippedCount
    };
  }

  // Keep groups in the natural left-to-right order of their earliest tab
  eligibleBuckets.sort((a, b) => a.firstIndex - b.firstIndex);

  // Look up existing tab groups in the current window so we reuse matching titles
  const existingGroups =
    typeof windowId === 'number'
      ? await chromeApi.tabGroups.query({ windowId })
      : [];

  const existingByTitle = new Map();
  for (const group of existingGroups) {
    const key = (group.title || '').trim().toLowerCase();
    if (key && !existingByTitle.has(key)) {
      existingByTitle.set(key, group);
    }
  }

  let createdGroupCount = 0;
  let reusedGroupCount = 0;
  let groupedTabCount = 0;
  let movedTabCount = 0;

  async function createFreshGroup(bucketTabs, groupInfo, titleKey) {
    const groupId = await chromeApi.tabs.group({
      tabIds: bucketTabs.map((tab) => tab.id)
    });
    await chromeApi.tabGroups.update(groupId, {
      title: groupInfo.title,
      color: groupInfo.color
    });
    existingByTitle.set(titleKey, {
      id: groupId,
      title: groupInfo.title,
      color: groupInfo.color
    });
    createdGroupCount += 1;
    groupedTabCount += bucketTabs.length;
    movedTabCount += bucketTabs.length;
  }

  for (const { groupInfo, tabs: bucketTabs } of eligibleBuckets) {
    const titleKey = groupInfo.title.trim().toLowerCase();
    const existingGroup = existingByTitle.get(titleKey);

    if (existingGroup) {
      const tabsToAdd = bucketTabs
        .filter((tab) => tab.groupId !== existingGroup.id)
        .map((tab) => tab.id);

      if (tabsToAdd.length > 0) {
        try {
          await chromeApi.tabs.group({
            groupId: existingGroup.id,
            tabIds: tabsToAdd
          });
          reusedGroupCount += 1;
          groupedTabCount += bucketTabs.length;
          movedTabCount += tabsToAdd.length;
        } catch {
          // Chrome auto-deletes a group if earlier moves emptied it; recreate cleanly.
          await createFreshGroup(bucketTabs, groupInfo, titleKey);
        }
      } else {
        reusedGroupCount += 1;
        groupedTabCount += bucketTabs.length;
      }
    } else {
      await createFreshGroup(bucketTabs, groupInfo, titleKey);
    }
  }

  return {
    groupedTabCount,
    movedTabCount,
    groupCount: createdGroupCount + reusedGroupCount,
    reusedGroupCount,
    createdGroupCount,
    singletonCount,
    skippedCount
  };
}

/**
 * Close duplicate tabs in the current window to free RAM.
 */
export async function closeDuplicateTabs(chromeApi = globalThis.chrome) {
  if (!isExtensionContext(chromeApi)) {
    throw new Error('Chrome tabs API is only available inside the extension.');
  }

  const tabs = await chromeApi.tabs.query({ currentWindow: true });
  const duplicateIds = findDuplicateTabs(tabs);

  if (duplicateIds.length > 0) {
    await chromeApi.tabs.remove(duplicateIds);
  }

  return {
    closedCount: duplicateIds.length,
    remainingCount: tabs.length - duplicateIds.length
  };
}
