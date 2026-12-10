<script lang="ts">
  import PullToRefresh from '$lib/components/PullToRefresh.svelte';
  import Dashboard from '$lib/features/Dashboard.svelte';
  import { providePageRefresh } from '$lib/pageRefresh';
  import type { Period } from '$lib/types';

  let { period, show = true, fallback }: { period: Period; show?: boolean; fallback: () => Promise<void> } = $props();
  const refresh = providePageRefresh(async (): Promise<void> => { await fallback(); });
</script>

<PullToRefresh onrefresh={refresh}>
  {#if show}
    {#key `${period.year}-${period.month}`}
      <Dashboard {period} timeZone="UTC" />
    {/key}
  {/if}
</PullToRefresh>
