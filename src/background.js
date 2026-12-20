import { getTabUrl } from './lib/tabs.js';
import {
  ensureDefaultAutoDedupSettings,
  processTabEvent,
  deduplicateAllWindows,
  autoGroupAllWindows
} from './lib/autoDedup.js';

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
});

chrome.tabs.onAttached.addListener((tabId) => {
  void inspectTabById(tabId);
});

chrome.tabs.onReplaced.addListener((addedTabId) => {
  void inspectTabById(addedTabId);
});
