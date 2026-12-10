import { createRawSnippet } from 'svelte';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import PullToRefresh from './PullToRefresh.svelte';

const children = createRawSnippet((): { render: () => string } => ({
  render: (): string => '<div><h1>Page content</h1><input aria-label="Draft" /><div role="region" aria-label="Scrollable list" style="overflow-y: auto">List</div></div>'
}));

function mode(standalone = true, ios = false): { change: (matches: boolean) => void; remove: ReturnType<typeof vi.fn> } {
  let changed: (() => void) | undefined;
  const remove = vi.fn();
  const media = {
    matches: standalone,
    addEventListener: vi.fn((_event: string, callback: () => void): void => { changed = callback; }),
    removeEventListener: remove
  };
  vi.stubGlobal('matchMedia', (query: string): object => query.includes('standalone')
    ? media : { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal('navigator', { standalone: ios });
  vi.stubGlobal('scrollY', 0);
  return { change: (matches: boolean): void => { media.matches = matches; changed?.(); }, remove };
}

function touch(x: number, y: number, identifier = 1): { clientX: number; clientY: number; identifier: number } {
  return { clientX: x, clientY: y, identifier };
}

async function pull(target: HTMLElement, x = 25, y = 110): Promise<void> {
  await fireEvent.touchStart(target, { touches: [touch(25, 20)] });
  await fireEvent.touchMove(target, { touches: [touch(x, y)] });
}

describe('installed mode', (): void => {
  it.each([[true, false], [false, true]])('Should_ShowRefreshControls_WhenInstalledModeIsDetected (%s, %s)', async (standalone, ios): Promise<void> => {
    // Arrange
    mode(standalone, ios);

    // Act
    render(PullToRefresh, { children, onrefresh: vi.fn() });

    // Assert
    expect(await screen.findByRole('button', { name: 'Refresh data' })).toBeEnabled();
    expect(document.documentElement).toHaveClass('pull-to-refresh-enabled');
  });

  it('Should_PreserveBrowserScrolling_WhenOpenedInABrowserTab', async (): Promise<void> => {
    // Arrange
    mode(false);
    const refresh = vi.fn();
    render(PullToRefresh, { children, onrefresh: refresh });

    // Act
    await pull(screen.getByRole('heading'));
    await fireEvent.touchEnd(screen.getByRole('heading'), { touches: [] });

    // Assert
    expect(screen.queryByRole('button', { name: 'Refresh data' })).not.toBeInTheDocument();
    expect(document.documentElement).not.toHaveClass('pull-to-refresh-enabled');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('Should_UpdateDetectionAndCleanUp_WhenModeChangesOrComponentUnmounts', async (): Promise<void> => {
    // Arrange
    const { change, remove } = mode(false);
    const view = render(PullToRefresh, { children, onrefresh: vi.fn() });

    // Act
    change(true);
    await screen.findByRole('button', { name: 'Refresh data' });
    change(false);
    await waitFor((): void => { expect(screen.queryByRole('button', { name: 'Refresh data' })).not.toBeInTheDocument(); });
    view.unmount();

    // Assert
    expect(remove).toHaveBeenCalledWith('change', expect.any(Function));
    expect(document.documentElement).not.toHaveClass('pull-to-refresh-enabled');
  });
});

describe('pull gesture', (): void => {
  it('Should_ReserveTheDownwardGesture_WhenTheFirstMovementIsSmall', async (): Promise<void> => {
    // Arrange
    mode();
    const refresh = vi.fn();
    render(PullToRefresh, { children, onrefresh: refresh });
    const target = screen.getByRole('heading');
    const movement = new Event('touchmove', { bubbles: true, cancelable: true });
    Object.defineProperty(movement, 'touches', { value: [touch(25, 22)] });

    // Act
    await fireEvent.touchStart(target, { touches: [touch(25, 20)] });
    await fireEvent(target, movement);
    await fireEvent.touchEnd(target, { touches: [] });

    // Assert
    expect(movement.defaultPrevented).toBe(true);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('Should_RefreshOnceAndWaitForCompletion_WhenReleasedPastTheThreshold', async (): Promise<void> => {
    // Arrange
    mode();
    let finish: (() => void) | undefined;
    const refresh = vi.fn((): Promise<void> => new Promise((resolve): void => { finish = resolve; }));
    render(PullToRefresh, { children, onrefresh: refresh });
    const target = screen.getByRole('heading');
    const expectedCalls = 1;

    // Act
    await pull(target, 25, 60);
    expect(screen.getByRole('status')).toHaveTextContent('Pull down to refresh');
    await fireEvent.touchMove(target, { touches: [touch(25, 110)] });
    expect(screen.getByRole('status')).toHaveTextContent('Release to refresh');
    expect(refresh).not.toHaveBeenCalled();
    await fireEvent.touchEnd(target, { touches: [] });
    await pull(target);
    await fireEvent.touchEnd(target, { touches: [] });

    // Assert
    expect(refresh).toHaveBeenCalledTimes(expectedCalls);
    expect(screen.getByRole('button', { name: 'Refreshing…' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Refreshing data…');
    finish?.();
    await waitFor((): void => { expect(screen.getByRole('button', { name: 'Refresh data' })).toBeEnabled(); });
  });

  it.each([
    { name: 'short', x: 25, y: 60, scrollY: 0 },
    { name: 'horizontal', x: 200, y: 110, scrollY: 0 },
    { name: 'upward', x: 25, y: 0, scrollY: 0 },
    { name: 'mid-page', x: 25, y: 110, scrollY: 100 }
  ])('Should_IgnoreGesture_WhenItIs$name', async ({ x, y, scrollY }): Promise<void> => {
    // Arrange
    mode();
    vi.stubGlobal('scrollY', scrollY);
    const refresh = vi.fn();
    render(PullToRefresh, { children, onrefresh: refresh });
    const target = screen.getByRole('heading');

    // Act
    await pull(target, x, y);
    await fireEvent.touchEnd(target, { touches: [] });

    // Assert
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each(['cancel', 'multi-touch', 'scroll', 'non-cancelable'])('Should_ResetGesture_WhenInterruptedBy%s', async (interruption): Promise<void> => {
    // Arrange
    mode();
    const refresh = vi.fn();
    render(PullToRefresh, { children, onrefresh: refresh });
    const target = screen.getByRole('heading');
    await pull(target);

    // Act
    if (interruption === 'cancel') await fireEvent.touchCancel(target);
    else {
      if (interruption === 'scroll') vi.stubGlobal('scrollY', 20);
      await fireEvent.touchMove(target, {
        touches: interruption === 'multi-touch' ? [touch(25, 110), touch(50, 110, 2)] : [touch(25, 120)],
        cancelable: interruption !== 'non-cancelable'
      });
    }
    await fireEvent.touchEnd(target, { touches: [] });

    // Assert
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(/^$/);
  });

  it('Should_LeaveNativeInteractionsAlone_WhenStartingOnInputsOrScrollableLists', async (): Promise<void> => {
    // Arrange
    mode();
    const refresh = vi.fn();
    render(PullToRefresh, { children, onrefresh: refresh });
    const list = screen.getByRole('region', { name: 'Scrollable list' });
    Object.defineProperties(list, { scrollHeight: { value: 500 }, clientHeight: { value: 100 } });

    // Act
    for (const target of [screen.getByRole('textbox'), list]) {
      await pull(target);
      await fireEvent.touchEnd(target, { touches: [] });
    }

    // Assert
    expect(refresh).not.toHaveBeenCalled();
  });

  it('Should_AllowRetry_WhenRefreshingFails', async (): Promise<void> => {
    // Arrange
    mode();
    const refresh = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(undefined);
    render(PullToRefresh, { children, onrefresh: refresh });
    const expectedCalls = 2;

    // Act
    await fireEvent.click(screen.getByRole('button', { name: 'Refresh data' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not refresh data. Offline Try again.');
    await fireEvent.click(screen.getByRole('button', { name: 'Refresh data' }));

    // Assert
    await waitFor((): void => { expect(screen.queryByRole('alert')).not.toBeInTheDocument(); });
    expect(refresh).toHaveBeenCalledTimes(expectedCalls);
    expect(screen.getByRole('button', { name: 'Refresh data' })).toBeEnabled();
  });
});
