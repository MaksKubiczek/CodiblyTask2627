import { screen, within } from '@testing-library/react';
import type { Charger } from '../../api/types';
import { renderWithI18n } from '../../test/render';
import { ChargerPicker } from './ChargerPicker';

const charger = (code: string, latitude: number, longitude: number, status: Charger['status'] = 'AVAILABLE'): Charger => ({
  id: code,
  code,
  name: code,
  address: 'Street',
  city: 'City',
  latitude,
  longitude,
  powerKw: 50,
  connectorType: 'CCS',
  status,
});

const chargers = [
  charger('LDN-01', 51.5355, -0.1243),
  charger('LDN-03', 51.5049, -0.0195, 'OUT_OF_SERVICE'),
  charger('MAN-01', 53.4775, -2.2309),
  charger('EDI-01', 55.952, -3.1893),
];

function mockGeolocation(result: { latitude: number; longitude: number } | { code: number }) {
  const getCurrentPosition = vi.fn((success: PositionCallback, failure?: PositionErrorCallback | null) => {
    if ('latitude' in result) success({ coords: result } as GeolocationPosition);
    else failure?.({ code: result.code, PERMISSION_DENIED: 1 } as GeolocationPositionError);
  });
  Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition }, configurable: true });
  return getCurrentPosition;
}

describe('ChargerPicker', () => {
  it('draws every charger on the map and selects one with a click', async () => {
    const onSelect = vi.fn();
    const { user, container } = renderWithI18n(<ChargerPicker chargers={chargers} selectedId="LDN-01" onSelect={onSelect} />);

    expect(container.querySelectorAll('.map-charger')).toHaveLength(4);
    expect(container.querySelector('[data-code="LDN-01"]')).toHaveClass('is-selected');

    await user.click(container.querySelector('[data-code="MAN-01"] .map-hit')!);
    expect(onSelect).toHaveBeenCalledWith('MAN-01');
    await user.click(container.querySelector('[data-code="LDN-03"] .map-hit')!);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('sorts chargers by distance and selects the nearest available one', async () => {
    // Near Canary Wharf: LDN-03 is the closest but out of service.
    mockGeolocation({ latitude: 51.505, longitude: -0.02 });
    const onSelect = vi.fn();
    const { user } = renderWithI18n(<ChargerPicker chargers={chargers} selectedId={undefined} onSelect={onSelect} />);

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
    const { user } = renderWithI18n(<ChargerPicker chargers={chargers} selectedId={undefined} onSelect={onSelect} />);

    await user.click(screen.getByRole('button', { name: /Nearest to me/ }));

    expect(screen.getByRole('status')).toHaveTextContent('Location access is blocked');
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.queryByText(/km away/)).not.toBeInTheDocument();
  });
});
