<script>
  import { onMount } from 'svelte';
  import {
    getWindowSummary,
    tidyAndGroupTabs,
    closeDuplicateTabs
  } from './lib/tabs.js';
  import {
    AUTO_DEDUP_STORAGE_KEY,
    AUTO_CLOSED_COUNT_KEY,
    getAutoDedupSettings,
    setAutoCloseEnabled,
    deduplicateAllWindows
  } from './lib/autoDedup.js';

  let totalTabs = $state(0);
  let groupCount = $state(0);
  let duplicateCount = $state(0);
  let isExtension = $state(true);
  let autoCloseDuplicates = $state(true);
  let autoClosedCount = $state(0);
  let busy = $state(false);
  let activeAction = $state('');
  let status = $state({ text: '', tone: 'idle' });

  let hasDuplicates = $derived(duplicateCount > 0);

  async function refreshSummary() {
    try {
      const [summary, settings] = await Promise.all([
        getWindowSummary(),
        getAutoDedupSettings()
      ]);
      isExtension = summary.isExtension;
      totalTabs = summary.totalTabs;
      groupCount = summary.groupCount;
      duplicateCount = summary.duplicateCount;
      autoCloseDuplicates = settings.autoCloseDuplicates;
      autoClosedCount = settings.autoClosedCount;
    } catch (err) {
      status = {
        text: err?.message || 'Could not inspect current window tabs.',
        tone: 'error'
      };
    }
  }

  onMount(() => {
    refreshSummary();

    const storageEvents = globalThis.chrome?.storage?.onChanged;
    if (!storageEvents?.addListener) return;

    const handleStorageChange = (changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes[AUTO_DEDUP_STORAGE_KEY]) {
        autoCloseDuplicates = Boolean(changes[AUTO_DEDUP_STORAGE_KEY].newValue);
      }
      if (changes[AUTO_CLOSED_COUNT_KEY]) {
        autoClosedCount = Number(changes[AUTO_CLOSED_COUNT_KEY].newValue) || 0;
      }
    };

    storageEvents.addListener(handleStorageChange);
    return () => storageEvents.removeListener(handleStorageChange);
  });

  async function handleToggleAutoClose() {
    if (busy || !isExtension) return;
    const nextValue = !autoCloseDuplicates;
    busy = true;
    activeAction = 'toggle-auto';

    try {
      await setAutoCloseEnabled(nextValue);
      autoCloseDuplicates = nextValue;

      if (nextValue) {
        const result = await deduplicateAllWindows();
        await refreshSummary();
        if (result.closedCount > 0) {
          status = {
            text: `Auto-close ON — removed ${result.closedCount} existing duplicate ${result.closedCount === 1 ? 'tab' : 'tabs'}.`,
            tone: 'success'
          };
        } else {
          status = {
            text: 'Auto-close duplicates is ON. New duplicates will close automatically.',
            tone: 'success'
          };
        }
      } else {
        await refreshSummary();
        status = {
          text: 'Auto-close duplicates paused.',
          tone: 'info'
        };
      }
    } catch (err) {
      status = {
        text: err?.message || 'Could not update auto-close setting.',
        tone: 'error'
      };
    } finally {
      busy = false;
      activeAction = '';
    }
  }

  async function handleTidy() {
    if (busy) return;
    busy = true;
    activeAction = 'tidy';
    status = { text: 'Grouping tabs…', tone: 'info' };

    try {
      const result = await tidyAndGroupTabs();
      await refreshSummary();

      if (result.groupedTabCount === 0) {
        status = {
          text:
            result.singletonCount > 0
              ? 'No sites have 2+ open tabs to group.'
              : 'No groupable tabs found (pinned and browser pages are skipped).',
          tone: 'info'
        };
      } else if (result.movedTabCount === 0) {
        status = {
          text: 'All matching site tabs are already organized into groups.',
          tone: 'info'
        };
      } else {
        const reusedNote =
          result.reusedGroupCount > 0
            ? ` (${result.reusedGroupCount} reused)`
            : '';
        status = {
          text: `Grouped ${result.movedTabCount} ${result.movedTabCount === 1 ? 'tab' : 'tabs'} across ${result.groupCount} ${result.groupCount === 1 ? 'site' : 'sites'}${reusedNote}.`,
          tone: 'success'
        };
      }
    } catch (err) {
      status = {
        text: err?.message || 'Failed to group tabs.',
        tone: 'error'
      };
    } finally {
      busy = false;
      activeAction = '';
    }
  }

  async function handleCloseDuplicates() {
    if (busy) return;
    busy = true;
    activeAction = 'dedup';
    status = { text: 'Scanning for duplicate tabs…', tone: 'info' };

    try {
      const result = await closeDuplicateTabs();
      await refreshSummary();

      if (result.closedCount === 0) {
        status = {
          text: 'No duplicate tabs found in this window.',
          tone: 'info'
        };
      } else {
        status = {
          text: `Closed ${result.closedCount} duplicate ${result.closedCount === 1 ? 'tab' : 'tabs'} to free RAM.`,
          tone: 'success'
        };
      }
    } catch (err) {
      status = {
        text: err?.message || 'Failed to close duplicate tabs.',
        tone: 'error'
      };
    } finally {
      busy = false;
      activeAction = '';
    }
  }
