import {
  getTabUrl,
  normalizeUrlForDedup,
  findDuplicateTabs,
  tidyAndGroupTabs,
  syncGroupTitles
} from './tabs.js';

export const AUTO_DEDUP_STORAGE_KEY = 'autoCloseDuplicates';
export const AUTO_GROUP_STORAGE_KEY = 'autoGroupTabs';
export const AUTO_CLOSED_COUNT_KEY = 'autoClosedCount';

export const DEFAULT_AUTO_DEDUP_SETTINGS = {
  autoCloseDuplicates: true,
  autoGroupTabs: true,
  autoClosedCount: 0
};

// Serialize deduplication and auto-grouping per window so rapid Chrome events
// never race against each other.
const windowQueues = new Map();

function enqueueForWindow(windowId, task) {
  const key = windowId ?? 'global';
  const previous = windowQueues.get(key) || Promise.resolve();
  const next = previous.catch(() => {}).then(task);
  windowQueues.set(key, next);
  next.finally(() => {
    if (windowQueues.get(key) === next) {
      windowQueues.delete(key);
    }
  });
  return next;
}

export async function getAutoDedupSettings(chromeApi = globalThis.chrome) {
  if (!chromeApi?.storage?.local?.get) {
    return { ...DEFAULT_AUTO_DEDUP_SETTINGS };
  }

  try {
    const stored = await chromeApi.storage.local.get({
      [AUTO_DEDUP_STORAGE_KEY]: DEFAULT_AUTO_DEDUP_SETTINGS.autoCloseDuplicates,
      [AUTO_GROUP_STORAGE_KEY]: DEFAULT_AUTO_DEDUP_SETTINGS.autoGroupTabs,
      [AUTO_CLOSED_COUNT_KEY]: DEFAULT_AUTO_DEDUP_SETTINGS.autoClosedCount
    });

    return {
      autoCloseDuplicates:
        typeof stored[AUTO_DEDUP_STORAGE_KEY] === 'boolean'
          ? stored[AUTO_DEDUP_STORAGE_KEY]
          : DEFAULT_AUTO_DEDUP_SETTINGS.autoCloseDuplicates,
      autoGroupTabs:
        typeof stored[AUTO_GROUP_STORAGE_KEY] === 'boolean'
          ? stored[AUTO_GROUP_STORAGE_KEY]
          : DEFAULT_AUTO_DEDUP_SETTINGS.autoGroupTabs,
      autoClosedCount:
        typeof stored[AUTO_CLOSED_COUNT_KEY] === 'number' &&
        stored[AUTO_CLOSED_COUNT_KEY] >= 0
          ? stored[AUTO_CLOSED_COUNT_KEY]
          : DEFAULT_AUTO_DEDUP_SETTINGS.autoClosedCount
    };
  } catch {
    return { ...DEFAULT_AUTO_DEDUP_SETTINGS };
  }
}

export async function setAutoCloseEnabled(enabled, chromeApi = globalThis.chrome) {
  const value = Boolean(enabled);
  if (chromeApi?.storage?.local?.set) {
    await chromeApi.storage.local.set({ [AUTO_DEDUP_STORAGE_KEY]: value });
  }
  return value;
}

export async function setAutoGroupEnabled(enabled, chromeApi = globalThis.chrome) {
  const value = Boolean(enabled);
  if (chromeApi?.storage?.local?.set) {
    await chromeApi.storage.local.set({ [AUTO_GROUP_STORAGE_KEY]: value });
  }
  return value;
}

export async function ensureDefaultAutoDedupSettings(chromeApi = globalThis.chrome) {
  if (!chromeApi?.storage?.local?.get || !chromeApi?.storage?.local?.set) {
    return { ...DEFAULT_AUTO_DEDUP_SETTINGS };
  }

  const stored = await chromeApi.storage.local.get([
    AUTO_DEDUP_STORAGE_KEY,
    AUTO_GROUP_STORAGE_KEY,
    AUTO_CLOSED_COUNT_KEY
  ]);

  const patch = {};
  if (typeof stored[AUTO_DEDUP_STORAGE_KEY] !== 'boolean') {
    patch[AUTO_DEDUP_STORAGE_KEY] = DEFAULT_AUTO_DEDUP_SETTINGS.autoCloseDuplicates;
  }
  if (typeof stored[AUTO_GROUP_STORAGE_KEY] !== 'boolean') {
    patch[AUTO_GROUP_STORAGE_KEY] = DEFAULT_AUTO_DEDUP_SETTINGS.autoGroupTabs;
  }
  if (typeof stored[AUTO_CLOSED_COUNT_KEY] !== 'number') {
    patch[AUTO_CLOSED_COUNT_KEY] = DEFAULT_AUTO_DEDUP_SETTINGS.autoClosedCount;
  }

  if (Object.keys(patch).length > 0) {
    await chromeApi.storage.local.set(patch);
  }

  return getAutoDedupSettings(chromeApi);
}

