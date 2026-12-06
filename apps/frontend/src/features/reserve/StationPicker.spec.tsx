import { screen, within } from '@testing-library/react';
import type { ChargingPoint, Station } from '../../api/types';
import { renderWithI18n } from '../../test/render';
import { StationPicker } from './StationPicker';

const point = (number: number, overrides: Partial<ChargingPoint> = {}): ChargingPoint => ({
  id: `p${number}`,
  code: `X-${number}`,
  number,
  powerKw: 50,
  connectorType: 'CCS',
  status: 'AVAILABLE',
  ...overrides,
});

const station = (code: string, latitude: number, longitude: number, chargers: ChargingPoint[] = [point(1), point(2)]): Station => ({
  id: code,
  code,
  name: code,
  address: 'Street',
  city: 'City',
  latitude,
  longitude,
  chargers,
});

const stations = [
  station('LDN-01', 51.5355, -0.1243, [
    point(1, { powerKw: 150 }),
    point(2, { powerKw: 50, connectorType: 'CHADEMO' }),
    point(3, { powerKw: 22, connectorType: 'TYPE2', status: 'OUT_OF_SERVICE' }),
  ]),
  // Every point out of service: the station cannot be chosen.
  station('LDN-03', 51.5049, -0.0195, [point(1, { status: 'OUT_OF_SERVICE' }), point(2, { status: 'OUT_OF_SERVICE' })]),
  station('MAN-01', 53.4775, -2.2309),
  station('EDI-01', 55.952, -3.1893),
];

function mockGeolocation(result: { latitude: number; longitude: number } | { code: number }) {
  const getCurrentPosition = vi.fn((success: PositionCallback, failure?: PositionErrorCallback | null) => {
    if ('latitude' in result) success({ coords: result } as GeolocationPosition);
    else failure?.({ code: result.code, PERMISSION_DENIED: 1 } as GeolocationPositionError);
  });
  Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition }, configurable: true });
  return getCurrentPosition;
}

describe('StationPicker', () => {
  it('summarises each station: points, working points, top power and connectors', () => {
    renderWithI18n(<StationPicker stations={stations} selectedId={undefined} onSelect={vi.fn()} />);
    const [ldn01, ldn03] = screen.getAllByRole('radio').map((radio) => radio.closest('label')!);
    expect(ldn01).toHaveTextContent('Points: 3 (2 working)');
    expect(ldn01).toHaveTextContent('up to 150 kW');
    expect(ldn01).toHaveTextContent('CCS · CHAdeMO · Type 2');
    expect(within(ldn03).getByText('Out of service')).toBeInTheDocument();
    expect(within(ldn03).getByRole('radio')).toBeDisabled();
    expect(screen.getAllByRole('radio')[2].closest('label')).toHaveTextContent('Points: 2');
  });

  it('draws every station on the map and selects one with a click', async () => {
    const onSelect = vi.fn();
    const { user, container } = renderWithI18n(<StationPicker stations={stations} selectedId="LDN-01" onSelect={onSelect} />);

    expect(container.querySelectorAll('.map-charger')).toHaveLength(4);
    expect(container.querySelector('[data-code="LDN-01"]')).toHaveClass('is-selected');

    await user.click(container.querySelector('[data-code="MAN-01"] .map-hit')!);
    expect(onSelect).toHaveBeenCalledWith('MAN-01');
    await user.click(container.querySelector('[data-code="LDN-03"] .map-hit')!);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('sorts stations by distance and selects the nearest one that can be booked', async () => {
    // Near Canary Wharf: LDN-03 is the closest but out of service.
    mockGeolocation({ latitude: 51.505, longitude: -0.02 });
    const onSelect = vi.fn();
    const { user } = renderWithI18n(<StationPicker stations={stations} selectedId={undefined} onSelect={onSelect} />);

    await user.click(screen.getByRole('button', { name: /Nearest to me/ }));

    const cards = screen.getAllByRole('radio').map((radio) => radio.closest('label')!);
    expect(cards.map((card) => card.querySelector('.charger-code')?.textContent)).toEqual(['LDN-03', 'LDN-01', 'MAN-01', 'EDI-01']);
    expect(within(cards[1]).getByText('8 km away')).toBeInTheDocument();
    expect(onSelect).toHaveBeenCalledWith('LDN-01');
    expect(screen.getByRole('status')).toHaveTextContent('Your location stays in this browser.');
  });

  it('explains a denied location request and keeps the order', async () => {
    mockGeolocation({ code: 1 });
    const onSelect = vi.fn();
    const { user } = renderWithI18n(<StationPicker stations={stations} selectedId={undefined} onSelect={onSelect} />);

    await user.click(screen.getByRole('button', { name: /Nearest to me/ }));

    expect(screen.getByRole('status')).toHaveTextContent('Location access is blocked');
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.queryByText(/km away/)).not.toBeInTheDocument();
  });
});
