import axios from 'axios';
import config from '../config';

export type GeoPoint = { latitude: number; longitude: number };

// Turns a store's street address into coordinates for "nearby" searches.
// Uses Google Geocoding when GOOGLE_MAP_API_KEY is set, otherwise
// OpenStreetMap Nominatim (no key, low volume: one store at a time).
// Returns null when the address cannot be resolved; never throws.
export async function geocodeAddress(
  ...parts: (string | null | undefined)[]
): Promise<GeoPoint | null> {
  const address = parts
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(', ');
  if (!address) return null;
  try {
    return config.googleMaps.apiKey
      ? await geocodeWithGoogle(address, config.googleMaps.apiKey)
      : await geocodeWithNominatim(address);
  } catch {
    return null;
  }
}

async function geocodeWithGoogle(
  address: string,
  key: string,
): Promise<GeoPoint | null> {
  const { data } = await axios.get<{
    status: string;
    results: { geometry: { location: { lat: number; lng: number } } }[];
  }>('https://maps.googleapis.com/maps/api/geocode/json', {
    params: { address, key },
    timeout: 8000,
  });
  const location =
    data.status === 'OK' ? data.results[0]?.geometry.location : null;
  return location ? toPoint(location.lat, location.lng) : null;
}

async function geocodeWithNominatim(address: string): Promise<GeoPoint | null> {
  const { data } = await axios.get<{ lat: string; lon: string }[]>(
    'https://nominatim.openstreetmap.org/search',
    {
      params: { q: address, format: 'json', limit: 1 },
      headers: { 'User-Agent': `${config.appName} store-geocoder` },
      timeout: 8000,
    },
  );
  const hit = data[0];
  return hit ? toPoint(Number(hit.lat), Number(hit.lon)) : null;
}

function toPoint(latitude: number, longitude: number): GeoPoint | null {
  const valid =
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180;
  return valid ? { latitude, longitude } : null;
}
