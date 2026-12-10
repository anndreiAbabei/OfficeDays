<script lang="ts">
  import { onMount } from 'svelte';
  import type { Snippet } from 'svelte';
  import { errorMessage } from '$lib/api';

  let { children, onrefresh }: { children: Snippet; onrefresh: () => Promise<void> } = $props();
  const threshold = 80;
  let container: HTMLDivElement;
  let installed = $state(false);
  let distance = $state(0);
  let refreshing = $state(false);
  let error = $state('');
  let start: { x: number; y: number; identifier: number } | null = null;

  function cancel(): void {
    start = null;
    distance = 0;
  }

  async function refresh(): Promise<void> {
    if (refreshing) return;
    cancel();
    refreshing = true;
    error = '';
    try {
      await onrefresh();
    } catch (failure) {
      error = errorMessage(failure);
    } finally {
      refreshing = false;
    }
  }

  function touchStart(event: TouchEvent): void {
    cancel();
    if (!installed || refreshing || event.touches.length !== 1 || window.scrollY > 0) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    // Leave form controls and nested scroll areas to their native interactions.
    if (target.closest('input, select, textarea, button, a, [contenteditable="true"], [role="slider"], [role="dialog"]')) return;
    for (let element: Element | null = target; element && element !== container; element = element.parentElement) {
      const style = getComputedStyle(element);
      if (/(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight) return;
    }
    const touch = event.touches[0];
    start = { x: touch.clientX, y: touch.clientY, identifier: touch.identifier };
  }

  function touchMove(event: TouchEvent): void {
    if (!start) return;
    const touch = event.touches[0];
    if (event.touches.length !== 1 || touch.identifier !== start.identifier || window.scrollY > 0) {
      cancel();
      return;
    }
    const deltaY = touch.clientY - start.y;
    const deltaX = Math.abs(touch.clientX - start.x);
    if (deltaY < 0 || deltaX > Math.max(10, deltaY)) {
      cancel();
      return;
    }
    if (deltaY === 0 || deltaX > deltaY) return;
    if (!event.cancelable) {
      cancel();
      return;
    }
    event.preventDefault();
    distance = Math.min(deltaY, threshold * 1.5);
  }

  function touchEnd(event: TouchEvent): void {
    const shouldRefresh = start !== null && event.touches.length === 0 && distance >= threshold;
    cancel();
    if (shouldRefresh) void refresh();
  }

  onMount((): (() => void) => {
    const standalone = window.matchMedia('(display-mode: standalone)');
    const fullscreen = window.matchMedia('(display-mode: fullscreen)');
    const updateInstalled = (): void => {
      installed = standalone.matches || fullscreen.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
      document.documentElement.classList.toggle('pull-to-refresh-enabled', installed);
      cancel();
    };
    updateInstalled();
    standalone.addEventListener('change', updateInstalled);
    fullscreen.addEventListener('change', updateInstalled);
    container.addEventListener('touchstart', touchStart, { passive: true });
    container.addEventListener('touchmove', touchMove, { passive: false });
    container.addEventListener('touchend', touchEnd);
    container.addEventListener('touchcancel', cancel);
    return (): void => {
      standalone.removeEventListener('change', updateInstalled);
      fullscreen.removeEventListener('change', updateInstalled);
      container.removeEventListener('touchstart', touchStart);
      container.removeEventListener('touchmove', touchMove);
      container.removeEventListener('touchend', touchEnd);
      container.removeEventListener('touchcancel', cancel);
      document.documentElement.classList.remove('pull-to-refresh-enabled');
    };
  });
</script>

<div bind:this={container}>
  {#if installed}
    <div class="refresh-controls">
      <p class="muted">Pull down from the top to refresh.</p>
      <button class="secondary small" disabled={refreshing} onclick={refresh}>
        {refreshing ? 'Refreshing…' : 'Refresh data'}
      </button>
    </div>
    <div class="pull-indicator" style:height={`${refreshing ? 48 : distance / 2}px`}>
      <span role="status">{refreshing ? 'Refreshing data…' : distance >= threshold ? 'Release to refresh' : distance > 0 ? 'Pull down to refresh' : ''}</span>
    </div>
    {#if error}
      <p class="error" role="alert">Could not refresh data. {error} Try again.</p>
    {/if}
  {/if}
  {@render children()}
</div>

<style>
  :global(html.pull-to-refresh-enabled), :global(html.pull-to-refresh-enabled body) {
    overscroll-behavior-y: none;
  }
  .refresh-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: .5rem;
    margin-bottom: .75rem;
  }
  .pull-indicator {
    display: grid;
    place-items: center;
    overflow: hidden;
    color: var(--muted);
    font-size: .9rem;
  }
</style>
