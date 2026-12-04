import { screen } from '@testing-library/react';
import { ApiError, api } from '../../api/client';
import type { ChargingWindowResponse } from '../../api/types';
import { renderWithI18n } from '../../test/render';
import { ChargingWindow } from './ChargingWindow';

const window: ChargingWindowResponse = {
  hours: 2,
  date: null,
  start: '2026-12-05T03:00:00.000Z',
  end: '2026-12-05T05:00:00.000Z',
  cleanShare: 71.4,
  slots: [],
  searchRange: { from: '2026-12-04T10:30:00.000Z', to: '2026-12-06T10:30:00.000Z' },
  dataFetchedAt: '2026-12-04T10:00:00.000Z',
  stale: false,
};

describe('ChargingWindow', () => {
  it('finds the window for the chosen duration and offers to book it', async () => {
    const getWindow = vi.spyOn(api, 'getChargingWindow').mockResolvedValue(window);
    const onReserve = vi.fn();
    const { user } = renderWithI18n(<ChargingWindow onReserve={onReserve} />);

    await user.click(screen.getByLabelText('2 h'));
    await user.click(screen.getByRole('button', { name: 'Find the best time' }));

    expect(getWindow).toHaveBeenCalledWith(2, undefined);
    expect(await screen.findByText('Charge from Sat 5 Dec, 03:00 to 05:00')).toBeInTheDocument();
    expect(screen.getByText('71.4% clean energy on average')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Book a charger for this time/ }));
    expect(onReserve).toHaveBeenCalledWith({ startsAt: window.start, hours: 2 });
  });

  it('limits the search to a chosen day', async () => {
    const getWindow = vi.spyOn(api, 'getChargingWindow').mockResolvedValue({ ...window, date: '2026-12-05' });
    const { user } = renderWithI18n(<ChargingWindow days={['2026-12-04', '2026-12-05', '2026-12-06']} onReserve={vi.fn()} />);

    expect(screen.getByLabelText('Next 48 hours')).toBeChecked();
    await user.click(screen.getByLabelText('Tomorrow'));
    await user.click(screen.getByRole('button', { name: 'Find the best time' }));

    expect(getWindow).toHaveBeenCalledWith(3, '2026-12-05');
  });

  it('explains when the window does not fit in the rest of the chosen day', async () => {
    vi.spyOn(api, 'getChargingWindow').mockRejectedValue(new ApiError(422, 'INSUFFICIENT_FORECAST_DATA', 'Not enough data'));
    const { user } = renderWithI18n(<ChargingWindow days={['2026-12-04', '2026-12-05', '2026-12-06']} onReserve={vi.fn()} />);
    await user.click(screen.getByLabelText('Today'));
    await user.click(screen.getByLabelText('6 h'));
    await user.click(screen.getByRole('button', { name: 'Find the best time' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No 6 h window fits in what is left of this day’s forecast.');
  });

  it('shows a clear message when the forecast is too short', async () => {
    vi.spyOn(api, 'getChargingWindow').mockRejectedValue(new ApiError(422, 'INSUFFICIENT_FORECAST_DATA', 'Not enough data'));
    const { user } = renderWithI18n(<ChargingWindow onReserve={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Find the best time' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('There is not enough forecast data to find a window of this length.');
  });

  it('warns when the result comes from an older forecast', async () => {
    vi.spyOn(api, 'getChargingWindow').mockResolvedValue({ ...window, stale: true });
    const { user } = renderWithI18n(<ChargingWindow onReserve={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Find the best time' }));
    expect(await screen.findByText(/The live forecast is unavailable right now/)).toBeInTheDocument();
  });
});
