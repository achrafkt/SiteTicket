import { Injectable, Logger } from '@nestjs/common';

export interface GeocodedCoordinates {
  lat: number;
  lng: number;
}

// Free, no-API-key geocoding via OpenStreetMap Nominatim. Demo-appropriate
// only: Nominatim's usage policy caps unauthenticated use at ~1 req/s and
// asks for a descriptive User-Agent, which is fine since this only runs
// once per chantier create/update, never on read paths.
const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
const REQUEST_TIMEOUT_MS = 5000;

@Injectable()
export class GeocodingService {
  private readonly logger = new Logger(GeocodingService.name);

  async geocodeAddress(address: string): Promise<GeocodedCoordinates | null> {
    const trimmed = address.trim();
    if (!trimmed) return null;

    try {
      const url = new URL(NOMINATIM_SEARCH_URL);
      url.searchParams.set('q', trimmed);
      url.searchParams.set('format', 'json');
      url.searchParams.set('limit', '1');

      const response = await fetch(url, {
        headers: { 'User-Agent': 'SiteTicket-Demo/1.0' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        this.logger.warn(`Geocoding failed (${response.status}) for "${trimmed}"`);
        return null;
      }

      const results = (await response.json()) as Array<{ lat: string; lon: string }>;
      const first = results[0];
      if (!first) return null;

      const lat = Number(first.lat);
      const lng = Number(first.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

      return { lat, lng };
    } catch (error) {
      this.logger.warn(`Geocoding error for "${trimmed}": ${(error as Error).message}`);
      return null;
    }
  }
}
