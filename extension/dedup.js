// Duplicate tab detection and closing. Every function takes the `chrome`
// object as an argument so the logic can be tested without a browser.

const INTERNAL_PROTOCOLS = new Set([
  'chrome:',
  'chrome-extension:',
  'chrome-search:',
  'devtools:',
  'edge:',
  'brave:',
  'about:',
  'view-source:'
]);

export function getTabUrl(tab) {
  return tab?.url || tab?.pendingUrl || '';
}

/**
 * Turn a URL into the key used to compare tabs. Ignores #hash and trailing
 * slashes. Returns null for browser-internal pages, which are never closed.
 */
export function normalizeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (INTERNAL_PROTOCOLS.has(parsed.protocol)) return null;

  parsed.hash = '';
  parsed.pathname = parsed.pathname.replace(/\/+$/, '') || '/';
  const normalized = parsed.toString();
  return parsed.search === '' ? normalized.replace(/\?$/, '') : normalized;
}

// Which tab to keep among duplicates: pinned, then active, then leftmost.
function keepFirst(a, b) {
  if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
  if (Boolean(a.active) !== Boolean(b.active)) return a.active ? -1 : 1;
  return (a.index ?? 0) - (b.index ?? 0);
}

/**
 * IDs of the tabs to close in one window's tab list. Keeps one tab per URL
 * and never closes a pinned tab.
 */
export function findDuplicateTabs(tabs) {
  const byUrl = new Map();
  for (const tab of tabs) {
    if (typeof tab?.id !== 'number') continue;
    const key = normalizeUrl(getTabUrl(tab));
    if (!key) continue;
    if (!byUrl.has(key)) byUrl.set(key, []);
    byUrl.get(key).push(tab);
  }

  const ids = [];
  for (const same of byUrl.values()) {
    if (same.length < 2) continue;
    for (const tab of [...same].sort(keepFirst).slice(1)) {
      if (!tab.pinned) ids.push(tab.id);
    }
  }
  return ids;
}

// Run one window's work at a time, so two tabs opening together can never
// both be closed as each other's duplicate.
const windowQueues = new Map();

function runInWindowQueue(windowId, task) {
  const previous = windowQueues.get(windowId) || Promise.resolve();
  const next = previous.catch(() => {}).then(task);
  windowQueues.set(windowId, next);
  next.finally(() => {
    if (windowQueues.get(windowId) === next) windowQueues.delete(windowId);
  });
  return next;
}

async function removeTabs(ids, chromeApi) {
  if (ids.length === 0) return 0;
  try {
    await chromeApi.tabs.remove(ids);
    return ids.length;
  } catch {
    // One of them was already gone: close the rest one by one.
    let removed = 0;
    for (const id of ids) {
      try {
        await chromeApi.tabs.remove(id);
        removed += 1;
      } catch {
        // Already closed.
      }
    }
    return removed;
  }
}

/**
 * Called when a tab opens or navigates. If another tab in the same window
 * already has this URL, close the new tab and, if it was in front, switch
 * to the existing one.
 */
export function closeIfDuplicate(tab, chromeApi = globalThis.chrome) {
  if (typeof tab?.id !== 'number' || typeof tab?.windowId !== 'number') {
    return Promise.resolve(0);
  }
  if (!normalizeUrl(getTabUrl(tab))) return Promise.resolve(0);

  return runInWindowQueue(tab.windowId, async () => {
    const windowTabs = await chromeApi.tabs.query({ windowId: tab.windowId });
    const current = windowTabs.find((item) => item.id === tab.id);
    if (!current) return 0;

    const key = normalizeUrl(getTabUrl(current));
    if (!key) return 0;

    const others = windowTabs
      .filter(
        (item) =>
          typeof item.id === 'number' &&
          item.id !== current.id &&
          normalizeUrl(getTabUrl(item)) === key
      )
      .sort(keepFirst);
    if (others.length === 0) return 0;

    // A pinned tab is always kept, so the unpinned copies go instead.
    if (current.pinned) {
      return removeTabs(
        others.filter((item) => !item.pinned).map((item) => item.id),
        chromeApi
      );
    }

    const keeper = others[0];
    if (current.active) {
      try {
        await chromeApi.tabs.update(keeper.id, { active: true });
      } catch {
        // Keeper closed meanwhile; still close the duplicate.
      }
    }
    const extra = others.slice(1).filter((item) => !item.pinned).map((item) => item.id);
    return removeTabs([current.id, ...extra], chromeApi);
  });
}

/**
 * Close the duplicates already open in every window (run when the extension
 * is installed and when Chrome starts).
 */
export async function closeAllDuplicates(chromeApi = globalThis.chrome) {
  const allTabs = await chromeApi.tabs.query({});
  const windowIds = new Set(allTabs.map((tab) => tab.windowId));

  let closed = 0;
  for (const windowId of windowIds) {
    closed += await runInWindowQueue(windowId, async () => {
      const tabs = await chromeApi.tabs.query({ windowId });
      return removeTabs(findDuplicateTabs(tabs), chromeApi);
    });
  }
  return closed;
}
