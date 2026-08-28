import { GeocodingService } from './geocoding.service';

describe('GeocodingService', () => {
  let service: GeocodingService;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    service = new GeocodingService();
    fetchMock = jest.fn();
    global.fetch = fetchMock as never;
  });

  it('returns null without calling fetch when the address is blank', async () => {
    const result = await service.geocodeAddress('   ');

    expect(result).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns coordinates parsed from the first Nominatim result', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([{ lat: '31.6295', lon: '-7.9811' }]),
    });

    const result = await service.geocodeAddress('Médina, Marrakech');

    expect(result).toEqual({ lat: 31.6295, lng: -7.9811 });
    const [url] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('nominatim.openstreetmap.org/search');
    expect(String(url)).toContain('q=M');
  });

  it('returns null when Nominatim responds with no results', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([]),
    });

    const result = await service.geocodeAddress('Adresse introuvable');

    expect(result).toBeNull();
  });

  it('returns null when the coordinates in the response are not finite numbers', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([{ lat: 'not-a-number', lon: '-7.9811' }]),
    });

    const result = await service.geocodeAddress('Adresse invalide');

    expect(result).toBeNull();
  });

  it('returns null when the HTTP response is not ok', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 503 });

    const result = await service.geocodeAddress('Adresse');

    expect(result).toBeNull();
  });

  it('returns null when fetch throws (network error or timeout)', async () => {
    fetchMock.mockRejectedValue(new Error('timeout'));

    const result = await service.geocodeAddress('Adresse');

    expect(result).toBeNull();
  });
});