</script>

<main class="popup">
  <header class="header">
    <div class="brand">
      <div class="logo" aria-hidden="true">
        <span class="bar bar-1"></span>
        <span class="bar bar-2"></span>
        <span class="bar bar-3"></span>
      </div>
      <div>
        <h1>TabCull</h1>
        <p class="subtitle">Current window</p>
      </div>
    </div>

    <div class="pill" title="Open tabs in this window">
      <strong>{totalTabs}</strong>
      <span>{totalTabs === 1 ? 'tab' : 'tabs'}</span>
    </div>
  </header>

  <section class="stats" aria-label="Window tab summary">
    <div class="stat">
      <span class="stat-label">Groups</span>
      <span class="stat-value">{groupCount}</span>
    </div>
    <div class="stat">
      <span class="stat-label">Duplicates</span>
      <span class="stat-value" class:warn={hasDuplicates}>{duplicateCount}</span>
    </div>
  </section>

  <section class="auto-card" class:active={autoCloseDuplicates}>
    <div class="auto-info">
      <div class="auto-title-row">
        <span class="auto-title">Auto-close duplicates</span>
        {#if autoClosedCount > 0}
          <span class="auto-count" title="Duplicate tabs automatically closed">
            {autoClosedCount} auto-closed
          </span>
        {/if}
      </div>
      <span class="auto-desc">
        {#if autoCloseDuplicates}
          Active — closes duplicates and focuses existing tab
        {:else}
          Paused — duplicates stay open until closed manually
        {/if}
      </span>
    </div>

    <button
      type="button"
      role="switch"
      aria-checked={autoCloseDuplicates}
      aria-label="Toggle auto-close duplicate tabs"
      class="switch"
      class:on={autoCloseDuplicates}
      disabled={busy || !isExtension}
      onclick={handleToggleAutoClose}
    >
      <span class="switch-thumb"></span>
    </button>
  </section>

  <section class="actions">
    <button
      type="button"
      class="btn btn-primary"
      disabled={busy || !isExtension}
      onclick={handleTidy}
    >
      <span class="btn-title">
        {activeAction === 'tidy' ? 'Tidying tabs…' : 'Tidy & Group Tabs'}
      </span>
      <span class="btn-desc">Group sites with 2+ open tabs by domain</span>
    </button>

    <button
      type="button"
      class="btn btn-secondary"
      disabled={busy || !isExtension}
      onclick={handleCloseDuplicates}
    >
      <span class="btn-row">
        <span class="btn-title">
          {activeAction === 'dedup' ? 'Closing duplicates…' : 'Close Duplicates & Free RAM'}
        </span>
        {#if hasDuplicates}
          <span class="badge">{duplicateCount}</span>
        {/if}
      </span>
      <span class="btn-desc">Keep one copy per URL and close extras</span>
    </button>
  </section>

  {#if !isExtension}
    <p class="status info" role="status">
      Load the latest built <code>chrome-v*</code> folder in Chrome to run TabCull on live tabs.
    </p>
  {:else if status.text}
    <p class="status {status.tone}" role="status" aria-live="polite">
      {status.text}
    </p>
  {/if}
</main>

<style>
  .popup {
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .logo {
    width: 30px;
    height: 30px;
    border-radius: 8px;
    background: #1a2335;
    border: 1px solid var(--border);
    padding: 6px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 3px;
  }

  .bar {
    display: block;
    height: 3.5px;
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
    font-size: 15px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .subtitle {
    margin: 0;
    font-size: 11px;
    color: var(--muted);
  }

  .pill {
    display: inline-flex;
    align-items: baseline;
    gap: 4px;
    padding: 4px 9px;
    border-radius: 999px;
    background: var(--surface);
    border: 1px solid var(--border);
    font-size: 12px;
    color: var(--muted);
  }

  .pill strong {
    color: var(--text);
    font-weight: 700;
  }

  .stats {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .stat {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 9px;
    padding: 8px 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .stat-label {
    font-size: 12px;
    color: var(--muted);
  }

  .stat-value {
    font-size: 14px;
    font-weight: 700;
    color: var(--text);
  }

  .stat-value.warn {
    color: var(--danger-accent);
  }

  .auto-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 9px 11px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    transition: border-color 0.15s ease, background 0.15s ease;
  }

  .auto-card.active {
    border-color: rgba(52, 211, 153, 0.35);
    background: rgba(52, 211, 153, 0.06);
  }

  .auto-info {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .auto-title-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }

  .auto-title {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text);
  }

  .auto-count {
    font-size: 10.5px;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 999px;
    background: rgba(52, 211, 153, 0.14);
    color: var(--success);
    border: 1px solid rgba(52, 211, 153, 0.3);
  }

  .auto-desc {
    font-size: 11px;
    color: var(--muted);
  }

  .switch {
    position: relative;
    flex-shrink: 0;
    width: 38px;
    height: 22px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: #243044;
    padding: 0;
    cursor: pointer;
    transition: background 0.16s ease, border-color 0.16s ease;
  }

  .switch:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .switch.on {
    background: #10b981;
    border-color: #34d399;
  }

  .switch-thumb {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: #ffffff;
    transition: transform 0.16s ease;
  }

  .switch.on .switch-thumb {
    transform: translateX(16px);
  }

  .actions {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .btn {
    width: 100%;
    text-align: left;
    border-radius: 10px;
    padding: 10px 12px;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 2px;
    transition:
      background 0.14s ease,
      border-color 0.14s ease,
      transform 0.08s ease;
    font: inherit;
    color: var(--text);
  }

  .btn:active:not(:disabled) {
    transform: translateY(1px);
  }

  .btn:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .btn-primary {
    background: var(--accent-bg);
    border: 1px solid #226085;
  }

  .btn-primary:hover:not(:disabled) {
    background: #173f5a;
    border-color: var(--accent);
  }

  .btn-secondary {
    background: var(--surface);
    border: 1px solid var(--border);
  }

  .btn-secondary:hover:not(:disabled) {
    background: var(--surface-hover);
    border-color: #3a4a66;
  }

  .btn-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .btn-title {
    font-size: 13px;
    font-weight: 600;
  }

  .btn-desc {
    font-size: 11px;
    color: var(--muted);
  }

  .badge {
    font-size: 11px;
    font-weight: 700;
    padding: 1px 7px;
    border-radius: 999px;
    background: rgba(245, 158, 11, 0.18);
    color: #fbbf24;
    border: 1px solid rgba(245, 158, 11, 0.35);
  }

  .status {
    margin: 0;
    padding: 8px 10px;
    border-radius: 8px;
    font-size: 12px;
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--muted);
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
</style>
