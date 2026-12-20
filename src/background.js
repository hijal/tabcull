import { getTabUrl } from './lib/tabs.js';
import {
  ensureDefaultAutoDedupSettings,
  deduplicateTab,
  deduplicateAllWindows
} from './lib/autoDedup.js';

async function inspectTabById(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab) {
      await deduplicateTab(tab);
    }
  } catch {
    // Tab may have already been closed before lookup completed.
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void (async () => {
    await ensureDefaultAutoDedupSettings();
    await deduplicateAllWindows();
  })();
});

chrome.runtime.onStartup.addListener(() => {
  void deduplicateAllWindows();
});

chrome.tabs.onCreated.addListener((tab) => {
  if (getTabUrl(tab)) {
    void deduplicateTab(tab);
  }
});

chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (changeInfo.url || changeInfo.status === 'complete') {
    void deduplicateTab(tab);
  }
});

chrome.tabs.onAttached.addListener((tabId) => {
  void inspectTabById(tabId);
});

chrome.tabs.onReplaced.addListener((addedTabId) => {
  void inspectTabById(addedTabId);
});
