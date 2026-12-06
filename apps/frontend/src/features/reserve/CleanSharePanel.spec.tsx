import { screen } from '@testing-library/react';
import { renderHook, waitFor } from '@testing-library/react';
import { api } from '../../api/client';
import type { WindowShareResponse } from '../../api/types';
import { renderWithI18n } from '../../test/render';
import { energyEstimate, useWindowShare, type WindowShareState } from '../../lib/window-share';
import { CleanSharePanel } from './CleanSharePanel';

const response = (overrides: Partial<WindowShareResponse> = {}): WindowShareResponse => ({
  startsAt: '2026-12-06T10:00:00.000Z',
  endsAt: '2026-12-06T12:00:00.000Z',
  hours: 2,
  cleanShare: 62,
  coverage: { intervals: 4, expectedIntervals: 4, complete: true },
  slots: [],
  cleanest: { start: '2026-12-06T10:00:00.000Z', end: '2026-12-06T12:00:00.000Z', cleanShare: 62 },
  dataFetchedAt: '2026-12-06T08:00:00.000Z',
  stale: false,
  ...overrides,
});

const loaded = (data: WindowShareResponse): WindowShareState => ({ data, error: undefined, loading: false });

describe('CleanSharePanel', () => {
  it('shows the clean share of the window and the energy at the point’s full power', () => {
    renderWithI18n(<CleanSharePanel share={loaded(response())} hours={2} powerKw={150} onPick={vi.fn()} />);

    expect(screen.getByRole('heading', { name: /Clean energy in this window/ })).toBeInTheDocument();
    expect(screen.getByText('62%')).toBeInTheDocument();
    // 150 kW × 2 h = 300 kWh, 62 % of it ≈ 186 kWh.
    expect(screen.getByText(/up to 300 kWh, about 186 kWh of it clean/)).toBeInTheDocument();
    expect(screen.getByText(/This is the cleanest window/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('suggests a noticeably cleaner window and moves the booking there on request', async () => {
    const onPick = vi.fn();
    const share = response({ cleanest: { start: '2026-12-07T02:00:00.000Z', end: '2026-12-07T04:00:00.000Z', cleanShare: 90 } });
    const { user } = renderWithI18n(<CleanSharePanel share={loaded(share)} hours={2} powerKw={150} onPick={onPick} />);

    expect(screen.getByText(/Cleaner in the next 48 hours: .* \(90%\)/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Use this time' }));
    expect(onPick).toHaveBeenCalledWith(new Date('2026-12-07T02:00:00.000Z'));
  });

  it('does not suggest a window that is only marginally cleaner', () => {
    const share = response({ cleanest: { start: '2026-12-07T02:00:00.000Z', end: '2026-12-07T04:00:00.000Z', cleanShare: 66 } });
    renderWithI18n(<CleanSharePanel share={loaded(share)} hours={2} powerKw={150} onPick={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Use this time' })).not.toBeInTheDocument();
    expect(screen.queryByText(/cleanest window/)).not.toBeInTheDocument();
  });

  it('says how much of the window the forecast covers', () => {
    const share = response({ cleanShare: 45, coverage: { intervals: 2, expectedIntervals: 8, complete: false } });
    renderWithI18n(<CleanSharePanel share={loaded(share)} hours={4} powerKw={undefined} onPick={vi.fn()} />);
    expect(screen.getByText(/covers only 1 h of the 4 h of this window/)).toBeInTheDocument();
    // Without a chosen point there is no energy estimate.
    expect(screen.queryByText(/kWh/)).not.toBeInTheDocument();
  });

  it('explains a window beyond the forecast instead of showing a number', () => {
    const share = response({ cleanShare: null, coverage: { intervals: 0, expectedIntervals: 4, complete: false } });
    renderWithI18n(<CleanSharePanel share={loaded(share)} hours={2} powerKw={150} onPick={vi.fn()} />);
    expect(screen.getByText(/covers about the next two days/)).toBeInTheDocument();
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
  });

  it('shows loading, a failure that does not block booking, and stale data', () => {
    const { rerender } = renderWithI18n(
      <CleanSharePanel share={{ data: undefined, error: undefined, loading: true }} hours={2} powerKw={150} onPick={vi.fn()} />,
    );
    expect(screen.getByText('Checking the forecast…')).toBeInTheDocument();

    rerender(
      <CleanSharePanel share={{ data: undefined, error: new Error('down'), loading: false }} hours={2} powerKw={150} onPick={vi.fn()} />,
    );
    expect(screen.getByText(/You can still book/)).toBeInTheDocument();

    rerender(<CleanSharePanel share={loaded(response({ stale: true }))} hours={2} powerKw={150} onPick={vi.fn()} />);
    expect(screen.getByText(/could not be refreshed/)).toBeInTheDocument();
  });
});

describe('energyEstimate', () => {
  it('is power × hours, with the clean part rounded to whole kWh', () => {
    expect(energyEstimate(150, 2, 62)).toEqual({ total: 300, clean: 186 });
    expect(energyEstimate(7, 3, 33.3)).toEqual({ total: 21, clean: 7 });
    expect(energyEstimate(22, 1, 0)).toEqual({ total: 22, clean: 0 });
  });
});

describe('useWindowShare', () => {
  it('asks for the window and never returns the answer for a previous window', async () => {
    let answer: (value: WindowShareResponse) => void = () => {};
    const request = vi
      .spyOn(api, 'getWindowShare')
      .mockResolvedValueOnce(response())
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const { result, rerender } = renderHook(({ start, hours }) => useWindowShare(start, hours), {
      initialProps: { start: new Date('2026-12-06T10:00:00Z') as Date | null, hours: 2 },
    });

    await waitFor(() => expect(result.current.data?.cleanShare).toBe(62));
    expect(request).toHaveBeenCalledWith('2026-12-06T10:00:00.000Z', 2);

    rerender({ start: new Date('2026-12-06T10:00:00Z'), hours: 3 });
    // The 2-hour answer must not be shown for the 3-hour window while it loads.
    expect(result.current.data).toBeUndefined();
    answer(response({ hours: 3, endsAt: '2026-12-06T13:00:00.000Z', cleanShare: 58 }));
    await waitFor(() => expect(result.current.data?.cleanShare).toBe(58));
  });

  it('asks nothing without a start', () => {
    const request = vi.spyOn(api, 'getWindowShare');
    const { result } = renderHook(() => useWindowShare(null, 2));
    expect(request).not.toHaveBeenCalled();
    expect(result.current.data).toBeUndefined();
  });
});
