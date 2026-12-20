import { closeIfDuplicate, closeAllDuplicates, getTabUrl } from './dedup.js';

async function checkTabById(tabId) {
  try {
    await closeIfDuplicate(await chrome.tabs.get(tabId));
  } catch {
    // Tab closed before we could look at it.
  }
}

// Clean up duplicates that are already open.
chrome.runtime.onInstalled.addListener(() => void closeAllDuplicates());
chrome.runtime.onStartup.addListener(() => void closeAllDuplicates());

// A new tab, or a tab that moved to a new URL.
chrome.tabs.onCreated.addListener((tab) => {
  if (getTabUrl(tab)) void closeIfDuplicate(tab);
});

chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (changeInfo.url || changeInfo.status === 'complete') void closeIfDuplicate(tab);
});

// A tab dragged in from another window, or swapped in by prerendering.
chrome.tabs.onAttached.addListener((tabId) => void checkTabById(tabId));
chrome.tabs.onReplaced.addListener((addedTabId) => void checkTabById(addedTabId));
