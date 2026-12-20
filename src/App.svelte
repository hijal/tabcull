<script>
  import { onMount } from 'svelte';
  import { getGroupColorHex } from './lib/grouping.js';
  import {
    getWindowTabView,
    tidyAndGroupTabs,
    closeDuplicateTabs,
    toggleGroupCollapsed,
    collapseAllGroups,
    focusTab,
    closeTab
  } from './lib/tabs.js';
  import {
    AUTO_DEDUP_STORAGE_KEY,
    AUTO_GROUP_STORAGE_KEY,
    AUTO_CLOSED_COUNT_KEY,
    getAutoDedupSettings,
    setAutoCloseEnabled,
    setAutoGroupEnabled,
    deduplicateAllWindows,
    autoGroupAllWindows
  } from './lib/autoDedup.js';

  const isSidePanel =
    typeof document !== 'undefined' &&
    document.body?.dataset?.view === 'sidepanel';

  let windowId = $state(null);
  let totalTabs = $state(0);
  let groupCount = $state(0);
  let duplicateCount = $state(0);
  let groups = $state([]);
  let ungroupedTabs = $state([]);
  let isExtension = $state(true);

  let autoCloseDuplicates = $state(true);
  let autoGroupTabs = $state(true);
  let autoClosedCount = $state(0);

  let busy = $state(false);
  let hoveredGroupKey = $state(null);
  let pinnedGroupKey = $state(null);
  let hoveredTabId = $state(null);
  let status = $state({ text: '', tone: 'idle' });

  let hasDuplicates = $derived(duplicateCount > 0);
  let allCollapsed = $derived(
    groups.length > 0 && groups.every((group) => group.collapsed)
  );

  async function refreshView() {
    try {
      const [view, settings] = await Promise.all([
        getWindowTabView(),
        getAutoDedupSettings()
      ]);
      isExtension = view.isExtension;
      windowId = view.windowId;
      totalTabs = view.totalTabs;
      groupCount = view.groupCount;
      duplicateCount = view.duplicateCount;
      groups = view.groups;
      ungroupedTabs = view.ungroupedTabs;
      autoCloseDuplicates = settings.autoCloseDuplicates;
      autoGroupTabs = settings.autoGroupTabs;
      autoClosedCount = settings.autoClosedCount;
    } catch (err) {
      status = {
        text: err?.message || 'Could not inspect current window tabs.',
        tone: 'error'
      };
    }
  }

  onMount(() => {
    refreshView();

    const chromeApi = globalThis.chrome;
    if (!chromeApi) return;

    let refreshTimer = null;
    const scheduleRefresh = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        void refreshView();
      }, 60);
    };

    const tabEvents = [
      chromeApi.tabs?.onCreated,
      chromeApi.tabs?.onUpdated,
      chromeApi.tabs?.onRemoved,
      chromeApi.tabs?.onMoved,
      chromeApi.tabs?.onActivated,
      chromeApi.tabs?.onAttached,
      chromeApi.tabs?.onDetached,
      chromeApi.tabs?.onReplaced,
      chromeApi.tabGroups?.onCreated,
      chromeApi.tabGroups?.onUpdated,
      chromeApi.tabGroups?.onRemoved
    ].filter((ev) => ev?.addListener);

    for (const ev of tabEvents) {
      ev.addListener(scheduleRefresh);
    }

    const storageEvents = chromeApi.storage?.onChanged;
    const handleStorageChange = (changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes[AUTO_DEDUP_STORAGE_KEY]) {
        autoCloseDuplicates = Boolean(changes[AUTO_DEDUP_STORAGE_KEY].newValue);
      }
      if (changes[AUTO_GROUP_STORAGE_KEY]) {
        autoGroupTabs = Boolean(changes[AUTO_GROUP_STORAGE_KEY].newValue);
      }
      if (changes[AUTO_CLOSED_COUNT_KEY]) {
        autoClosedCount = Number(changes[AUTO_CLOSED_COUNT_KEY].newValue) || 0;
      }
    };
    storageEvents?.addListener?.(handleStorageChange);

    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      for (const ev of tabEvents) {
        ev.removeListener(scheduleRefresh);
      }
      storageEvents?.removeListener?.(handleStorageChange);
    };
  });

  async function handleOpenSidePanel() {
    const sidePanel = globalThis.chrome?.sidePanel;
    if (!sidePanel?.open || typeof windowId !== 'number') return;
    try {
      await sidePanel.open({ windowId });
      window.close();
    } catch (err) {
      status = {
        text: err?.message || 'Could not open Side Panel.',
        tone: 'error'
      };
    }
  }

  async function handleToggleAutoGroup() {
    if (busy || !isExtension) return;
    const nextValue = !autoGroupTabs;
    busy = true;
    try {
      await setAutoGroupEnabled(nextValue);
      autoGroupTabs = nextValue;
      if (nextValue) {
        await autoGroupAllWindows();
        await refreshView();
        status = { text: 'Auto-group ON.', tone: 'success' };
      } else {
        status = { text: 'Auto-group paused.', tone: 'info' };
      }
    } catch (err) {
      status = {
        text: err?.message || 'Could not update auto-group setting.',
        tone: 'error'
      };
    } finally {
      busy = false;
    }
  }

  async function handleToggleAutoClose() {
    if (busy || !isExtension) return;
    const nextValue = !autoCloseDuplicates;
    busy = true;
    try {
      await setAutoCloseEnabled(nextValue);
      autoCloseDuplicates = nextValue;
      if (nextValue) {
        const result = await deduplicateAllWindows();
        await refreshView();
        status =
          result.closedCount > 0
            ? {
                text: `Auto-dedup ON — closed ${result.closedCount} duplicate ${result.closedCount === 1 ? 'tab' : 'tabs'}.`,
                tone: 'success'
              }
            : { text: 'Auto-dedup ON.', tone: 'success' };
      } else {
        status = { text: 'Auto-dedup paused.', tone: 'info' };
      }
    } catch (err) {
      status = {
        text: err?.message || 'Could not update auto-dedup setting.',
        tone: 'error'
      };
    } finally {
      busy = false;
    }
  }

  async function handleTidy() {
    if (busy || !isExtension) return;
    busy = true;
    try {
      const result = await tidyAndGroupTabs();
      await refreshView();

      if (result.groupedTabCount === 0) {
        status = {
          text:
            result.singletonCount > 0
              ? 'No sites have 2+ open tabs to group.'
              : 'No groupable tabs found.',
          tone: 'info'
        };
      } else if (result.movedTabCount === 0) {
        status = { text: 'All matching site tabs are already grouped.', tone: 'info' };
      } else {
        status = {
          text: `Grouped ${result.movedTabCount} ${result.movedTabCount === 1 ? 'tab' : 'tabs'} across ${result.groupCount} ${result.groupCount === 1 ? 'site' : 'sites'}.`,
          tone: 'success'
        };
      }
    } catch (err) {
      status = { text: err?.message || 'Failed to group tabs.', tone: 'error' };
    } finally {
      busy = false;
    }
  }

  async function handleCloseDuplicates() {
    if (busy || !isExtension) return;
    busy = true;
    try {
      const result = await closeDuplicateTabs();
      await refreshView();
      status =
        result.closedCount === 0
          ? { text: 'No duplicate tabs found.', tone: 'info' }
          : {
              text: `Closed ${result.closedCount} duplicate ${result.closedCount === 1 ? 'tab' : 'tabs'}.`,
              tone: 'success'
            };
    } catch (err) {
      status = { text: err?.message || 'Failed to close duplicates.', tone: 'error' };
    } finally {
      busy = false;
    }
  }

  async function handleToggleCollapseAll() {
    if (busy || !isExtension || groups.length === 0) return;
    busy = true;
    try {
      await collapseAllGroups(!allCollapsed);
      await refreshView();
    } finally {
      busy = false;
    }
  }

  function handlePinGroup(key) {
    pinnedGroupKey = pinnedGroupKey === key ? null : key;
  }

  async function handleToggleChromeCollapse(event, group) {
    event.stopPropagation();
    await toggleGroupCollapsed(group.id, !group.collapsed);
    await refreshView();
  }

  async function handleFocusTab(tabId) {
    await focusTab(tabId);
    if (!isSidePanel) {
      window.close();
    }
  }

  async function handleCloseTab(event, tabId) {
    event.stopPropagation();
    await closeTab(tabId);
    await refreshView();
  }
