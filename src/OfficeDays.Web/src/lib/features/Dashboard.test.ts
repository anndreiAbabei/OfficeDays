import { resetCsrf } from '$lib/api';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import { expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import Dashboard from './Dashboard.svelte';
import DashboardRefreshHost from '../../testing/DashboardRefreshHost.svelte';

it('renders summary while secondary requests remain pending; never requests tokens or admin data', async () => {
  const fetcher = vi.fn().mockImplementation((path: string) => path.startsWith('/api/status')
    ? Promise.resolve(new Response(JSON.stringify({ period: '2026-10', requiredOfficeDays: 12, officeDays: 5, remainingOfficeDays: 7, eligibleWorkingDays: 23, maximumWfhDays: 11, progressPercentage: 41.67 })))
    : new Promise(() => {}));
  vi.stubGlobal('fetch', fetcher);
  
  render(Dashboard, { period: { year: 2026, month: 10 }, timeZone: 'UTC' });
  
  await waitFor(() => expect(screen.getByText('12')).toBeInTheDocument());
  expect(screen.getByText('Loading office days…')).toBeInTheDocument();
  expect(screen.getByText('Loading vacations…')).toBeInTheDocument();
  expect(fetcher.mock.calls.map(([path]) => path).sort()).toEqual(['/api/attendance?year=2026&month=10', '/api/planning?year=2026&month=10', '/api/status?year=2026&month=10', '/api/vacations?year=2026&month=10']);
});
it('keeps attendance usable when the summary endpoint fails', async () => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (path: string) => path.startsWith('/api/status')
    ? new Response(JSON.stringify({ detail: 'Summary unavailable' }), { status: 503 })
    : new Response(path.startsWith('/api/planning') ? JSON.stringify({ today: '2026-10-10', upcomingPlannedDays: 0, days: [] }) : '[]')));
  
  render(Dashboard, { period: { year: 2026, month: 10 }, timeZone: 'UTC' });
  
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Summary unavailable'));
  expect(screen.getByRole('button', { name: 'Retry summary' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Add day' })).toBeEnabled();
  expect(screen.getByText('No office days recorded for this month.')).toBeInTheDocument();
});

it('refreshes vacation dates, calendar, planning count and summary after a vacation edit', async () => {
  resetCsrf();
  let saved = false;
  const fetcher = vi.fn(async (path: string, options?: RequestInit) => {
    if (path.endsWith('/csrf')) return Response.json({ token: 'csrf' });
    if (options?.method === 'PUT' && path === '/api/vacations/vacation-1') {
      saved = true;
      return new Response(null, { status: 204 });
    }
    if (path.startsWith('/api/status')) return Response.json({
      period: '2026-09', requiredOfficeDays: 10, officeDays: 4, remainingOfficeDays: 6,
      eligibleWorkingDays: saved ? 20 : 18, maximumWfhDays: 10, progressPercentage: 40,
      upcomingPlannedDays: saved ? 1 : 0
    });
    if (path.startsWith('/api/vacations')) return Response.json([
      { id: 'vacation-1', from: saved ? '2026-09-22' : '2026-09-21', to: saved ? '2026-09-22' : '2026-09-25' }
    ]);
    if (path.startsWith('/api/planning')) return Response.json({
      today: '2026-09-15', upcomingPlannedDays: saved ? 1 : 0,
      days: [{ date: '2026-09-21', isPlanned: true, isEligible: saved, isAttended: false,
        isToday: false, canToggle: saved, status: saved ? 'planned' : 'holiday', holidays: [], isVacation: !saved }]
    });
    return Response.json([]);
  });
  vi.stubGlobal('fetch', fetcher);
  render(Dashboard, { period: { year: 2026, month: 9 }, timeZone: 'UTC' });
  await screen.findByRole('button', { name: /Sep 21.*Vacation/ });
  await fireEvent.click(await screen.findByRole('button', { name: /Edit vacation/ }));
  await fireEvent.input(screen.getByLabelText('Edit from'), { target: { value: '2026-09-22' } });
  await fireEvent.input(screen.getByLabelText('Edit to'), { target: { value: '2026-09-22' } });
  await fireEvent.submit(screen.getByRole('button', { name: 'Save' }).closest('form')!);
  await screen.findByRole('button', { name: /Edit vacation Sep 22/ });
  await screen.findByRole('button', { name: /Sep 21.*Toggle plan/ });
  await screen.findByLabelText('1 planned / 6 remaining office days');
  await screen.findByText(/20 eligible working days/);
  expect(fetcher.mock.calls.filter(([path]) => path.startsWith('/api/status'))).toHaveLength(2);
  expect(fetcher.mock.calls.filter(([path]) => path.startsWith('/api/planning'))).toHaveLength(2);
});

it('Should_ReloadAllDashboardDataAndKeepEnteredValues_WhenRefreshingThePage', async (): Promise<void> => {
  // Arrange
  vi.stubGlobal('matchMedia', (query: string): object => ({ matches: query.includes('standalone'), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let updated = false;
  let finishVacation: (() => void) | undefined;
  const fetcher = vi.fn(async (path: string): Promise<Response> => {
    if (path.startsWith('/api/status')) return Response.json({
      period: '2026-09', requiredOfficeDays: 10, officeDays: updated ? 5 : 4, remainingOfficeDays: updated ? 5 : 6,
      eligibleWorkingDays: updated ? 20 : 18, maximumWfhDays: 10, progressPercentage: updated ? 50 : 40
    });
    if (path.startsWith('/api/planning')) return Response.json({
      today: '2026-09-15', upcomingPlannedDays: updated ? 1 : 0,
      days: [{ date: '2026-09-21', isPlanned: updated, isEligible: true, isAttended: false,
        isToday: false, canToggle: true, status: updated ? 'planned' : 'none', holidays: [], isVacation: false }]
    });
    if (path.startsWith('/api/attendance')) return Response.json(updated ? [{ date: '2026-09-14', isManual: false }] : []);
    if (updated) await new Promise<void>((resolve): void => { finishVacation = resolve; });
    return Response.json(updated ? [{ id: 'vacation', from: '2026-09-22', to: '2026-09-22' }] : []);
  });
  vi.stubGlobal('fetch', fetcher);
  const fallback = vi.fn();
  render(DashboardRefreshHost, { period: { year: 2026, month: 9 }, fallback });
  await screen.findByText('No vacation overlapping this month.');
  await fireEvent.input(screen.getByLabelText('Office attendance date'), { target: { value: '2026-09-10' } });
  await fireEvent.input(screen.getByLabelText('From', { exact: true }), { target: { value: '2026-09-25' } });
  updated = true;
  const expectedRequests = [
    '/api/attendance?year=2026&month=9', '/api/planning?year=2026&month=9',
    '/api/status?year=2026&month=9', '/api/vacations?year=2026&month=9'
  ];
  const expectedAttendanceDate = '2026-09-10';
  const expectedVacationDate = '2026-09-25';

  // Act
  await fireEvent.click(screen.getByRole('button', { name: 'Refresh data' }));
  await screen.findByRole('button', { name: /Remove office day Sep 14/ });

  // Assert: pending secondary data keeps refresh locked after the summary is ready.
  expect(screen.getByRole('button', { name: 'Refreshing…' })).toBeDisabled();
  finishVacation?.();
  await screen.findByRole('button', { name: /Remove vacation Sep 22/ });
  await screen.findByLabelText('1 planned / 5 remaining office days');
  await screen.findByText(/20 eligible working days/);
  expect(screen.getByLabelText('Office attendance date')).toHaveValue(expectedAttendanceDate);
  expect(screen.getByLabelText('From', { exact: true })).toHaveValue(expectedVacationDate);
  expect(fetcher.mock.calls.slice(4).map(([path]): string => path).sort()).toEqual(expectedRequests);
  expect(fallback).not.toHaveBeenCalled();
  expect(await screen.findByRole('button', { name: 'Refresh data' })).toBeEnabled();
});

it('Should_KeepDataAndOfferRetry_WhenOneRefreshRequestFails', async (): Promise<void> => {
  // Arrange
  vi.stubGlobal('matchMedia', (): object => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let fail = false;
  vi.stubGlobal('fetch', vi.fn(async (path: string): Promise<Response> => {
    if (path.startsWith('/api/status')) return Response.json({
      period: '2026-09', requiredOfficeDays: 10, officeDays: 4, remainingOfficeDays: 6,
      eligibleWorkingDays: 18, maximumWfhDays: 10, progressPercentage: 40
    });
    if (path.startsWith('/api/planning')) return Response.json({ today: '2026-09-15', upcomingPlannedDays: 0, days: [] });
    if (path.startsWith('/api/attendance')) return fail
      ? Response.json({ detail: 'Attendance unavailable' }, { status: 503 })
      : Response.json([{ date: '2026-09-14', isManual: false }]);
    return Response.json([]);
  }));
  render(DashboardRefreshHost, { period: { year: 2026, month: 9 }, fallback: vi.fn() });
  await screen.findByRole('button', { name: /Remove office day Sep 14/ });
  fail = true;

  // Act
  await fireEvent.click(screen.getByRole('button', { name: 'Refresh data' }));

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent('Attendance unavailable');
  expect(screen.getByRole('button', { name: /Remove office day Sep 14/ })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Retry office days' })).toBeEnabled();
  fail = false;
  await fireEvent.click(await screen.findByRole('button', { name: 'Refresh data' }));
  await waitFor((): void => { expect(screen.queryByRole('alert')).not.toBeInTheDocument(); });
  expect(await screen.findByRole('button', { name: 'Refresh data' })).toBeEnabled();
});

it('Should_RefreshOnlyTheCurrentPage_WhenTheDashboardPeriodChangesOrUnmounts', async (): Promise<void> => {
  // Arrange
  vi.stubGlobal('matchMedia', (): object => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const fetcher = vi.fn(async (path: string): Promise<Response> => {
    if (path.startsWith('/api/status')) return Response.json({});
    if (path.startsWith('/api/planning')) return Response.json({ today: '2026-09-15', upcomingPlannedDays: 0, days: [] });
    return Response.json([]);
  });
  vi.stubGlobal('fetch', fetcher);
  const fallback = vi.fn().mockResolvedValue(undefined);
  const view = render(DashboardRefreshHost, { period: { year: 2026, month: 9 }, fallback });
  await screen.findByText('No vacation overlapping this month.');
  await view.rerender({ period: { year: 2026, month: 10 }, fallback });
  await screen.findByText('No vacation overlapping this month.');
  fetcher.mockClear();
  const expectedCalls = 4;

  // Act
  await fireEvent.click(screen.getByRole('button', { name: 'Refresh data' }));

  // Assert
  await waitFor((): void => { expect(screen.getByRole('button', { name: 'Refresh data' })).toBeEnabled(); });
  expect(fetcher).toHaveBeenCalledTimes(expectedCalls);
  expect(fetcher.mock.calls.every(([path]): boolean => path.endsWith('year=2026&month=10'))).toBe(true);
  await view.rerender({ show: false, period: { year: 2026, month: 10 }, fallback });
  await fireEvent.click(screen.getByRole('button', { name: 'Refresh data' }));
  expect(fallback).toHaveBeenCalledOnce();
  expect(fetcher).toHaveBeenCalledTimes(expectedCalls);
});

it.each(['attendance', 'vacations'])('Should_KeepRefreshedData_WhenAnOlder%sRequestCompletesLater', async (resource): Promise<void> => {
  // Arrange
  vi.stubGlobal('matchMedia', (): object => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let finishOldRequest: ((response: Response) => void) | undefined;
  let first = true;
  vi.stubGlobal('fetch', vi.fn(async (path: string): Promise<Response> => {
    if (path.startsWith(`/api/${resource}`) && first) {
      first = false;
      return new Promise((resolve): void => { finishOldRequest = resolve; });
    }
    if (path.startsWith('/api/status')) return Response.json({});
    if (path.startsWith('/api/planning')) return Response.json({ today: '2026-09-15', upcomingPlannedDays: 0, days: [] });
    if (path.startsWith('/api/attendance')) return Response.json([{ date: '2026-09-14', isManual: false }]);
    return Response.json([{ id: 'vacation', from: '2026-09-22', to: '2026-09-22' }]);
  }));
  render(DashboardRefreshHost, { period: { year: 2026, month: 9 }, fallback: vi.fn() });
  const expectedName = resource === 'attendance' ? /Remove office day Sep 14/ : /Remove vacation Sep 22/;

  // Act
  await fireEvent.click(await screen.findByRole('button', { name: 'Refresh data' }));
  await screen.findByRole('button', { name: expectedName });
  const oldResponse = Response.json([]);
  finishOldRequest?.(oldResponse);
  await waitFor((): void => { expect(oldResponse.bodyUsed).toBe(true); });
  await tick();

  // Assert
  expect(screen.getByRole('button', { name: expectedName })).toBeEnabled();
});
