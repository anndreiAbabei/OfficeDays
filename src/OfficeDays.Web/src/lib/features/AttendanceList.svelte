<script lang="ts">
  import ItemList from '$lib/components/ItemList.svelte';
  import { untrack } from 'svelte';
  import { onMount } from 'svelte';
  import { errorMessage } from '$lib/api';
  import { onPageRefresh } from '$lib/pageRefresh';
  import { useDataSource } from './dataSource';
  import { displayDate, isoDate, localDate, periodQuery } from '$lib/dates';
  import type { Attendance, Period } from '$lib/types';
  import Feedback from '$lib/components/Feedback.svelte';
  const { request, mutate } = useDataSource();
  
  let { period, timeZone, onchange }: { period: Period; timeZone: string; onchange: () => void } = $props();
  const today = untrack(() => localDate(timeZone));
  const maxDate = isoDate(today.year, today.month, today.day);
  let date = $state(untrack(() => period.year === today.year && period.month === today.month ? maxDate : isoDate(period.year, period.month)));
  let items = $state<Attendance[]>([]); let loading = $state(true); let busy = $state(false); let error = $state(''); let message = $state('');
  let generation = 0;
  
  async function load(): Promise<void> {
    const current = ++generation;
    loading = true; 
    error = '';
    
    try { 
      const result = await request<Attendance[]>(`/api/attendance?${periodQuery(period)}`);
      if (current === generation) items = result;
    }
    catch (failure) { 
      if (current === generation) error = errorMessage(failure);
    }
    finally { 
      if (current === generation) loading = false;
    }
  }
  
  onMount((): (() => void) => {
    void load();
    return (): void => { generation++; };
  });
  onPageRefresh(load);
  
  async function change(method: string, value: string) : Promise<void> {
    busy = true; 
    error = '';
    message = '';
    
    try {
      await mutate(`/api/attendance/${value}`, method);
      message = method === 'PUT' ? 'Office day recorded.' : 'Office day removed.';
      onchange(); 
      await load();
    } catch (failure) { 
      error = errorMessage(failure); 
    }
    finally { 
      busy = false; 
    }
  }
</script>

<section class="card" aria-labelledby="attendance-heading">
  <div class="section-heading">
    <div>
      <h2 id="attendance-heading">Office days</h2>
      <p class="muted">Add a missed day or remove a mistake.</p>
    </div>
  </div>
  
  <form class="inline-form" onsubmit={event => { event.preventDefault(); void change('PUT', date); }}>
    <input type="date" required max={maxDate} bind:value={date} aria-label="Office attendance date" />
    <button disabled={busy} type="submit">Add day</button>
  </form>
  
  <Feedback {error} {message} />
  
  {#if error}
    <button class="secondary small" onclick={load} disabled={loading}>Retry office days</button>
  {/if}
  <ItemList {loading} scrollable>
    {#if loading && !items.length}
      <li class="empty">Loading office days…</li>
    {:else}
      {#each items as item (item.date)}
        <li>
          <div class="item-main">
            <strong title={item.isManual ? 'Manually added' : 'Automatically added'}>
              <span class:manual={item.isManual} class:automatic={!item.isManual} class="attendance-check" aria-hidden="true">✓ </span>
              {displayDate(item.date)}
              <span class="sr-only"> · {item.isManual ? 'Manually added' : 'Automatically added'}</span>
            </strong>
          </div>
          <button class="danger small" disabled={busy} aria-label={`Remove office day ${displayDate(item.date)}`} onclick={() => change('DELETE', item.date)}>
            Remove
          </button>
        </li>
      {:else}
        <li class="empty">No office days recorded for this month.</li>
      {/each}
    {/if}
  </ItemList>
</section>

<style>
  .attendance-check.automatic { 
    color: var(--green-dark); 
  }
  .attendance-check.manual {
    color: var(--calendar-planned-text);
  }
  .item-main strong .attendance-check { 
    display: inline; 
  }
  .item-main .sr-only { 
    position: absolute; 
  }
  .sr-only { 
    position: absolute; 
    width: 1px; 
    height: 1px; 
    padding: 0; 
    margin: -1px; 
    overflow: hidden; 
    clip-path: inset(50%); 
    white-space: nowrap; 
  }
</style>
