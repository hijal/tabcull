import { getTabUrl } from './lib/tabs.js';
import {
  ensureDefaultAutoDedupSettings,
  processTabEvent,
  deduplicateAllWindows,
  autoGroupAllWindows,
  syncWindowGroupTitles
} from './lib/autoDedup.js';

// Clicking the toolbar icon opens the Side Panel (TabCull's vertical tab list).
chrome.sidePanel
  ?.setPanelBehavior?.({ openPanelOnActionClick: true })
  ?.catch?.(() => {});

async function inspectTabById(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab) {
      await processTabEvent(tab);
    }
  } catch {
    // Tab may have already been closed before lookup completed.
  }
}

async function sweepAllWindows() {
  await deduplicateAllWindows();
  await autoGroupAllWindows();
  const tabs = await chrome.tabs.query({});
  const windowIds = new Set(tabs.map((tab) => tab.windowId));
  await Promise.all([...windowIds].map((id) => syncWindowGroupTitles(id)));
}

chrome.runtime.onInstalled.addListener(() => {
  void (async () => {
    await ensureDefaultAutoDedupSettings();
    await sweepAllWindows();
  })();
});

chrome.runtime.onStartup.addListener(() => {
  void sweepAllWindows();
});

chrome.tabs.onCreated.addListener((tab) => {
  if (getTabUrl(tab)) {
    void processTabEvent(tab);
  }
});

chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (changeInfo.url || changeInfo.status === 'complete') {
    void processTabEvent(tab);
  }
  // A tab joined or left a group: update the "Site · N" counts.
  if ('groupId' in changeInfo) {
    void syncWindowGroupTitles(tab.windowId);
  }
});

chrome.tabs.onRemoved.addListener((_tabId, removeInfo) => {
  if (!removeInfo.isWindowClosing) {
    void syncWindowGroupTitles(removeInfo.windowId);
  }
});

chrome.tabs.onDetached.addListener((_tabId, detachInfo) => {
  void syncWindowGroupTitles(detachInfo.oldWindowId);
});

chrome.tabs.onAttached.addListener((tabId) => {
  void inspectTabById(tabId);
});

chrome.tabs.onReplaced.addListener((addedTabId) => {
  void inspectTabById(addedTabId);
});