async function incrementAutoClosedCount(delta, chromeApi = globalThis.chrome) {
  if (!delta || delta <= 0 || !chromeApi?.storage?.local?.set) return;
  try {
    const { autoClosedCount } = await getAutoDedupSettings(chromeApi);
    await chromeApi.storage.local.set({
      [AUTO_CLOSED_COUNT_KEY]: autoClosedCount + delta
    });
  } catch {
    // Non-critical stat update; ignore storage errors.
  }
}

function compareKeeperPriority(a, b) {
  if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
  if (Boolean(a.active) !== Boolean(b.active)) return a.active ? -1 : 1;
  return (a.index ?? 0) - (b.index ?? 0);
}

async function safeRemoveTabs(tabIds, chromeApi) {
  if (!tabIds.length) return 0;
  try {
    await chromeApi.tabs.remove(tabIds);
    return tabIds.length;
  } catch {
    let removed = 0;
    for (const id of tabIds) {
      try {
        await chromeApi.tabs.remove(id);
        removed += 1;
      } catch {
        // Tab no longer exists.
      }
    }
    return removed;
  }
}

/**
 * Automatically remove a duplicate tab when a tab is created, navigated,
 * attached, or replaced in a window.
 */
export async function deduplicateTab(tab, chromeApi = globalThis.chrome) {
  if (
    !chromeApi?.tabs?.query ||
    !chromeApi?.tabs?.remove ||
    typeof tab?.id !== 'number' ||
    typeof tab?.windowId !== 'number'
  ) {
    return { closedCount: 0, focusedTabId: null };
  }

  const initialUrl = normalizeUrlForDedup(getTabUrl(tab));
  if (!initialUrl) {
    return { closedCount: 0, focusedTabId: null };
  }

  return enqueueForWindow(tab.windowId, async () => {
    const { autoCloseDuplicates } = await getAutoDedupSettings(chromeApi);
    if (!autoCloseDuplicates) {
      return { closedCount: 0, focusedTabId: null };
    }

    const windowTabs = await chromeApi.tabs.query({ windowId: tab.windowId });
    const currentTab = windowTabs.find((item) => item.id === tab.id);
    if (!currentTab) {
      return { closedCount: 0, focusedTabId: null };
    }

    const normalizedUrl = normalizeUrlForDedup(getTabUrl(currentTab));
    if (!normalizedUrl) {
      return { closedCount: 0, focusedTabId: null };
    }

    const matches = windowTabs
      .filter(
        (item) =>
          typeof item.id === 'number' &&
          item.id !== currentTab.id &&
          normalizeUrlForDedup(getTabUrl(item)) === normalizedUrl
      )
      .sort(compareKeeperPriority);

    if (matches.length === 0) {
      return { closedCount: 0, focusedTabId: null };
    }

    let idsToClose = [];
    let focusedTabId = null;

    if (currentTab.pinned) {
      idsToClose = matches.filter((item) => !item.pinned).map((item) => item.id);
    } else {
      const keeper = matches[0];
      idsToClose = [
        currentTab.id,
        ...matches.slice(1).filter((item) => !item.pinned).map((item) => item.id)
      ];

      if (currentTab.active && typeof chromeApi.tabs.update === 'function') {
        try {
          await chromeApi.tabs.update(keeper.id, { active: true });
          focusedTabId = keeper.id;
        } catch {
          // Keeper may have been closed concurrently; proceed safely.
        }
      }
    }

    if (idsToClose.length === 0) {
      return { closedCount: 0, focusedTabId: null };
    }

    const closedCount = await safeRemoveTabs(idsToClose, chromeApi);
    if (closedCount > 0) {
      await incrementAutoClosedCount(closedCount, chromeApi);
    }

    return { closedCount, focusedTabId };
  });
}

/**
 * Automatically group 2+ tabs from the same root domain in a window
 * when `autoGroupTabs` is enabled.
 */
