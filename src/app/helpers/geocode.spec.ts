import axios from 'axios';
import config from '../config';
import { geocodeAddress } from './geocode';

jest.mock('axios');
// jest.mock replaced axios.get with a mock, so there is no `this` to lose.
// eslint-disable-next-line @typescript-eslint/unbound-method
const get = axios.get as jest.Mock;

describe('geocodeAddress', () => {
  const originalKey = config.googleMaps.apiKey;
  afterEach(() => {
    config.googleMaps.apiKey = originalKey;
    get.mockReset();
  });

  it('uses OpenStreetMap when no Google key is set', async () => {
    config.googleMaps.apiKey = undefined;
    get.mockResolvedValue({ data: [{ lat: '40.7580', lon: '-73.9855' }] });

    await expect(geocodeAddress('200 W 40th St', 'New York')).resolves.toEqual({
      latitude: 40.758,
      longitude: -73.9855,
    });
    expect(get.mock.calls[0][0]).toContain('nominatim.openstreetmap.org');
    expect(get.mock.calls[0][1].params.q).toBe('200 W 40th St, New York');
  });

  it('uses Google Geocoding when a key is set', async () => {
    config.googleMaps.apiKey = 'test-key';
    get.mockResolvedValue({
      data: {
        status: 'OK',
        results: [{ geometry: { location: { lat: 26.66, lng: -80.27 } } }],
      },
    });

    await expect(
      geocodeAddress('123 Main St', 'Wellington, FL'),
    ).resolves.toEqual({ latitude: 26.66, longitude: -80.27 });
    expect(get.mock.calls[0][0]).toContain('maps.googleapis.com');
    expect(get.mock.calls[0][1].params.key).toBe('test-key');
  });

  it('returns null when nothing is found', async () => {
    config.googleMaps.apiKey = undefined;
    get.mockResolvedValue({ data: [] });
    await expect(geocodeAddress('Nowhere')).resolves.toBeNull();
  });

  it('returns null instead of throwing on network errors', async () => {
    config.googleMaps.apiKey = undefined;
    get.mockRejectedValue(new Error('timeout'));
    await expect(geocodeAddress('123 Main St')).resolves.toBeNull();
  });

  it('skips the request for an empty address', async () => {
    await expect(geocodeAddress('  ', undefined, null)).resolves.toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it('rejects out-of-range coordinates', async () => {
    config.googleMaps.apiKey = undefined;
    get.mockResolvedValue({ data: [{ lat: '123', lon: '500' }] });
    await expect(geocodeAddress('Bad data')).resolves.toBeNull();
  });
});
