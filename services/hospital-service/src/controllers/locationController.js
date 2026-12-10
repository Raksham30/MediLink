const {
  listStates,
  listCitiesByState,
  searchLocations,
  findCity,
  reverseGeocodeCoordinates,
} = require('../utils/locationReference');

const isLoopbackIp = (ip) => {
  if (!ip) return true;
  const cleaned = String(ip).replace(/^::ffff:/, '').trim();
  return cleaned === '127.0.0.1' || cleaned === '::1' || cleaned === 'localhost';
};

const fetchIpGeoFromProviders = async (clientIp) => {
  const ipSuffix = clientIp && !isLoopbackIp(clientIp) ? encodeURIComponent(clientIp) : '';

  try {
    const res = await fetch(
      `http://ip-api.com/json/${ipSuffix}?fields=status,city,regionName,lat,lon,countryCode`,
      { signal: AbortSignal.timeout(3500) }
    );
    if (res.ok) {
      const data = await res.json();
      if (data?.status === 'success' && Number.isFinite(data.lat) && Number.isFinite(data.lon)) {
        return {
          lat: data.lat,
          lng: data.lon,
          city: data.city || null,
          state: data.regionName || null,
        };
      }
    }
  } catch {
    // Fall through to secondary provider
  }

  try {
    const res = await fetch(`https://ipwho.is/${ipSuffix}`, {
      signal: AbortSignal.timeout(3500),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.success && Number.isFinite(data.latitude) && Number.isFinite(data.longitude)) {
        return {
          lat: data.latitude,
          lng: data.longitude,
          city: data.city || null,
          state: data.region || null,
        };
      }
    }
  } catch {
    // Fall through
  }

  return null;
};

const getStates = (req, res) => {
  const result = listStates();
  return res.status(200).json({
    success: true,
    data: result,
  });
};

const getCities = (req, res) => {
  const { stateCode } = req.query;
  if (!stateCode || typeof stateCode !== 'string' || !stateCode.trim()) {
    return res.status(400).json({
      success: false,
      code: 400,
      message: 'stateCode query parameter is required.',
    });
  }

  const result = listCitiesByState(stateCode);
  if (!result) {
    return res.status(404).json({
      success: false,
      code: 404,
      message: `State/UT not found for code "${stateCode.trim()}".`,
    });
  }

  return res.status(200).json({
    success: true,
    data: result,
  });
};

const searchLocationRef = (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!q) {
    return res.status(400).json({
      success: false,
      code: 400,
      message: 'q query parameter is required.',
    });
  }

  const results = searchLocations(q, 20);
  return res.status(200).json({
    success: true,
    count: results.length,
    data: { results },
  });
};

const reverseGeocode = async (req, res, next) => {
  try {
    const rawLat = req.query.lat;
    const rawLng = req.query.lng;
    const lat = Number(rawLat);
    const lng = Number(rawLng);

    if (
      rawLat === undefined ||
      rawLng === undefined ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180 ||
      (lat === 0 && lng === 0)
    ) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Valid lat (-90..90) and lng (-180..180) query parameters are required.',
      });
    }

    const result = await reverseGeocodeCoordinates(lat, lng);
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return next(error);
  }
};

const ipLocate = async (req, res, next) => {
  try {
    const forwarded = req.headers['x-forwarded-for'];
    const rawIp = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : req.ip;
    const ipGeo = await fetchIpGeoFromProviders(rawIp);

    if (!ipGeo) {
      return res.status(503).json({
        success: false,
        code: 503,
        message: 'Automatic location detection is currently unavailable.',
      });
    }

    const rev = await reverseGeocodeCoordinates(ipGeo.lat, ipGeo.lng);
    const matched = !rev.cityId && ipGeo.city ? findCity(ipGeo.city, ipGeo.state) : null;

    const cityId = rev.cityId || matched?.city?.cityId || null;
    const city = rev.city || matched?.city?.name || ipGeo.city || 'Current Location';
    const stateCode = rev.stateCode || matched?.state?.stateCode || null;
    const state = rev.state || matched?.state?.name || ipGeo.state || null;

    return res.status(200).json({
      success: true,
      data: {
        latitude: ipGeo.lat,
        longitude: ipGeo.lng,
        cityId,
        city,
        stateCode,
        state,
        displayName: city && state ? `${city}, ${state}` : city,
        source: 'ip',
      },
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getStates,
  getCities,
  searchLocationRef,
  reverseGeocode,
  ipLocate,
};
