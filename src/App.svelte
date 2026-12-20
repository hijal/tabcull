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
  let hoveredGroupId = $state(null);
  let hoveredTabId = $state(null);
  let ungroupedCollapsed = $state(false);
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

  async function handleToggleGroup(group) {
    const nextCollapsed = !group.collapsed;
    // If the user just clicked to collapse, clear hover preview immediately so feedback feels instant
    if (nextCollapsed && hoveredGroupId === group.id) {
      hoveredGroupId = null;
    }
    await toggleGroupCollapsed(group.id, nextCollapsed);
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

    <div class="header-actions">
      {#if !isSidePanel && isExtension}
        <button
          type="button"
          class="icon-btn"
          title="Open persistent vertical Side Panel"
          onclick={handleOpenSidePanel}
        >
          Side Panel
        </button>
      {/if}
    </div>
  </header>

  <section class="toggles" aria-label="Automatic settings">
    <button
      type="button"
      class="toggle-chip"
      class:on={autoGroupTabs}
      disabled={busy || !isExtension}
      onclick={handleToggleAutoGroup}
      aria-pressed={autoGroupTabs}
    >
      <span class="dot"></span>
      <span>Auto-group</span>
    </button>

    <button
      type="button"
      class="toggle-chip"
      class:on={autoCloseDuplicates}
      disabled={busy || !isExtension}
      onclick={handleToggleAutoClose}
      aria-pressed={autoCloseDuplicates}
    >
      <span class="dot"></span>
      <span>Auto-dedup</span>
      {#if autoClosedCount > 0}
        <span class="chip-count" title="Auto-closed duplicates">{autoClosedCount}</span>
      {/if}
    </button>
  </section>

  <section class="toolbar">
    <button
      type="button"
      class="tool-btn primary"
      disabled={busy || !isExtension}
      onclick={handleTidy}
    >
      Group Now
    </button>

    <button
      type="button"
      class="tool-btn"
      disabled={busy || !isExtension || groups.length === 0}
      onclick={handleToggleCollapseAll}
    >
      {allCollapsed ? 'Expand All' : 'Collapse All'}
    </button>

    {#if hasDuplicates}
      <button
        type="button"
        class="tool-btn warn"
        disabled={busy || !isExtension}
        onclick={handleCloseDuplicates}
      >
        Dedup ({duplicateCount})
      </button>
    {/if}
  </section>

  {#if !isExtension}
    <p class="status info" role="status">
      Load the built <code>chrome-v*</code> folder in Chrome to use live tab grouping and Side Panel.
    </p>
  {:else if status.text}
    <p class="status {status.tone}" role="status" aria-live="polite">
      {status.text}
    </p>
  {/if}

  <section class="tab-list" aria-label="Grouped tabs">
    {#if groups.length === 0 && ungroupedTabs.length === 0 && isExtension}
      <p class="empty">No tabs open in this window.</p>
    {/if}

    {#each groups as group (group.id)}
      {@const colorHex = getGroupColorHex(group.color)}
      {@const isExpanded = !group.collapsed || hoveredGroupId === group.id}
      {@const isHoverPreview = group.collapsed && hoveredGroupId === group.id}

      <div
        class="group-card"
        class:collapsed={group.collapsed}
        class:hover-preview={isHoverPreview}
        role="region"
        aria-label={group.title}
        onmouseenter={() => (hoveredGroupId = group.id)}
        onmouseleave={() => {
          if (hoveredGroupId === group.id) hoveredGroupId = null;
        }}
      >
        <button
          type="button"
          class="group-header"
          onclick={() => handleToggleGroup(group)}
          title={group.collapsed ? 'Click to expand (hover to preview)' : 'Click to collapse group'}
        >
          <span class="group-left">
            <span class="group-dot" style="background: {colorHex}"></span>
            <span class="group-title">{group.title}</span>
            <span class="group-count">{group.tabs.length}</span>
          </span>
          <span class="chevron" class:open={!group.collapsed} aria-hidden="true">▸</span>
        </button>

        {#if isExpanded}
          <ul class="vertical-tabs">
            {#each group.tabs as tab (tab.id)}
              {@const showFullUrl = hoveredTabId === tab.id}
              <li
                class="tab-item"
                class:active={tab.active}
                onmouseenter={() => (hoveredTabId = tab.id)}
                onmouseleave={() => {
                  if (hoveredTabId === tab.id) hoveredTabId = null;
                }}
              >
                <button
                  type="button"
                  class="tab-btn"
                  title={tab.url}
                  onclick={() => handleFocusTab(tab.id)}
                >
                  {#if tab.favIconUrl}
                    <img class="favicon" src={tab.favIconUrl} alt="" />
                  {:else}
                    <span class="favicon-fallback" style="background: {colorHex}"></span>
                  {/if}

                  <span class="tab-text">
                    <span class="tab-title">{tab.title}</span>
                    <span class="tab-url" class:full={showFullUrl}>
                      {showFullUrl ? tab.url : tab.displayUrl}
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  class="close-tab"
                  aria-label="Close {tab.title}"
                  title="Close tab"
                  onclick={(e) => handleCloseTab(e, tab.id)}
                >
                  ×
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    {/each}

    {#if ungroupedTabs.length > 0}
      <div class="group-card ungrouped">
        <button
          type="button"
          class="group-header"
          onclick={() => (ungroupedCollapsed = !ungroupedCollapsed)}
        >
          <span class="group-left">
            <span class="group-dot" style="background: #64748b"></span>
            <span class="group-title">Single tabs</span>
            <span class="group-count">{ungroupedTabs.length}</span>
          </span>
          <span class="chevron" class:open={!ungroupedCollapsed} aria-hidden="true">▸</span>
        </button>

        {#if !ungroupedCollapsed}
          <ul class="vertical-tabs">
            {#each ungroupedTabs as tab (tab.id)}
              {@const showFullUrl = hoveredTabId === tab.id}
              <li
                class="tab-item"
                class:active={tab.active}
                onmouseenter={() => (hoveredTabId = tab.id)}
                onmouseleave={() => {
                  if (hoveredTabId === tab.id) hoveredTabId = null;
                }}
              >
                <button
                  type="button"
                  class="tab-btn"
                  title={tab.url}
                  onclick={() => handleFocusTab(tab.id)}
                >
                  {#if tab.favIconUrl}
                    <img class="favicon" src={tab.favIconUrl} alt="" />
                  {:else}
                    <span class="favicon-fallback"></span>
                  {/if}

                  <span class="tab-text">
                    <span class="tab-title">{tab.title}</span>
                    <span class="tab-url" class:full={showFullUrl}>
                      {showFullUrl ? tab.url : tab.displayUrl}
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  class="close-tab"
                  aria-label="Close {tab.title}"
                  title="Close tab"
                  onclick={(e) => handleCloseTab(e, tab.id)}
                >
                  ×
                </button>
              </li>
            {/each}
          </ul>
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
    gap: 9px;
  }

  .logo {
    width: 28px;
    height: 28px;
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
    height: 3px;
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

  .header-actions {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .icon-btn {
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

  .icon-btn:hover {
    background: var(--surface-hover);
    border-color: var(--accent);
  }

  .toggles {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
    flex-shrink: 0;
  }

  .toggle-chip {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 9px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--muted);
    font: inherit;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.14s ease;
  }

  .toggle-chip:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .toggle-chip.on {
    color: var(--text);
    border-color: rgba(52, 211, 153, 0.38);
    background: rgba(52, 211, 153, 0.08);
  }

  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #475569;
    flex-shrink: 0;
  }

  .toggle-chip.on .dot {
    background: var(--success);
  }

  .chip-count {
    margin-left: auto;
    font-size: 10.5px;
    padding: 0 5px;
    border-radius: 999px;
    background: rgba(52, 211, 153, 0.16);
    color: var(--success);
  }

  .toolbar {
    display: flex;
    gap: 6px;
    flex-shrink: 0;
  }

  .tool-btn {
    flex: 1;
    padding: 7px 9px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.14s ease, border-color 0.14s ease;
  }

  .tool-btn:hover:not(:disabled) {
    background: var(--surface-hover);
    border-color: #3a4a66;
  }

  .tool-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .tool-btn.primary {
    background: var(--accent-bg);
    border-color: #226085;
  }

  .tool-btn.primary:hover:not(:disabled) {
    background: #173f5a;
    border-color: var(--accent);
  }

  .tool-btn.warn {
    border-color: rgba(245, 158, 11, 0.45);
    color: #fbbf24;
    background: rgba(245, 158, 11, 0.1);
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

  .tab-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-right: 2px;
  }

  .tab-list::-webkit-scrollbar {
    width: 5px;
  }

  .tab-list::-webkit-scrollbar-thumb {
    background: #2c384f;
    border-radius: 99px;
  }

  .empty {
    margin: 12px 0;
    text-align: center;
    color: var(--muted);
    font-size: 12px;
  }

  .group-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 9px;
    overflow: hidden;
    flex-shrink: 0;
    transition: border-color 0.14s ease;
  }

  .group-card.hover-preview {
    border-color: rgba(56, 189, 248, 0.45);
  }

  .group-header {
    width: 100%;
    padding: 8px 10px;
    background: transparent;
    border: none;
    color: var(--text);
    font: inherit;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    cursor: pointer;
    text-align: left;
  }

  .group-header:hover {
    background: var(--surface-hover);
  }

  .group-left {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }

  .group-dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .group-title {
    font-size: 12.5px;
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
  }

  .chevron {
    color: var(--muted);
    font-size: 12px;
    transition: transform 0.14s ease;
    flex-shrink: 0;
  }

  .chevron.open {
    transform: rotate(90deg);
  }

  .vertical-tabs {
    list-style: none;
    margin: 0;
    padding: 4px;
    border-top: 1px solid rgba(39, 50, 71, 0.8);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .tab-item {
    display: flex;
    align-items: flex-start;
    gap: 4px;
    border-radius: 6px;
    transition: background 0.12s ease;
  }

  .tab-item:hover {
    background: var(--surface-hover);
  }

  .tab-item.active {
    background: var(--surface-active);
    box-shadow: inset 2px 0 0 var(--accent);
  }

  .tab-btn {
    flex: 1;
    min-width: 0;
    padding: 6px 7px;
    background: transparent;
    border: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    cursor: pointer;
  }

  .favicon {
    width: 14px;
    height: 14px;
    border-radius: 3px;
    margin-top: 2px;
    flex-shrink: 0;
    object-fit: contain;
  }

  .favicon-fallback {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #64748b;
    margin: 5px 3px 0;
    flex-shrink: 0;
  }

  .tab-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
    gap: 1px;
  }

  .tab-title {
    font-size: 12px;
    font-weight: 500;
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tab-url {
    font-size: 10.5px;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tab-url.full {
    white-space: normal;
    word-break: break-all;
    color: var(--accent);
  }

  .close-tab {
    opacity: 0;
    width: 22px;
    height: 22px;
    margin: 4px 4px 0 0;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: var(--muted);
    font-size: 15px;
    line-height: 1;
    cursor: pointer;
    flex-shrink: 0;
    transition: opacity 0.12s ease, background 0.12s ease, color 0.12s ease;
  }

  .tab-item:hover .close-tab,
  .close-tab:focus-visible {
    opacity: 1;
  }

  .close-tab:hover {
    background: rgba(248, 113, 113, 0.18);
    color: var(--error);
  }
</style>
