const {
  listStates,
  listCitiesByState,
  searchLocations,
  reverseGeocodeCoordinates,
} = require('../utils/locationReference');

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

module.exports = {
  getStates,
  getCities,
  searchLocationRef,
  reverseGeocode,
};
