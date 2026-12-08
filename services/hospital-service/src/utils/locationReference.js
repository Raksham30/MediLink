const fs = require('fs');
const path = require('path');

let cachedDataset = null;

function loadLocationsDataset() {
  if (!cachedDataset) {
    const filePath = path.join(__dirname, '../data/indianLocations.json');
    cachedDataset = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  }
  return cachedDataset;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function listStates() {
  const dataset = loadLocationsDataset();
  return {
    states: dataset.states.map((s) => ({
      stateCode: s.stateCode,
      name: s.name,
      type: s.type,
      cityCount: (s.cities || []).length,
    })),
    source: dataset.source,
  };
}

function findState(stateQuery) {
  if (!stateQuery) return null;
  const q = String(stateQuery).trim().toLowerCase();
  const dataset = loadLocationsDataset();
  return (
    dataset.states.find(
      (s) => s.stateCode.toLowerCase() === q || s.name.toLowerCase() === q
    ) || null
  );
}

function listCitiesByState(stateCode) {
  const st = findState(stateCode);
  if (!st) return null;
  return {
    stateCode: st.stateCode,
    stateName: st.name,
    type: st.type,
    cities: (st.cities || []).map((c) => ({
      cityId: c.cityId,
      name: c.name,
      aliases: c.aliases || [],
      lat: c.lat,
      lng: c.lng,
      localityCount: (c.localities || []).length,
    })),
  };
}

function findCity(cityQuery, stateQuery = null) {
  if (!cityQuery) return null;
  const q = String(cityQuery).trim().toLowerCase();
  const dataset = loadLocationsDataset();

  const statesToSearch = stateQuery ? [findState(stateQuery)].filter(Boolean) : dataset.states;
  for (const st of statesToSearch) {
    for (const c of st.cities || []) {
      const aliases = (c.aliases || []).map((a) => a.toLowerCase());
      if (c.cityId.toLowerCase() === q || c.name.toLowerCase() === q || aliases.includes(q)) {
        return { state: st, city: c };
      }
    }
  }
  return null;
}

function searchLocations(query, limit = 15) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const dataset = loadLocationsDataset();
  const results = [];

  for (const st of dataset.states) {
    if (st.name.toLowerCase().includes(q) || st.stateCode.toLowerCase() === q) {
      results.push({
        kind: 'state',
        stateCode: st.stateCode,
        stateName: st.name,
        type: st.type,
        cityCount: (st.cities || []).length,
      });
    }

    for (const c of st.cities || []) {
      const aliases = c.aliases || [];
      const matchesCity =
        c.name.toLowerCase().includes(q) ||
        c.cityId.toLowerCase().includes(q) ||
        aliases.some((a) => a.toLowerCase().includes(q));

      if (matchesCity) {
        results.push({
          kind: 'city',
          cityId: c.cityId,
          name: c.name,
          aliases,
          stateCode: st.stateCode,
          stateName: st.name,
          lat: c.lat,
          lng: c.lng,
        });
      }
    }
  }

  return results.slice(0, limit);
}

const nominatimCache = new Map();
let lastNominatimCallAt = 0;

async function reverseGeocodeCoordinates(lat, lng) {
  const provider = (process.env.REVERSE_GEOCODING_PROVIDER || 'local').toLowerCase();
  const thresholdKm = Number(process.env.REVERSE_GEOCODING_MAX_DISTANCE_KM || 50);

  if (provider === 'nominatim') {
    const cacheKey = `${lat.toFixed(3)},${lng.toFixed(3)}`;
    const cached = nominatimCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const now = Date.now();
    if (now - lastNominatimCallAt >= 1000) {
      lastNominatimCallAt = now;
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
          {
            headers: {
              'User-Agent': process.env.NOMINATIM_USER_AGENT || 'MediLink/1.0 (contact@medilink.local)',
            },
            signal: AbortSignal.timeout(3000),
          }
        );
        if (res.ok) {
          const data = await res.json();
          const addr = data?.address || {};
          const city = addr.city || addr.town || addr.village || addr.county || null;
          const state = addr.state || null;
          const matched = city ? findCity(city, state) : null;
          const result = {
            cityId: matched?.city?.cityId || null,
            city: matched?.city?.name || city,
            stateCode: matched?.state?.stateCode || null,
            state: matched?.state?.name || state,
            displayName: city && state ? `${city}, ${state}` : city || 'Current Location',
            source: 'nominatim',
            attribution: '© OpenStreetMap contributors',
          };
          nominatimCache.set(cacheKey, { value: result, expiresAt: Date.now() + 15 * 60 * 1000 });
          return result;
        }
      } catch {
        // Fall back to local reference dataset on Nominatim failure
      }
    }
  }

  // Local reference dataset reverse geocoding
  const dataset = loadLocationsDataset();
  let best = null;
  let bestDist = Infinity;

  for (const st of dataset.states) {
    for (const c of st.cities || []) {
      const dist = haversineKm(lat, lng, c.lat, c.lng);
      if (dist < bestDist) {
        bestDist = dist;
        best = { state: st, city: c };
      }
    }
  }

  if (best && bestDist <= thresholdKm) {
    return {
      cityId: best.city.cityId,
      city: best.city.name,
      stateCode: best.state.stateCode,
      state: best.state.name,
      displayName: `${best.city.name}, ${best.state.name}`,
      distanceFromCityCentreKm: Math.round(bestDist * 100) / 100,
      source: 'local',
      attribution: dataset.source.attribution,
    };
  }

  return {
    cityId: null,
    city: null,
    stateCode: null,
    state: null,
    displayName: 'Current Location',
    source: 'local',
  };
}

module.exports = {
  loadLocationsDataset,
  haversineKm,
  listStates,
  findState,
  listCitiesByState,
  findCity,
  searchLocations,
  reverseGeocodeCoordinates,
};
