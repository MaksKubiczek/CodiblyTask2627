import { screen, within } from '@testing-library/react';
import type { EnergyMixResponse } from '../../api/types';
import { renderWithI18n } from '../../test/render';
import { DailyMix } from './DailyMix';

const data: EnergyMixResponse = {
  timezone: 'Europe/London',
  cleanFuels: ['biomass', 'nuclear', 'hydro', 'wind', 'solar'],
  dataFetchedAt: '2026-12-04T10:00:00Z',
  stale: false,
  cleanestDate: '2026-12-05',
  days: [
    { date: '2026-12-04', mix: { wind: 30, gas: 70 }, cleanShare: 30, coverage: { intervals: 48, expectedIntervals: 48, complete: true } },
    { date: '2026-12-05', mix: { wind: 60, nuclear: 10, gas: 30 }, cleanShare: 70, coverage: { intervals: 48, expectedIntervals: 48, complete: true } },
    { date: '2026-12-06', mix: { wind: 50, gas: 50 }, cleanShare: 50, coverage: { intervals: 40, expectedIntervals: 48, complete: false } },
  ],
};

describe('DailyMix', () => {
  it('marks the cleanest day and summarises it', () => {
    renderWithI18n(<DailyMix data={data} />);
    const tomorrow = screen.getByRole('article', { name: 'Saturday 5 December' });
    expect(within(tomorrow).getByText(/Cleanest day/)).toBeInTheDocument();
    expect(within(tomorrow).getByText('70%')).toBeInTheDocument();
    expect(screen.getAllByText(/Cleanest day/)).toHaveLength(1);
    expect(screen.getByText('The cleanest day is Saturday 5 December, with 70% of the power from clean sources.')).toBeInTheDocument();
  });

  it('explains when a day is only partly covered by the forecast', () => {
    renderWithI18n(<DailyMix data={data} />);
    const lastDay = screen.getByRole('article', { name: 'Sunday 6 December' });
    expect(within(lastDay).getByText('Forecast covers 40 of 48 half-hours of this day.')).toBeInTheDocument();
  });

  it('shows a day without data instead of a misleading 0%', () => {
    const withEmptyDay = { ...data, days: [...data.days.slice(0, 2), { ...data.days[2], mix: {}, cleanShare: null }] };
    renderWithI18n(<DailyMix data={withEmptyDay} />);
    expect(screen.getByText('No forecast for this day yet.')).toBeInTheDocument();
  });

  it('shows the exact numbers in a table on demand', async () => {
    const { user } = renderWithI18n(<DailyMix data={data} />);
    await user.click(screen.getByRole('button', { name: 'Show the numbers' }));
    const nuclear = screen.getByRole('row', { name: /Nuclear/ });
    expect(within(nuclear).getAllByRole('cell').map((c) => c.textContent)).toEqual(['0%', '10%', '0%']);
  });

  it('is translated to Polish', () => {
    renderWithI18n(<DailyMix data={data} />, 'pl');
    expect(screen.getByText(/Najczystszy dzień to sobota, 5 grudnia/)).toBeInTheDocument();
  });
});
