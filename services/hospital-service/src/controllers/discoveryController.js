const mongoose = require('mongoose');
const Hospital = require('../models/Hospital');
const DoctorRatingSummary = require('../models/DoctorRatingSummary');
const {
  findState,
  findCity,
  haversineKm,
} = require('../utils/locationReference');

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const isDemoAllowedInCurrentEnv = () => {
  const isProd = (process.env.NODE_ENV || 'development').toLowerCase() === 'production';
  if (!isProd) return true;
  return process.env.DEMO_DATASET_ENABLED === 'true';
};

const getDiscoveryPagination = (query) => {
  const defaultLimit = Math.min(50, Math.max(1, Number(process.env.DISCOVERY_DEFAULT_LIMIT || 20)));
  const maxLimit = Math.min(100, Math.max(1, Number(process.env.DISCOVERY_MAX_LIMIT || 50)));
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const requestedLimit = parseInt(query.limit, 10);
  const limit = Number.isFinite(requestedLimit) && requestedLimit > 0
    ? Math.min(maxLimit, requestedLimit)
    : defaultLimit;
  return { page, limit, skip: (page - 1) * limit };
};

const serializeDiscoveryHospital = (doc, ratingMap, distanceLabel = null) => {
  const addr = doc.address;
  const isObjAddr = addr && typeof addr === 'object';
  const locality = isObjAddr ? addr.locality || '' : '';
  const city = isObjAddr ? addr.city || '' : '';
  const state = isObjAddr ? addr.state || '' : '';

  const activeDoctors = (doc.doctors || []).filter((d) => d.isActive !== false);
  const specializations = doc.specializations
    ? doc.specializations
    : [...new Set(activeDoctors.map((d) => d.specialization).filter(Boolean))];
  const totalDoctors = typeof doc.totalDoctors === 'number' ? doc.totalDoctors : activeDoctors.length;

  // Aggregate genuine rating summary across hospital's doctors (never fabricates from demoRating)
  let totalReviews = 0;
  let weightedSum = 0;
  for (const d of activeDoctors) {
    const summary = ratingMap.get(d.doctorId);
    if (summary && summary.totalReviews > 0 && typeof summary.ratingSum === 'number') {
      totalReviews += summary.totalReviews;
      weightedSum += summary.ratingSum;
    }
  }
  const avgRating = totalReviews > 0 ? Math.round((weightedSum / totalReviews) * 10) / 10 : null;

  const hasDist = typeof doc.distanceMeters === 'number' && Number.isFinite(doc.distanceMeters);

  return {
    id: String(doc._id),
    name: doc.name,
    type: doc.type || 'General Hospital',
    locality,
    city,
    state,
    stateCode: doc.stateCode || null,
    cityId: doc.cityId || null,
    addressDisplay: isObjAddr
      ? [locality, city, state].filter(Boolean).join(', ')
      : typeof addr === 'string'
      ? addr
      : '',
    distanceMeters: hasDist ? Math.round(doc.distanceMeters) : null,
    distanceKm: hasDist ? Math.round((doc.distanceMeters / 1000) * 100) / 100 : null,
    distanceLabel: hasDist ? distanceLabel : null,
    totalDoctors,
    specializations,
    rating: avgRating,
    ratingLabel: avgRating !== null ? String(avgRating) : 'not rated',
    totalReviews,
    isDemo: Boolean(doc.isDemo),
    image: null,
  };
};

