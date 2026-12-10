<script lang="ts">
  import { afterNavigate, goto } from '$app/navigation';
  import { page } from '$app/state';
  import { createSessionUpdater, user, sessionReady, signedOut } from '$lib/session';
  import { mutate, request, errorMessage } from '$lib/api';
  import { providePageRefresh } from '$lib/pageRefresh';
  import PullToRefresh from '$lib/components/PullToRefresh.svelte';
  import { readGuestData } from '$lib/features/guest/storage';
  import Feedback from '$lib/components/Feedback.svelte';
  import type { Snippet } from 'svelte';
  import type { User } from '$lib/types';
  
  let { children }: { children: Snippet } = $props();
  let wasSignedIn = false;
  let busy = $state(false);
  let error = $state('');
  const refreshData = providePageRefresh(async (): Promise<void> => { window.location.reload(); });

  async function refreshPage(): Promise<void> {
    const updateSession = createSessionUpdater();
    updateSession(await request<User>('/api/auth/me'));
    await refreshData();
  }
  
  const automationCurrent = $derived(page.url.pathname === '/automation' ? 'page'
    : page.url.pathname.startsWith('/automation/') ? 'location' : undefined);

  const primaryPages = [
    { href: '/', label: 'Dashboard' },
    { href: '/profile', label: 'Profile' },
    { href: '/reports', label: 'Reports' }
  ];
  let moreButton = $state<HTMLButtonElement>();
  let accountLinks = $state<HTMLDivElement>();
  let moreOpen = $state(false);
  
  afterNavigate((): void => { moreOpen = false; });

  $effect(() => {
    if ($user) { wasSignedIn = true; return; }
    if (!$sessionReady) return;
    // Expired account sessions must not silently become guest sessions.
    if (wasSignedIn) { void goto('/login', { replaceState: true }); return; }
    if (page.url.pathname !== '/') { void goto('/login', { replaceState: true }); return; }
    try {
      if (readGuestData()) 
        void goto('/guest', { replaceState: true });
    } catch (failure) { 
      error = errorMessage(failure); 
    }
  });
  
  async function logout(): Promise<void> {
    busy = true; 
    error = '';
    
    try { 
      await mutate('/api/auth/logout', 'POST'); 
      
      signedOut(); 
      
      await goto('/login'); 
    } catch (failure) {
      error = errorMessage(failure); 
    }
    finally { 
      busy = false; 
    }
  }
  function dismissMore(event: PointerEvent): void {
    if (moreOpen && event.target instanceof Node && !accountLinks?.contains(event.target) && !moreButton?.contains(event.target))
      moreOpen = false;
  }

  function escapeMore(event: KeyboardEvent): void {
    if (moreOpen && event.key === 'Escape') {
      moreOpen = false;
      moreButton?.focus();
    }
  }
</script>

<svelte:window onpointerdown={dismissMore} onkeydown={escapeMore} />
{#if $user}
  <PullToRefresh onrefresh={refreshPage}>
  <header class="topbar">
    <div>
      <a href="/" class="eyebrow">Office Days Tracker</a>
      <p class="account-detail">
        {$user.username} · {$user.countryName} ({$user.countryCode}) · {$user.timeZoneId}
      </p>
    </div>
    <button class="secondary small" disabled={busy} onclick={logout} id="log-out-btn">
      Sign out
    </button>
  </header>
  
  <div class="app-layout">
    <nav class="app-nav" aria-label="Main navigation">
      {#each primaryPages as link}
        <a href={link.href} aria-current={page.url.pathname === link.href ? 'page' : undefined}>{link.label}</a>
      {/each}
      <button bind:this={moreButton} class="more" class:active={page.url.pathname === '/admin' || !!automationCurrent}
        aria-expanded={moreOpen} aria-controls="account-links" onclick={(): void => { moreOpen = !moreOpen; }}>More</button>
      <div bind:this={accountLinks} id="account-links" class:expanded={moreOpen}>
        <a href="/automation" aria-current={automationCurrent}>Automation</a>
        {#if $user.isAdmin}
          <a href="/admin" aria-current={page.url.pathname === '/admin' ? 'page' : undefined}>Administration</a>
        {/if}
      </div>
    </nav>
    <div class="page-content">
      <Feedback {error} />{@render children()}
    </div>
  </div>
  </PullToRefresh>
{:else if $sessionReady && page.url.pathname === '/'}
  <section class="card">
    <h1>Office Days</h1>
    <p>Track your office attendance, plan your days, and see your monthly progress.</p>
    <Feedback {error} />
    <div class="app-nav">
      <a href="/login">Login</a>
      <a href="/guest" data-sveltekit-preload-code="off" data-sveltekit-preload-data="off">Continue as guest</a>
    </div>
  </section>
{/if}

<style>
  .topbar { 
    display: flex; 
    align-items: center; 
    gap: .7rem; 
  }
  
  .topbar { 
    justify-content: space-between; 
  }
  
  .topbar { 
    margin-bottom: 1.25rem; 
  }
  
  .eyebrow {
    margin-bottom: .1rem; 
    color: var(--green); 
    font-size: .72rem; 
    font-weight: 800; 
    letter-spacing: .11em; 
    text-transform: uppercase; 
    text-decoration: none;
  }

  .eyebrow:hover {
    color: var(--green-dark);
  }

  @media (max-width: 650px) {
    .topbar { align-items: start; }
  }
  
  .page-content { 
    min-width: 0; 
  }
  
  .page-content > :global(h1) { 
    margin-bottom: 1rem; 
  }
  
  .account-detail { 
    margin: .25rem 0 0; 
    font-size: .85rem; 
    color: var(--muted); 
    overflow-wrap: anywhere; 
  }
  
  .topbar > div { 
    min-width: 0; 
  }
  .topbar > button { 
    flex-shrink: 0; 
  }
  
  .app-layout { 
    display: grid; 
    gap: 1rem; 
  }
  
  .app-nav { 
    display: flex; 
    flex-wrap: wrap; 
    gap: .4rem; 
    align-content: start;
  }
  
  .app-nav a { 
    display: flex; 
    align-items: center; 
    min-height: 44px; 
    padding: .6rem .8rem; 
    border-radius: .55rem; 
    text-decoration: none; 
    color: var(--muted); 
    font-weight: 650; 
  }
  
  .more { display: none; }
  #account-links { display: contents; }
  .app-nav a:hover { 
    background: var(--secondary); 
  }
  
  .more.active, .app-nav a[aria-current] {
    color: var(--green-dark); 
    background: var(--green-soft); 
  }
  
  @media (min-width: 1050px) {
    .app-layout { grid-template-columns: 180px minmax(0, 1fr); gap: 1.75rem; }
    .app-nav { flex-direction: column; position: sticky; top: 1rem; align-self: start; }
  }
  @media (max-width: 650px) {
    nav.app-nav { display: grid; grid-template-columns: auto auto auto auto; justify-content: start; gap: .15rem; }
    nav.app-nav > a, .more { padding-inline: clamp(.25rem, 1.4vw, .65rem); }
    .more { display: block; background: var(--secondary); color: var(--ink); font-size: .9rem; }
    #account-links { display: none; }
    #account-links.expanded { display: flex; grid-column: 1 / -1; gap: .4rem; }
    .app-nav a { padding: .5rem .65rem; font-size: .9rem; }
  }
</style>