export async function autoGroupWindow(windowId, chromeApi = globalThis.chrome) {
  if (
    !chromeApi?.tabs?.query ||
    !chromeApi?.tabGroups?.query ||
    typeof windowId !== 'number'
  ) {
    return { movedTabCount: 0, groupCount: 0 };
  }

  return enqueueForWindow(windowId, async () => {
    const { autoGroupTabs } = await getAutoDedupSettings(chromeApi);
    if (!autoGroupTabs) {
      return { movedTabCount: 0, groupCount: 0 };
    }

    return tidyAndGroupTabs(chromeApi, { windowId });
  });
}

/**
 * Refresh the "Site · N" tab counts of a window's groups, queued behind any
 * dedup/grouping work already running for that window.
 */
export function syncWindowGroupTitles(windowId, chromeApi = globalThis.chrome) {
  if (typeof windowId !== 'number') return Promise.resolve(0);
  return enqueueForWindow(windowId, () => syncGroupTitles(windowId, chromeApi));
}

/**
 * Handle a single tab event end-to-end: deduplicate first, then auto-group
 * if the tab is still open.
 */
export async function processTabEvent(tab, chromeApi = globalThis.chrome) {
  if (typeof tab?.windowId !== 'number') {
    return { closedCount: 0, movedTabCount: 0 };
  }

  const dedup = await deduplicateTab(tab, chromeApi);
  if (dedup.closedCount > 0) {
    return { closedCount: dedup.closedCount, movedTabCount: 0 };
  }

  const grouped = await autoGroupWindow(tab.windowId, chromeApi);
  return { closedCount: 0, movedTabCount: grouped.movedTabCount || 0 };
}

/**
 * Sweep all open windows and remove any existing duplicate tabs per window.
 */
export async function deduplicateAllWindows(
  chromeApi = globalThis.chrome,
  { respectSetting = true } = {}
) {
  if (!chromeApi?.tabs?.query || !chromeApi?.tabs?.remove) {
    return { closedCount: 0 };
  }

  if (respectSetting) {
    const { autoCloseDuplicates } = await getAutoDedupSettings(chromeApi);
    if (!autoCloseDuplicates) {
      return { closedCount: 0 };
    }
  }

  const allTabs = await chromeApi.tabs.query({});
  const windowIds = new Set();
  for (const tab of allTabs) {
    if (typeof tab?.windowId === 'number') {
      windowIds.add(tab.windowId);
    }
  }

  let totalClosed = 0;

  for (const windowId of windowIds) {
    const closedInWindow = await enqueueForWindow(windowId, async () => {
      if (respectSetting) {
        const { autoCloseDuplicates } = await getAutoDedupSettings(chromeApi);
        if (!autoCloseDuplicates) return 0;
      }

      const freshTabs = await chromeApi.tabs.query({ windowId });
      const duplicateIds = findDuplicateTabs(freshTabs);
      if (duplicateIds.length === 0) return 0;

      return safeRemoveTabs(duplicateIds, chromeApi);
    });

    totalClosed += closedInWindow;
  }

  if (totalClosed > 0) {
    await incrementAutoClosedCount(totalClosed, chromeApi);
  }

  return { closedCount: totalClosed };
}

/**
 * Sweep all open windows and auto-group sites with 2+ tabs.
 */
export async function autoGroupAllWindows(
  chromeApi = globalThis.chrome,
  { respectSetting = true } = {}
) {
  if (!chromeApi?.tabs?.query || !chromeApi?.tabGroups?.query) {
    return { movedTabCount: 0, groupCount: 0 };
  }

  if (respectSetting) {
    const { autoGroupTabs } = await getAutoDedupSettings(chromeApi);
    if (!autoGroupTabs) {
      return { movedTabCount: 0, groupCount: 0 };
    }
  }

  const allTabs = await chromeApi.tabs.query({});
  const windowIds = new Set();
  for (const tab of allTabs) {
    if (typeof tab?.windowId === 'number') {
      windowIds.add(tab.windowId);
    }
  }

  let movedTabCount = 0;
  let groupCount = 0;

  for (const windowId of windowIds) {
    const res = await enqueueForWindow(windowId, async () => {
      if (respectSetting) {
        const { autoGroupTabs } = await getAutoDedupSettings(chromeApi);
        if (!autoGroupTabs) return { movedTabCount: 0, groupCount: 0 };
      }
      return tidyAndGroupTabs(chromeApi, { windowId });
    });

    movedTabCount += res.movedTabCount || 0;
    groupCount += res.groupCount || 0;
  }

  return { movedTabCount, groupCount };
}