const discoverHospitals = async (req, res, next) => {
  try {
    const { lat: rawLat, lng: rawLng, state: rawState, city: rawCity, search: rawSearch } = req.query;
    const hasLat = rawLat !== undefined && rawLat !== '';
    const hasLng = rawLng !== undefined && rawLng !== '';

    if (hasLat !== hasLng) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Both lat and lng query parameters are required for GPS discovery.',
      });
    }

    let lat = null;
    let lng = null;
    if (hasLat && hasLng) {
      lat = Number(rawLat);
      lng = Number(rawLng);
      if (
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
          message: 'Invalid coordinates. lat must be -90..90, lng must be -180..180, and never [0, 0].',
        });
      }
    }

    const stateParam = typeof rawState === 'string' ? rawState.trim() : '';
    const cityParam = typeof rawCity === 'string' ? rawCity.trim() : '';
    const searchParam = typeof rawSearch === 'string' ? rawSearch.trim().slice(0, 100) : '';

    const matchedState = stateParam ? findState(stateParam) : null;
    if (stateParam && !matchedState) {
      // Allow querying even if state isn't in reference dataset, unless city is also given and mismatches
    }

    let matchedCityResult = null;
    if (cityParam) {
      matchedCityResult = findCity(cityParam, null);
      if (stateParam && matchedCityResult) {
        const refStateCode = matchedCityResult.state.stateCode.toLowerCase();
        const refStateName = matchedCityResult.state.name.toLowerCase();
        const qState = stateParam.toLowerCase();
        if (qState !== refStateCode && qState !== refStateName) {
          return res.status(400).json({
            success: false,
            code: 400,
            message: `City "${matchedCityResult.city.name}" does not belong to state "${stateParam}".`,
          });
        }
      }
    }

    const { page, limit, skip } = getDiscoveryPagination(req.query);

    const baseFilter = {
      isActive: { $ne: false },
      isArchived: { $ne: true },
    };
    if (!isDemoAllowedInCurrentEnv()) {
      baseFilter.isDemo = { $ne: true };
    }

    if (searchParam) {
      const safeRx = new RegExp(escapeRegex(searchParam), 'i');
      baseFilter.$or = [
        { name: safeRx },
        { 'address.locality': safeRx },
        { 'address.city': safeRx },
        { departments: safeRx },
      ];
    }

    let mode = 'general';
    let rows = [];
    let total = 0;
    let distanceLabel = null;

    if (lat !== null && lng !== null) {
      // ── GPS Mode ($geoNear MUST be first stage) ──
      mode = 'gps';
      distanceLabel = 'from your location';
      const maxDistanceMeters = Number(process.env.GPS_MAX_DISTANCE_METERS || 50000);

      const geoPipeline = [
        {
          $geoNear: {
            near: { type: 'Point', coordinates: [lng, lat] },
            distanceField: 'distanceMeters',
            spherical: true,
            ...(Number.isFinite(maxDistanceMeters) && maxDistanceMeters > 0
              ? { maxDistance: maxDistanceMeters }
              : {}),
            query: baseFilter,
          },
        },
        { $sort: { distanceMeters: 1, _id: 1 } },
        {
          $facet: {
            metadata: [{ $count: 'total' }],
            items: [
              { $skip: skip },
              { $limit: limit },
              {
                $project: {
                  name: 1,
                  type: 1,
                  address: 1,
                  stateCode: 1,
                  cityId: 1,
                  isDemo: 1,
                  distanceMeters: 1,
                  doctors: {
                    $map: {
                      input: {
                        $filter: {
                          input: { $ifNull: ['$doctors', []] },
                          as: 'd',
                          cond: { $ne: ['$$d.isActive', false] },
                        },
                      },
                      as: 'doc',
                      in: {
                        doctorId: '$$doc.doctorId',
                        specialization: '$$doc.specialization',
                        isActive: '$$doc.isActive',
                      },
                    },
                  },
                },
              },
            ],
          },
        },
      ];

      const aggRes = await Hospital.aggregate(geoPipeline);
      const facet = aggRes[0] || { metadata: [], items: [] };
      total = facet.metadata[0]?.total || 0;
      rows = facet.items || [];
    } else if (cityParam) {
      // ── City Mode ──
      mode = 'city';
      const cityFilter = { ...baseFilter };
      if (matchedCityResult) {
        const cNameRx = new RegExp(`^${escapeRegex(matchedCityResult.city.name)}$`, 'i');
        cityFilter.$and = [
          ...(cityFilter.$and || []),
          {
            $or: [
              { cityId: matchedCityResult.city.cityId },
              { 'address.city': cNameRx },
            ],
          },
        ];
      } else {
        const cRx = new RegExp(`^${escapeRegex(cityParam)}$`, 'i');
        cityFilter['address.city'] = cRx;
      }

      const cityDocs = await Hospital.find(cityFilter)
        .select('name type address location stateCode cityId isDemo doctors.doctorId doctors.specialization doctors.isActive')
        .lean();

      const refCity = matchedCityResult?.city || null;
      if (refCity && typeof refCity.lat === 'number' && typeof refCity.lng === 'number') {
        distanceLabel = 'from city centre';
        rows = cityDocs.map((d) => {
          const coords = d.location?.coordinates;
          if (Array.isArray(coords) && coords.length === 2) {
            const distKm = haversineKm(refCity.lat, refCity.lng, coords[1], coords[0]);
            return { ...d, distanceMeters: distKm * 1000 };
          }
          return { ...d, distanceMeters: null };
        });
        rows.sort((a, b) => {
          const aHas = typeof a.distanceMeters === 'number';
          const bHas = typeof b.distanceMeters === 'number';
          if (aHas && !bHas) return -1;
          if (!aHas && bHas) return 1;
          if (aHas && bHas && a.distanceMeters !== b.distanceMeters) {
            return a.distanceMeters - b.distanceMeters;
          }
          return String(a._id).localeCompare(String(b._id));
        });
      } else {
        rows = cityDocs.sort((a, b) => String(a._id).localeCompare(String(b._id)));
      }

      total = rows.length;
      rows = rows.slice(skip, skip + limit);
    } else if (stateParam) {
      // ── State Mode ──
      mode = 'state';
      const stateFilter = { ...baseFilter };
      if (matchedState) {
        const stRx = new RegExp(`^${escapeRegex(matchedState.name)}$`, 'i');
        stateFilter.$and = [
          ...(stateFilter.$and || []),
          {
            $or: [
              { stateCode: matchedState.stateCode },
              { 'address.state': stRx },
            ],
          },
        ];
      } else {
        const stRx = new RegExp(`^${escapeRegex(stateParam)}$`, 'i');
        stateFilter.$or = [
          { stateCode: stateParam.toUpperCase() },
          { 'address.state': stRx },
        ];
      }

      const [items, count] = await Promise.all([
        Hospital.find(stateFilter)
          .select('name type address stateCode cityId isDemo doctors.doctorId doctors.specialization doctors.isActive')
          .sort({ 'address.city': 1, name: 1, _id: 1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        Hospital.countDocuments(stateFilter),
      ]);
      rows = items;
      total = count;
    } else {
      // ── General Mode ──
      mode = 'general';
      const [items, count] = await Promise.all([
        Hospital.find(baseFilter)
          .select('name type address stateCode cityId isDemo doctors.doctorId doctors.specialization doctors.isActive')
          .sort({ isDemo: 1, name: 1, _id: 1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        Hospital.countDocuments(baseFilter),
      ]);
      rows = items;
      total = count;
    }

    // Batch fetch genuine rating summaries in 1 query (zero N+1)
    const allDoctorIds = [
      ...new Set(
        rows.flatMap((r) => (r.doctors || []).map((d) => d.doctorId).filter(Boolean))
      ),
    ];
    let ratingMap = new Map();
    if (allDoctorIds.length > 0) {
      const summaries = await DoctorRatingSummary.find({ doctorId: { $in: allDoctorIds } })
        .select('doctorId ratingSum totalReviews')
        .lean();
      ratingMap = new Map(summaries.map((s) => [s.doctorId, s]));
    }

    const hospitals = rows.map((r) => serializeDiscoveryHospital(r, ratingMap, distanceLabel));

    return res.status(200).json({
      success: true,
      data: {
        location: {
          mode,
          city: matchedCityResult?.city?.name || (cityParam || null),
          state: matchedState?.name || matchedCityResult?.state?.name || (stateParam || null),
        },
        hospitals,
        pagination: {
          page,
          limit,
          total,
          hasMore: skip + hospitals.length < total,
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};

const updateHospitalLocation = async (req, res, next) => {
  try {
    const { hospitalId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(hospitalId)) {
      return res.status(404).json({ success: false, code: 404, message: 'Hospital not found.' });
    }

    const body = req.body || {};
    const forbidden = ['isDemo', 'dataSource', 'demoDatasetVersion', 'demoHospitalCode', 'adminId'];
    for (const key of forbidden) {
      if (Object.prototype.hasOwnProperty.call(body, key)) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: `Cannot modify protected field "${key}".`,
        });
      }
    }

    const hospital = await Hospital.findById(hospitalId);
    if (!hospital) {
      return res.status(404).json({ success: false, code: 404, message: 'Hospital not found.' });
    }

    if (String(hospital.adminId || '') !== String(req.user.userId)) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: You can only edit location for your own hospital.',
      });
    }

    const existingAddr =
      hospital.address && typeof hospital.address === 'object'
        ? { ...hospital.address }
        : {
            street: typeof hospital.address === 'string' ? hospital.address : '',
            locality: '',
            city: '',
            state: '',
            pincode: '',
            country: 'India',
          };

    if (typeof body.street === 'string') existingAddr.street = body.street.trim().slice(0, 200);
    if (typeof body.locality === 'string') existingAddr.locality = body.locality.trim().slice(0, 120);
    if (typeof body.city === 'string') existingAddr.city = body.city.trim().slice(0, 100);
    if (typeof body.state === 'string') existingAddr.state = body.state.trim().slice(0, 100);
    if (typeof body.pincode === 'string') {
      const pin = body.pincode.trim();
      if (pin && !/^\d{6}$/.test(pin)) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: 'PIN code must be a 6-digit Indian postal code.',
        });
      }
      existingAddr.pincode = pin;
    }

    if (typeof body.stateCode === 'string') {
      const st = findState(body.stateCode);
      if (!st) {
        return res.status(400).json({ success: false, code: 400, message: 'Invalid stateCode.' });
      }
      hospital.stateCode = st.stateCode;
      existingAddr.state = st.name;
    }

    if (typeof body.cityId === 'string') {
      const cMatch = findCity(body.cityId, hospital.stateCode || null);
      if (!cMatch) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: 'cityId does not match a valid city in the selected state.',
        });
      }
      hospital.cityId = cMatch.city.cityId;
      hospital.stateCode = cMatch.state.stateCode;
      existingAddr.city = cMatch.city.name;
      existingAddr.state = cMatch.state.name;
    }

    const hasLat = Object.prototype.hasOwnProperty.call(body, 'lat');
    const hasLng = Object.prototype.hasOwnProperty.call(body, 'lng');
    if (hasLat !== hasLng) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Both lat and lng must be provided together.',
      });
    }
    if (hasLat && hasLng) {
      if (body.lat === null && body.lng === null) {
        hospital.location = undefined;
      } else {
        const lat = Number(body.lat);
        const lng = Number(body.lng);
        if (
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
            message: 'Invalid coordinates. lat must be -90..90, lng must be -180..180, and never [0, 0].',
          });
        }
        hospital.location = { type: 'Point', coordinates: [lng, lat] };
      }
    }

    hospital.address = existingAddr;
    hospital.markModified('address');
    await hospital.save();

    return res.status(200).json({
      success: true,
      message: 'Hospital location updated successfully.',
      data: {
        id: String(hospital._id),
        address: hospital.address,
        location: hospital.location || null,
        cityId: hospital.cityId,
        stateCode: hospital.stateCode,
        isDemo: Boolean(hospital.isDemo),
      },
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  discoverHospitals,
  updateHospitalLocation,
  serializeDiscoveryHospital,
  isDemoAllowedInCurrentEnv,
};
