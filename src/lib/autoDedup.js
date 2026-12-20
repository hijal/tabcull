import { getTabUrl, normalizeUrlForDedup, findDuplicateTabs } from './tabs.js';

export const AUTO_DEDUP_STORAGE_KEY = 'autoCloseDuplicates';
export const AUTO_CLOSED_COUNT_KEY = 'autoClosedCount';

export const DEFAULT_AUTO_DEDUP_SETTINGS = {
  autoCloseDuplicates: true,
  autoClosedCount: 0
};

// Serialize deduplication per window so rapid onCreated/onUpdated events
// cannot race and accidentally close both copies of a duplicate tab.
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
      [AUTO_CLOSED_COUNT_KEY]: DEFAULT_AUTO_DEDUP_SETTINGS.autoClosedCount
    });

    return {
      autoCloseDuplicates:
        typeof stored[AUTO_DEDUP_STORAGE_KEY] === 'boolean'
          ? stored[AUTO_DEDUP_STORAGE_KEY]
          : DEFAULT_AUTO_DEDUP_SETTINGS.autoCloseDuplicates,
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

export async function ensureDefaultAutoDedupSettings(chromeApi = globalThis.chrome) {
  if (!chromeApi?.storage?.local?.get || !chromeApi?.storage?.local?.set) {
    return { ...DEFAULT_AUTO_DEDUP_SETTINGS };
  }

  const stored = await chromeApi.storage.local.get([
    AUTO_DEDUP_STORAGE_KEY,
    AUTO_CLOSED_COUNT_KEY
  ]);

  const patch = {};
  if (typeof stored[AUTO_DEDUP_STORAGE_KEY] !== 'boolean') {
    patch[AUTO_DEDUP_STORAGE_KEY] = DEFAULT_AUTO_DEDUP_SETTINGS.autoCloseDuplicates;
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
    // Fallback to removing one-by-one if one tab was already closed by the user.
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
 *
 * Behavior:
 * - Keeps the existing tab (pinned > active > leftmost) and closes the new duplicate.
 * - If the newly opened/navigated duplicate tab was active, switches focus to the
 *   existing tab so the user lands directly on it without losing scroll/form state.
 * - Never auto-closes pinned tabs or internal browser pages.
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

  // Fast pre-check before queuing so internal/blank tabs skip immediately.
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
      // Never auto-close a pinned tab; close any non-pinned duplicates instead.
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
  const byWindow = new Map();

  for (const tab of allTabs) {
    if (typeof tab?.windowId !== 'number') continue;
    if (!byWindow.has(tab.windowId)) {
      byWindow.set(tab.windowId, []);
    }
    byWindow.get(tab.windowId).push(tab);
  }

  let totalClosed = 0;

  for (const [windowId] of byWindow) {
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