</script>

<main class="shell" class:sidepanel={isSidePanel}>
  <header class="header">
    <div class="brand">
      <div class="logo" aria-hidden="true">
        <span class="bar bar-1"></span>
        <span class="bar bar-2"></span>
        <span class="bar bar-3"></span>
      </div>
      <div>
        <h1>TabCull</h1>
        <p class="subtitle">
          {totalTabs} {totalTabs === 1 ? 'tab' : 'tabs'} · {groupCount} {groupCount === 1 ? 'group' : 'groups'}
        </p>
      </div>
    </div>

    {#if !isSidePanel && isExtension}
      <button
        type="button"
        class="sidepanel-btn"
        title="Open persistent vertical Side Panel"
        onclick={handleOpenSidePanel}
      >
        Side Panel
      </button>
    {/if}
  </header>

  <section class="controls" aria-label="Controls">
    <button
      type="button"
      class="chip"
      class:on={autoGroupTabs}
      disabled={busy || !isExtension}
      onclick={handleToggleAutoGroup}
      aria-pressed={autoGroupTabs}
      title="Automatically group sites with 2+ tabs"
    >
      <span class="dot"></span>
      <span>Auto-group</span>
    </button>

    <button
      type="button"
      class="chip"
      class:on={autoCloseDuplicates}
      disabled={busy || !isExtension}
      onclick={handleToggleAutoClose}
      aria-pressed={autoCloseDuplicates}
      title="Automatically close duplicate tabs"
    >
      <span class="dot"></span>
      <span>Auto-dedup</span>
      {#if autoClosedCount > 0}
        <span class="chip-count">{autoClosedCount}</span>
      {/if}
    </button>

    <button
      type="button"
      class="chip action"
      disabled={busy || !isExtension}
      onclick={handleTidy}
      title="Group open tabs now"
    >
      Group
    </button>

    <button
      type="button"
      class="chip action"
      disabled={busy || !isExtension || groups.length === 0}
      onclick={handleToggleCollapseAll}
      title={allCollapsed ? 'Expand all Chrome groups' : 'Collapse all Chrome groups'}
    >
      {allCollapsed ? 'Expand' : 'Collapse'}
    </button>

    {#if hasDuplicates}
      <button
        type="button"
        class="chip warn"
        disabled={busy || !isExtension}
        onclick={handleCloseDuplicates}
      >
        Dedup ({duplicateCount})
      </button>
    {/if}
  </section>

  {#if !isExtension}
    <p class="status info" role="status">
      Load the built <code>chrome-v*</code> folder in Chrome to use TabCull.
    </p>
  {:else if status.text}
    <p class="status {status.tone}" role="status" aria-live="polite">
      {status.text}
    </p>
  {/if}

  <section class="group-list" aria-label="Site groups">
    {#if groups.length === 0 && ungroupedTabs.length === 0 && isExtension}
      <p class="empty">No tabs open in this window.</p>
    {/if}

    {#each groups as group (group.id)}
      {@const key = `g-${group.id}`}
      {@const colorHex = getGroupColorHex(group.color)}
      {@const isOpen = hoveredGroupKey === key || pinnedGroupKey === key}

      <div
        class="group-box"
        class:open={isOpen}
        role="region"
        aria-label={group.title}
        onmouseenter={() => (hoveredGroupKey = key)}
        onmouseleave={() => {
          if (hoveredGroupKey === key) hoveredGroupKey = null;
        }}
      >
        <div class="group-row">
          <button
            type="button"
            class="group-trigger"
            onclick={() => handlePinGroup(key)}
            title="Hover to view tabs · Click to keep open"
          >
            <span class="group-dot" style="background: {colorHex}"></span>
            <span class="group-name">{group.title}</span>
            <span class="group-count">{group.tabs.length}</span>
          </button>

          <button
            type="button"
            class="collapse-pill"
            class:is-collapsed={group.collapsed}
            onclick={(e) => handleToggleChromeCollapse(e, group)}
            title={group.collapsed
              ? 'Collapsed in Chrome tab bar (click to expand)'
              : 'Expanded in Chrome tab bar (click to collapse)'}
          >
            {group.collapsed ? 'Collapsed' : 'Collapse'}
          </button>
        </div>

        {#if isOpen}
          <ol class="numbered-list">
            {#each group.tabs as tab, idx (tab.id)}
              {@const isTabHovered = hoveredTabId === tab.id}
              <li
                class="numbered-item"
                class:active={tab.active}
                onmouseenter={() => (hoveredTabId = tab.id)}
                onmouseleave={() => {
                  if (hoveredTabId === tab.id) hoveredTabId = null;
                }}
              >
                <button
                  type="button"
                  class="tab-link"
                  title="{tab.title}\n{tab.url}"
                  onclick={() => handleFocusTab(tab.id)}
                >
                  <span class="num">{idx + 1}.</span>
                  <span class="tab-content">
                    <span class="url-line" class:expanded={isTabHovered}>
                      {isTabHovered ? tab.url : tab.displayUrl || tab.title}
                    </span>
                    {#if isTabHovered && tab.title}
                      <span class="title-hint">{tab.title}</span>
                    {/if}
                  </span>
                </button>

                <button
                  type="button"
                  class="close-btn"
                  aria-label="Close {tab.displayUrl || tab.title}"
                  title="Close tab"
                  onclick={(e) => handleCloseTab(e, tab.id)}
                >
                  ×
                </button>
              </li>
            {/each}
          </ol>
        {/if}
      </div>
    {/each}

    {#if ungroupedTabs.length > 0}
      {@const key = 'ungrouped'}
      {@const isOpen = hoveredGroupKey === key || pinnedGroupKey === key}

      <div
        class="group-box muted-box"
        class:open={isOpen}
        role="region"
        aria-label="Single tabs"
        onmouseenter={() => (hoveredGroupKey = key)}
        onmouseleave={() => {
          if (hoveredGroupKey === key) hoveredGroupKey = null;
        }}
      >
        <div class="group-row">
          <button
            type="button"
            class="group-trigger"
            onclick={() => handlePinGroup(key)}
            title="Hover to view single tabs · Click to keep open"
          >
            <span class="group-dot" style="background: #64748b"></span>
            <span class="group-name">Other tabs</span>
            <span class="group-count">{ungroupedTabs.length}</span>
          </button>
        </div>

        {#if isOpen}
          <ol class="numbered-list">
            {#each ungroupedTabs as tab, idx (tab.id)}
              {@const isTabHovered = hoveredTabId === tab.id}
              <li
                class="numbered-item"
                class:active={tab.active}
                onmouseenter={() => (hoveredTabId = tab.id)}
                onmouseleave={() => {
                  if (hoveredTabId === tab.id) hoveredTabId = null;
                }}
              >
                <button
                  type="button"
                  class="tab-link"
                  title="{tab.title}\n{tab.url}"
                  onclick={() => handleFocusTab(tab.id)}
                >
                  <span class="num">{idx + 1}.</span>
                  <span class="tab-content">
                    <span class="url-line" class:expanded={isTabHovered}>
                      {isTabHovered ? tab.url : tab.displayUrl || tab.title}
                    </span>
                    {#if isTabHovered && tab.title}
                      <span class="title-hint">{tab.title}</span>
                    {/if}
                  </span>
                </button>

                <button
                  type="button"
                  class="close-btn"
                  aria-label="Close {tab.displayUrl || tab.title}"
                  title="Close tab"
                  onclick={(e) => handleCloseTab(e, tab.id)}
                >
                  ×
                </button>
              </li>
            {/each}
          </ol>
        {/if}
      </div>
    {/if}
  </section>
</main>

<style>
  .shell {
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    max-height: 580px;
    overflow: hidden;
  }

  .shell.sidepanel {
    height: 100vh;
    max-height: none;
  }

  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .logo {
    width: 26px;
    height: 26px;
    border-radius: 7px;
    background: #1a2335;
    border: 1px solid var(--border);
    padding: 5px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 3px;
  }

  .bar {
    display: block;
    height: 2.8px;
    border-radius: 99px;
  }

  .bar-1 {
    width: 100%;
    background: #38bdf8;
  }

  .bar-2 {
    width: 78%;
    background: #a78bfa;
  }

  .bar-3 {
    width: 56%;
    background: #34d399;
  }

  h1 {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .subtitle {
    margin: 0;
    font-size: 11px;
    color: var(--muted);
  }

  .sidepanel-btn {
    padding: 5px 9px;
    border-radius: 7px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.14s ease, border-color 0.14s ease;
  }

  .sidepanel-btn:hover {
    background: var(--surface-hover);
    border-color: var(--accent);
  }

  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    flex-shrink: 0;
  }

  .chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 8px;
    border-radius: 7px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--muted);
    font: inherit;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
  }

  .chip:hover:not(:disabled) {
    background: var(--surface-hover);
    color: var(--text);
  }

  .chip:disabled {
    opacity: 0.48;
    cursor: not-allowed;
  }

  .chip.on {
    color: var(--text);
    border-color: rgba(52, 211, 153, 0.38);
    background: rgba(52, 211, 153, 0.08);
  }

  .chip.action {
    color: var(--text);
  }

  .chip.warn {
    color: #fbbf24;
    border-color: rgba(245, 158, 11, 0.45);
    background: rgba(245, 158, 11, 0.1);
  }

  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #475569;
  }

  .chip.on .dot {
    background: var(--success);
  }

  .chip-count {
    font-size: 10px;
    padding: 0 5px;
    border-radius: 999px;
    background: rgba(52, 211, 153, 0.18);
    color: var(--success);
  }

  .status {
    margin: 0;
    padding: 6px 9px;
    border-radius: 7px;
    font-size: 11.5px;
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--muted);
    flex-shrink: 0;
  }

  .status.success {
    color: var(--success);
    border-color: rgba(52, 211, 153, 0.35);
    background: rgba(52, 211, 153, 0.08);
  }

  .status.error {
    color: var(--error);
    border-color: rgba(248, 113, 113, 0.35);
    background: rgba(248, 113, 113, 0.08);
  }

  .status.info {
    color: #cbd5e1;
  }

  .group-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-right: 2px;
  }

  .group-list::-webkit-scrollbar {
    width: 5px;
  }

  .group-list::-webkit-scrollbar-thumb {
    background: #2c384f;
    border-radius: 99px;
  }

  .empty {
    margin: 14px 0;
    text-align: center;
    color: var(--muted);
    font-size: 12px;
  }

  .group-box {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 9px;
    overflow: hidden;
    flex-shrink: 0;
    transition: border-color 0.14s ease;
  }

  .group-box.open {
    border-color: rgba(56, 189, 248, 0.45);
  }

  .group-box.muted-box {
    opacity: 0.9;
  }

  .group-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding-right: 8px;
  }

  .group-trigger {
    flex: 1;
    min-width: 0;
    padding: 9px 10px;
    background: transparent;
    border: none;
    color: var(--text);
    font: inherit;
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    text-align: left;
  }

  .group-dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .group-name {
    font-size: 13px;
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .group-count {
    font-size: 11px;
    font-weight: 600;
    color: var(--muted);
    background: rgba(148, 163, 184, 0.12);
    padding: 0 6px;
    border-radius: 999px;
    flex-shrink: 0;
  }

  .collapse-pill {
    padding: 3px 7px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: rgba(15, 20, 30, 0.5);
    color: var(--muted);
    font: inherit;
    font-size: 10.5px;
    font-weight: 600;
    cursor: pointer;
    flex-shrink: 0;
    transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
  }

  .collapse-pill:hover {
    color: var(--text);
    border-color: #3a4a66;
  }

  .collapse-pill.is-collapsed {
    color: var(--accent);
    border-color: rgba(56, 189, 248, 0.4);
    background: rgba(56, 189, 248, 0.1);
  }

  .numbered-list {
    list-style: none;
    margin: 0;
    padding: 4px 6px 6px;
    border-top: 1px solid rgba(39, 50, 71, 0.8);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .numbered-item {
    display: flex;
    align-items: flex-start;
    gap: 4px;
    border-radius: 6px;
    transition: background 0.12s ease;
  }

  .numbered-item:hover {
    background: var(--surface-hover);
  }

  .numbered-item.active {
    background: var(--surface-active);
    box-shadow: inset 2px 0 0 var(--accent);
  }

  .tab-link {
    flex: 1;
    min-width: 0;
    padding: 5px 6px;
    background: transparent;
    border: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    display: flex;
    align-items: flex-start;
    gap: 6px;
    cursor: pointer;
  }

  .num {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--muted);
    min-width: 18px;
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
  }

  .tab-content {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
    gap: 2px;
  }

  .url-line {
    font-size: 12px;
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .url-line.expanded {
    white-space: normal;
    word-break: break-all;
    color: var(--accent);
  }

  .title-hint {
    font-size: 10.5px;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .close-btn {
    opacity: 0;
    width: 20px;
    height: 20px;
    margin: 3px 3px 0 0;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: var(--muted);
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
    flex-shrink: 0;
    transition: opacity 0.12s ease, background 0.12s ease, color 0.12s ease;
  }

  .numbered-item:hover .close-btn,
  .close-btn:focus-visible {
    opacity: 1;
  }

  .close-btn:hover {
    background: rgba(248, 113, 113, 0.18);
    color: var(--error);
  }
</style>
