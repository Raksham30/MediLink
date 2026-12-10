import { authFetch } from './api.js';

export const getHospitalApiUrl = () =>
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_HOSPITAL_API_URL) ||
  'http://localhost:5002';

export const getAuthApiUrl = () =>
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AUTH_API_URL) ||
  'http://localhost:5001';

export const getDiscoveryDefaultLimit = () => {
  const val = Number(
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_DISCOVERY_PAGE_SIZE) || 20
  );
  return Number.isFinite(val) && val > 0 ? Math.min(50, val) : 20;
};

export const POPULAR_INDIAN_CITIES = [
  { cityId: 'chandigarh', name: 'Chandigarh', stateCode: 'CH', state: 'Chandigarh' },
  { cityId: 'new-delhi', name: 'New Delhi', stateCode: 'DL', state: 'Delhi' },
  { cityId: 'mohali', name: 'Mohali', stateCode: 'PB', state: 'Punjab' },
  { cityId: 'jammu', name: 'Jammu', stateCode: 'JK', state: 'Jammu and Kashmir' },
  { cityId: 'ludhiana', name: 'Ludhiana', stateCode: 'PB', state: 'Punjab' },
  { cityId: 'mumbai', name: 'Mumbai', stateCode: 'MH', state: 'Maharashtra' },
  { cityId: 'bengaluru', name: 'Bengaluru', stateCode: 'KA', state: 'Karnataka' },
  { cityId: 'jaipur', name: 'Jaipur', stateCode: 'RJ', state: 'Rajasthan' },
  { cityId: 'lucknow', name: 'Lucknow', stateCode: 'UP', state: 'Uttar Pradesh' },
  { cityId: 'hyderabad', name: 'Hyderabad', stateCode: 'TG', state: 'Telangana' },
];

export function formatDistanceLabel(distanceMeters, mode) {
  if (typeof distanceMeters !== 'number' || !Number.isFinite(distanceMeters)) {
    return null;
  }
  const suffix = mode === 'city' ? 'from city centre' : 'away';
  if (distanceMeters < 1000) {
    return `${Math.round(distanceMeters)} m ${suffix}`;
  }
  const km = distanceMeters / 1000;
  if (km < 10) {
    return `${km.toFixed(1)} km ${suffix}`;
  }
  return `${Math.round(km)} km ${suffix}`;
}

export async function fetchStates({ signal } = {}) {
  const res = await fetch(`${getHospitalApiUrl()}/api/locations/states`, { signal });
  const payload = await res.json();
  if (!res.ok) throw new Error(payload?.message || 'Failed to load states.');
  return payload.data;
}

export async function fetchCitiesByState(stateCode, { signal } = {}) {
  const res = await fetch(
    `${getHospitalApiUrl()}/api/locations/cities?stateCode=${encodeURIComponent(stateCode)}`,
    { signal }
  );
  const payload = await res.json();
  if (!res.ok) throw new Error(payload?.message || 'Failed to load cities.');
  return payload.data;
}

export async function searchLocationsApi(q, { signal } = {}) {
  const res = await fetch(
    `${getHospitalApiUrl()}/api/locations/search?q=${encodeURIComponent(q)}`,
    { signal }
  );
  const payload = await res.json();
  if (!res.ok) throw new Error(payload?.message || 'Location search failed.');
  return payload.data?.results || [];
}

export async function reverseGeocodeApi(lat, lng, { signal } = {}) {
  const res = await fetch(
    `${getHospitalApiUrl()}/api/locations/reverse-geocode?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`,
    { signal }
  );
  const payload = await res.json();
  if (!res.ok) throw new Error(payload?.message || 'Reverse geocoding failed.');
  return payload.data;
}

export async function detectIpLocationApi({ signal } = {}) {
  const res = await fetch(`${getHospitalApiUrl()}/api/locations/ip-locate`, { signal });
  const payload = await res.json();
  if (!res.ok) throw new Error(payload?.message || 'Automatic location detection failed.');
  return payload.data;
}

export async function discoverHospitalsApi(
  { lat, lng, state, city, page = 1, limit = getDiscoveryDefaultLimit(), search = '' } = {},
  { signal } = {}
) {
  const params = new URLSearchParams();
  if (typeof lat === 'number' && typeof lng === 'number') {
    params.set('lat', String(lat));
    params.set('lng', String(lng));
  }
  if (state) params.set('state', state);
  if (city) params.set('city', city);
  params.set('page', String(page));
  params.set('limit', String(limit));
  if (search && search.trim()) params.set('search', search.trim());

  const res = await fetch(`${getHospitalApiUrl()}/api/hospitals/discover?${params.toString()}`, {
    signal,
  });
  const payload = await res.json();
  if (!res.ok) throw new Error(payload?.message || 'Failed to discover hospitals.');
  return payload.data;
}

export async function fetchHospitalDetailById(hospitalId, { signal } = {}) {
  const res = await fetch(`${getHospitalApiUrl()}/api/hospitals/${encodeURIComponent(hospitalId)}`, {
    signal,
  });
  const payload = await res.json();
  if (!res.ok) throw new Error(payload?.message || 'Failed to load hospital details.');
  return payload.data;
}

export async function savePreferredLocationToAuth(preferredLocation, auth) {
  if (!auth?.accessToken) return null;
  try {
    const res = await authFetch(
      `${getAuthApiUrl()}/api/users/me`,
      {
        method: 'PATCH',
        body: JSON.stringify({ preferredLocation }),
      },
      auth
    );
    if (!res.ok) return null;
    const payload = await res.json();
    return payload?.data?.user?.preferredLocation || null;
  } catch {
    return null;
  }
}
