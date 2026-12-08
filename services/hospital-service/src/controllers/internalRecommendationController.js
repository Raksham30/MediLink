const mongoose = require('mongoose');
const Hospital = require('../models/Hospital');
const DoctorRatingSummary = require('../models/DoctorRatingSummary');
const DoctorProfile = require('../models/DoctorProfile');
const { findState, findCity, haversineKm } = require('../utils/locationReference');
const { resolveConsultationFee } = require('../utils/pricing');

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const isDemoAllowedInCurrentEnv = () => {
  const isProd = (process.env.NODE_ENV || 'development').toLowerCase() === 'production';
  if (!isProd) return true;
  return process.env.DEMO_DATASET_ENABLED === 'true';
};

/**
 * GET /internal/doctors/categories
 * Returns active categories across active public hospitals.
 */
const getInternalCategories = async (req, res, next) => {
  try {
    const baseFilter = {
      isActive: { $ne: false },
      isArchived: { $ne: true },
    };
    if (!isDemoAllowedInCurrentEnv()) {
      baseFilter.isDemo = { $ne: true };
    }

    const hospitals = await Hospital.find(baseFilter)
      .select('categories departments doctors.specialization doctors.isActive')
      .lean();

    const categoryMap = new Map();
    for (const h of hospitals) {
      for (const cat of h.categories || []) {
        if (!cat?.name) continue;
        const key = cat.name.trim().toLowerCase();
        if (!categoryMap.has(key)) {
          categoryMap.set(key, {
            name: cat.name.trim(),
            categoryIds: [],
          });
        }
        if (cat._id && categoryMap.get(key).categoryIds.length < 25) {
          categoryMap.get(key).categoryIds.push(String(cat._id));
        }
      }
      for (const d of h.doctors || []) {
        if (d.isActive === false || !d.specialization) continue;
        const key = d.specialization.trim().toLowerCase();
        if (!categoryMap.has(key)) {
          categoryMap.set(key, {
            name: d.specialization.trim(),
            categoryIds: [],
          });
        }
      }
    }

    return res.status(200).json({
      success: true,
      categories: Array.from(categoryMap.values()),
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /internal/doctors/recommendation-candidates
 * Body: { categoryIds?: string[], specializations?: string[], location?: { mode, cityId, stateCode, city, state, lat, lng }, limit?: number }
 */
const getRecommendationCandidates = async (req, res, next) => {
  try {
    const {
      categoryIds = [],
      specializations = [],
      location = {},
      limit: rawLimit = 30,
    } = req.body || {};

    const limit = Math.min(50, Math.max(1, Number.parseInt(rawLimit, 10) || 30));
    const requestedCategoryIds = new Set(
      (Array.isArray(categoryIds) ? categoryIds : []).map((id) => String(id).trim()).filter(Boolean)
    );
    const requestedSpecsLower = new Set(
      (Array.isArray(specializations) ? specializations : [])
        .map((s) => String(s).trim().toLowerCase())
        .filter(Boolean)
    );

    if (requestedCategoryIds.size === 0 && requestedSpecsLower.size === 0) {
      return res.status(200).json({
        success: true,
        candidates: [],
        globalRatingPrior: { globalAvg: null, totalGenuineReviews: 0 },
        distanceMode: null,
      });
    }

    const baseFilter = {
      isActive: { $ne: false },
      isArchived: { $ne: true },
    };
    if (!isDemoAllowedInCurrentEnv()) {
      baseFilter.isDemo = { $ne: true };
    }

    const locMode = typeof location?.mode === 'string' ? location.mode.toLowerCase() : '';
    const hasCoords =
      Number.isFinite(Number(location?.lat)) &&
      Number.isFinite(Number(location?.lng)) &&
      !(Number(location.lat) === 0 && Number(location.lng) === 0);

    let hospitals = [];
    let distanceMode = null;

    if ((locMode === 'gps' || hasCoords) && hasCoords) {
      const lat = Number(location.lat);
      const lng = Number(location.lng);
      if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: 'Invalid coordinates.',
        });
      }
      distanceMode = 'gps';
      const maxDistanceMeters = Number(process.env.GPS_MAX_DISTANCE_METERS || 50000);

      hospitals = await Hospital.aggregate([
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
        { $limit: 50 },
      ]);
    } else if (locMode === 'city' || location?.cityId || location?.city) {
      distanceMode = 'city_centre';
      const cityQuery = location.city || location.cityId;
      const matchedCityResult = cityQuery ? findCity(String(cityQuery), location.stateCode || null) : null;
      const cityFilter = { ...baseFilter };

      if (matchedCityResult) {
        const cNameRx = new RegExp(`^${escapeRegex(matchedCityResult.city.name)}$`, 'i');
        cityFilter.$or = [
          { cityId: matchedCityResult.city.cityId },
          { 'address.city': cNameRx },
        ];
      } else if (location.cityId) {
        cityFilter.cityId = String(location.cityId).trim();
      } else if (location.city) {
        cityFilter['address.city'] = new RegExp(`^${escapeRegex(String(location.city).trim())}$`, 'i');
      }

      const cityDocs = await Hospital.find(cityFilter).limit(50).lean();
      const refCity = matchedCityResult?.city || null;
      hospitals = cityDocs.map((h) => {
        const coords = h.location?.coordinates;
        if (
          refCity &&
          typeof refCity.lat === 'number' &&
          typeof refCity.lng === 'number' &&
          Array.isArray(coords) &&
          coords.length === 2
        ) {
          const distKm = haversineKm(refCity.lat, refCity.lng, coords[1], coords[0]);
          return { ...h, distanceMeters: distKm * 1000 };
        }
        return { ...h, distanceMeters: null };
      });
    } else if (locMode === 'state' || location?.stateCode || location?.state) {
      const stateQuery = location.stateCode || location.state;
      const matchedState = stateQuery ? findState(String(stateQuery)) : null;
      const stateFilter = { ...baseFilter };

      if (matchedState) {
        const stRx = new RegExp(`^${escapeRegex(matchedState.name)}$`, 'i');
        stateFilter.$or = [
          { stateCode: matchedState.stateCode },
          { 'address.state': stRx },
        ];
      } else {
        const stRx = new RegExp(`^${escapeRegex(String(stateQuery).trim())}$`, 'i');
        stateFilter.$or = [
          { stateCode: String(stateQuery).trim().toUpperCase() },
          { 'address.state': stRx },
        ];
      }

      hospitals = await Hospital.find(stateFilter).limit(50).lean();
    } else {
      hospitals = await Hospital.find(baseFilter).limit(50).lean();
    }

    // Filter active doctors matching requested categories or specializations
    const rawMatches = [];
    for (const h of hospitals) {
      const catById = new Map((h.categories || []).map((c) => [String(c._id), c]));
      const catByNameLower = new Map(
        (h.categories || []).map((c) => [String(c.name || '').trim().toLowerCase(), c])
      );

      for (const doc of h.doctors || []) {
        if (doc.isActive === false) continue;
        const specName = String(doc.specialization || '').trim();
        const specLower = specName.toLowerCase();
        const matchedCategory = catByNameLower.get(specLower) || null;
        const catIdStr = matchedCategory?._id ? String(matchedCategory._id) : null;

        const matchesCategoryId = catIdStr && requestedCategoryIds.has(catIdStr);
        const matchesSpecName = requestedSpecsLower.has(specLower);

        if (!matchesCategoryId && !matchesSpecName) continue;

        const feeObj = resolveConsultationFee(h, matchedCategory, doc);
        const hasDist = typeof h.distanceMeters === 'number' && Number.isFinite(h.distanceMeters);

        rawMatches.push({
          doctorId: doc.doctorId,
          hospitalId: String(h._id),
          hospitalName: h.name,
          categoryId: catIdStr,
          rawName: doc.name,
          specialization: specName,
          experienceYears: typeof doc.experienceYears === 'number' ? doc.experienceYears : null,
          fee: feeObj,
          distanceKm: hasDist ? Math.round((h.distanceMeters / 1000) * 100) / 100 : null,
          distanceMode: hasDist ? distanceMode : null,
          isDemo: Boolean(h.isDemo || doc.isDemo),
          demoRating: doc.isDemoRating && typeof doc.demoRating === 'number' ? doc.demoRating : null,
          isDemoRating: Boolean(doc.isDemoRating),
        });
      }
    }

    // Deduplicate by doctorId + hospitalId and cap shortlist
    const uniqueCandidates = [];
    const seenKeys = new Set();
    for (const c of rawMatches) {
      const key = `${c.hospitalId}:${c.doctorId}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      uniqueCandidates.push(c);
      if (uniqueCandidates.length >= limit) break;
    }

    const doctorIds = [...new Set(uniqueCandidates.map((c) => c.doctorId))];

    const [ratingSummaries, doctorProfiles, globalAgg] = await Promise.all([
      doctorIds.length > 0
        ? DoctorRatingSummary.find({ doctorId: { $in: doctorIds } })
            .select('doctorId ratingSum totalReviews averageRating')
            .lean()
        : [],
      doctorIds.length > 0
        ? DoctorProfile.find({ doctorId: { $in: doctorIds } })
            .select('doctorId professionalName photoUrl experienceYears')
            .lean()
        : [],
      DoctorRatingSummary.aggregate([
        { $match: { totalReviews: { $gt: 0 } } },
        {
          $group: {
            _id: null,
            totalSum: { $sum: '$ratingSum' },
            totalCount: { $sum: '$totalReviews' },
          },
        },
      ]),
    ]);

    const ratingMap = new Map(ratingSummaries.map((r) => [r.doctorId, r]));
    const profileMap = new Map(doctorProfiles.map((p) => [p.doctorId, p]));

    const globalStats = globalAgg[0];
    const globalAvg =
      globalStats && globalStats.totalCount > 0
        ? Math.round((globalStats.totalSum / globalStats.totalCount) * 100) / 100
        : null;

    const candidates = uniqueCandidates.map((c) => {
      const ratingSummary = ratingMap.get(c.doctorId);
      const profile = profileMap.get(c.doctorId);

      const hasGenuine = Boolean(ratingSummary && ratingSummary.totalReviews > 0);
      const experienceYears =
        typeof profile?.experienceYears === 'number'
          ? profile.experienceYears
          : c.experienceYears;

      return {
        doctorId: c.doctorId,
        hospitalId: c.hospitalId,
        hospitalName: c.hospitalName,
        categoryId: c.categoryId,
        name: (profile?.professionalName && profile.professionalName.trim()) || c.rawName,
        specialization: c.specialization,
        experienceYears,
        rating: hasGenuine ? ratingSummary.averageRating : null,
        reviewCount: hasGenuine ? ratingSummary.totalReviews : 0,
        isGenuineRating: hasGenuine,
        demoRating: c.demoRating,
        isDemoRating: c.isDemoRating,
        isDemo: c.isDemo,
        distanceKm: c.distanceKm,
        distanceMode: c.distanceMode,
        photoUrl: (profile?.photoUrl && profile.photoUrl.trim()) || null,
        fee: c.fee,
      };
    });

    return res.status(200).json({
      success: true,
      candidates,
      globalRatingPrior: {
        globalAvg,
        totalGenuineReviews: globalStats?.totalCount || 0,
      },
      distanceMode,
    });
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  getInternalCategories,
  getRecommendationCandidates,
};
