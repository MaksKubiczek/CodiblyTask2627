import { screen, within } from '@testing-library/react';
import type { ChargingPoint, Station } from '../../api/types';
import { renderWithI18n } from '../../test/render';
import { PointPicker } from './PointPicker';

const point = (number: number, overrides: Partial<ChargingPoint> = {}): ChargingPoint => ({
  id: `p${number}`,
  code: `LDN-01-${number}`,
  number,
  powerKw: 150,
  connectorType: 'CCS',
  status: 'AVAILABLE',
  ...overrides,
});

const station: Station = {
  id: 's1',
  code: 'LDN-01',
  name: "King's Cross",
  address: 'York Way',
  city: 'London',
  latitude: 51.5,
  longitude: -0.12,
  chargers: [point(1), point(2), point(3, { powerKw: 22, connectorType: 'TYPE2', status: 'OUT_OF_SERVICE' })],
};

describe('PointPicker', () => {
  it('lists the points of the station with power, connector and state at the chosen time', () => {
    renderWithI18n(<PointPicker station={station} selectedId="p1" busy={new Set(['p2'])} onSelect={vi.fn()} />);

    expect(screen.getByRole('group', { name: "2. Choose a charging point: LDN-01 King's Cross" })).toBeInTheDocument();
    const [one, two, three] = screen.getAllByRole('radio').map((radio) => radio.closest('label')!);
    expect(one).toHaveTextContent('Point 1');
    expect(one).toHaveTextContent('150 kW · CCS');
    expect(one).toHaveTextContent('Free at this time');
    expect(within(one).getByRole('radio')).toBeChecked();
    expect(two).toHaveTextContent('Taken at this time');
    expect(three).toHaveTextContent('22 kW · Type 2');
    expect(three).toHaveTextContent('Out of service');
  });

  it('selects a point; a taken one too (the calendar shows when it is free), but not one out of service', async () => {
    const onSelect = vi.fn();
    const { user } = renderWithI18n(<PointPicker station={station} selectedId="p1" busy={new Set(['p2'])} onSelect={onSelect} />);

    await user.click(screen.getByRole('radio', { name: /Point 2/ }));
    expect(onSelect).toHaveBeenCalledWith('p2');
    expect(screen.getByRole('radio', { name: /Point 3/ })).toBeDisabled();
  });

  it('shows no free / taken state until the availability is known', () => {
    renderWithI18n(<PointPicker station={station} selectedId={undefined} busy={undefined} onSelect={vi.fn()} />);
    expect(screen.queryByText('Free at this time')).not.toBeInTheDocument();
    expect(screen.getByText('Out of service')).toBeInTheDocument();
  });
});
