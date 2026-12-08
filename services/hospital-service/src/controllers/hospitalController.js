const mongoose = require('mongoose');
const Hospital = require('../models/Hospital');
const {
  DEFAULT_CONSULTATION_FEE_PAISE,
  validateFeePaise,
  resolveConsultationFee,
  findCategoryOnHospital,
  syncCategoriesAndDepartments,
  formatHospitalWithPricing,
} = require('../utils/pricing');
const { attachDoctorRatingSummaries } = require('../utils/doctorRatings');

/**
 * Helper to verify that an authenticated admin owns the target hospital
 * (when hospital.adminId is set).
 */
const assertAdminOwnsHospital = (hospital, user) => {
  if (!user || user.role !== 'admin') {
    return {
      ok: false,
      status: 403,
      message: 'Forbidden: Admin privileges required.',
    };
  }
  if (hospital.adminId && String(hospital.adminId) !== String(user.userId)) {
    return {
      ok: false,
      status: 403,
      message: 'Forbidden: You are not authorized to modify pricing for this hospital.',
    };
  }
  return { ok: true };
};

/**
 * GET /api/hospitals
 * Returns a list of all hospitals with dynamically resolved consultation pricing.
 */
const getAllHospitals = async (req, res, next) => {
  try {
    const hospitals = await Hospital.find({});
    const formatted = hospitals.map(formatHospitalWithPricing);
    await attachDoctorRatingSummaries(formatted);
    res.status(200).json({
      success: true,
      count: formatted.length,
      data: formatted,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/hospitals/public
 * Returns all hospitals with only patient-safe fields (no adminId)
 * and dynamically resolved consultation fees.
 */
const getPublicHospitals = async (req, res, next) => {
  try {
    const sortParam =
      typeof req.query.sort === 'string' ? req.query.sort.trim().toLowerCase() : '';
    const sortByRating = sortParam === 'highest_rated' || sortParam === 'rating';

    // Explicitly exclude adminId — this is the "public/patient" view.
    const isProd = (process.env.NODE_ENV || 'development').toLowerCase() === 'production';
    const filter = { isActive: { $ne: false }, isArchived: { $ne: true } };
    if (isProd && process.env.DEMO_DATASET_ENABLED !== 'true') {
      filter.isDemo = { $ne: true };
    }
    const hospitals = await Hospital.find(filter).select('-adminId');
    const formatted = hospitals.map((h) => {
      const obj = formatHospitalWithPricing(h);
      delete obj.adminId;
      if (obj.address && typeof obj.address === 'object') {
        obj.structuredAddress = obj.address;
        obj.address = [obj.address.locality, obj.address.city, obj.address.state]
          .filter(Boolean)
          .join(', ');
      }
      return obj;
    });

    await attachDoctorRatingSummaries(formatted, { sortByRating });

    res.status(200).json({
      success: true,
      count: formatted.length,
      data: formatted,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/hospitals/:id
 * Returns detail of a single hospital by ID with dynamically resolved pricing.
 */
const getHospitalById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const hospital = await Hospital.findById(id);

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: `Hospital not found with id: ${id}`,
        code: 404,
      });
    }

    const formatted = formatHospitalWithPricing(hospital);
    if (formatted.address && typeof formatted.address === 'object') {
      formatted.structuredAddress = formatted.address;
      formatted.address = [
        formatted.address.locality,
        formatted.address.city,
        formatted.address.state,
      ]
        .filter(Boolean)
        .join(', ');
    }
    await attachDoctorRatingSummaries(formatted);

    res.status(200).json({
      success: true,
      data: formatted,
    });
  } catch (error) {
    if (error.kind === 'ObjectId' || error.name === 'CastError') {
      return res.status(400).json({
        success: false,
        message: 'Invalid hospital ID format',
        code: 400,
      });
    }
    next(error);
  }
};

/**
 * GET /api/hospitals/by-doctor/:doctorId
 * Returns the hospital that contains the specified doctorId in its doctors array.
 */
const getHospitalByDoctorId = async (req, res, next) => {
  try {
    const { doctorId } = req.params;

    const hospital = await Hospital.findOne({ 'doctors.doctorId': doctorId });

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: `No hospital found containing doctor ID: ${doctorId}`,
        code: 404,
      });
    }

    const formatted = formatHospitalWithPricing(hospital);
    if (formatted.address && typeof formatted.address === 'object') {
      formatted.structuredAddress = formatted.address;
      formatted.address = [
        formatted.address.locality,
        formatted.address.city,
        formatted.address.state,
      ]
        .filter(Boolean)
        .join(', ');
    }
    await attachDoctorRatingSummaries(formatted);

    res.status(200).json({
      success: true,
      data: formatted,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/hospitals/by-admin/:adminId
 * Returns a list of hospitals owned by the specified adminId.
 */
const getHospitalsByAdminId = async (req, res, next) => {
  try {
    const { adminId } = req.params;

    if (!adminId) {
      return res.status(400).json({
        success: false,
        message: 'Admin ID is required',
        code: 400,
      });
    }

    const hospitals = await Hospital.find({ adminId });
    const formatted = hospitals.map(formatHospitalWithPricing);
    await attachDoctorRatingSummaries(formatted);

    res.status(200).json({
      success: true,
      count: formatted.length,
      data: formatted,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/hospitals/:hospitalId/doctors
 * Adds a doctor to the hospital's doctors array.
 * Body: { doctorId, name, specialization, consultationFee? }
 */
const addDoctorToHospital = async (req, res, next) => {
  try {
    const { hospitalId } = req.params;
    const { doctorId, name, specialization, consultationFee } = req.body;

    if (!doctorId || !name) {
      return res.status(400).json({
        success: false,
        message: 'Doctor ID and Doctor Name are required',
        code: 400,
      });
    }

    let resolvedFee = null;
    if (consultationFee !== undefined) {
      const feeValidation = validateFeePaise(consultationFee, { allowNull: true });
      if (!feeValidation.valid) {
        return res.status(400).json({
          success: false,
          message: feeValidation.message,
          code: 400,
        });
      }
      resolvedFee = feeValidation.value;
    }

    const hospital = await Hospital.findById(hospitalId);
    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: `Hospital not found with id: ${hospitalId}`,
        code: 404,
      });
    }

    const ownership = assertAdminOwnsHospital(hospital, req.user);
    if (!ownership.ok) {
      return res.status(ownership.status).json({
        success: false,
        message: ownership.message,
        code: ownership.status,
      });
    }

    const doctorExists = hospital.doctors.some((d) => d.doctorId === doctorId.toString());
    if (doctorExists) {
      return res.status(409).json({
        success: false,
        message: 'Doctor is already assigned to this hospital',
        code: 409,
      });
    }

    const newDoctor = {
      doctorId: doctorId.toString(),
      name: name.trim(),
      specialization: (specialization && specialization.trim()) || 'General Medicine',
      consultationFee: resolvedFee,
    };

    hospital.doctors.push(newDoctor);
    await hospital.save();

    res.status(201).json({
      success: true,
      message: 'Doctor successfully added to hospital',
      data: formatHospitalWithPricing(hospital),
    });
  } catch (error) {
    if (error.kind === 'ObjectId' || error.name === 'CastError') {
      return res.status(400).json({
        success: false,
        message: 'Invalid hospital ID format',
        code: 400,
      });
    }
    next(error);
  }
};

/**
 * DELETE /api/hospitals/:hospitalId/doctors/:doctorId
 * Removes a doctor from the hospital's doctors array (does not delete Auth account).
 */
const removeDoctorFromHospital = async (req, res, next) => {
  try {
    const { hospitalId, doctorId } = req.params;

    const hospital = await Hospital.findById(hospitalId);
    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: `Hospital not found with id: ${hospitalId}`,
        code: 404,
      });
    }

    const ownership = assertAdminOwnsHospital(hospital, req.user);
    if (!ownership.ok) {
      return res.status(ownership.status).json({
        success: false,
        message: ownership.message,
        code: ownership.status,
      });
    }

    const doctorIndex = hospital.doctors.findIndex(
      (d) => d.doctorId === doctorId.toString()
    );

    if (doctorIndex === -1) {
      return res.status(404).json({
        success: false,
        message: `Doctor ID ${doctorId} not found in this hospital`,
        code: 404,
      });
    }

    hospital.doctors.splice(doctorIndex, 1);
    await hospital.save();

    res.status(200).json({
      success: true,
      message: 'Doctor successfully removed from hospital',
      data: formatHospitalWithPricing(hospital),
    });
  } catch (error) {
    if (error.kind === 'ObjectId' || error.name === 'CastError') {
      return res.status(400).json({
        success: false,
        message: 'Invalid hospital ID format',
        code: 400,
      });
    }
    next(error);
  }
};

/**
 * PATCH /api/hospitals/:id/admin
 * Updates the adminId of a hospital. Used for admin reassignment.
 * Body: { adminId }
 */
const updateHospitalAdmin = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { adminId } = req.body;

    if (!adminId) {
      return res.status(400).json({
        success: false,
        message: 'adminId is required in request body',
        code: 400,
      });
    }

    const hospital = await Hospital.findByIdAndUpdate(
      id,
      { $set: { adminId } },
      { new: true }
    );

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: `Hospital not found with id: ${id}`,
        code: 404,
      });
    }

    res.status(200).json({
      success: true,
      message: 'Hospital adminId updated successfully',
      data: formatHospitalWithPricing(hospital),
    });
  } catch (error) {
    if (error.kind === 'ObjectId' || error.name === 'CastError') {
      return res.status(400).json({
        success: false,
        message: 'Invalid hospital ID format',
        code: 400,
      });
    }
    next(error);
  }
};

/**
 * POST /api/hospitals
 * Creates a new hospital document.
 * Body: { name, address, adminId, departments?, defaultFee? }
 */
const createHospital = async (req, res, next) => {
  try {
    const { name, address, adminId, departments, defaultFee } = req.body;

    if (!name || !adminId) {
      return res.status(400).json({
        success: false,
        message: 'Hospital name and admin ID are required',
        code: 400,
      });
    }

    let resolvedDefaultFee = DEFAULT_CONSULTATION_FEE_PAISE;
    if (defaultFee !== undefined) {
      const feeValidation = validateFeePaise(defaultFee, { allowNull: false });
      if (!feeValidation.valid) {
        return res.status(400).json({
          success: false,
          message: feeValidation.message,
          code: 400,
        });
      }
      resolvedDefaultFee = feeValidation.value;
    }

    const hospitalData = {
      name: typeof name === 'string' ? name.trim() : name,
      adminId: typeof adminId === 'string' ? adminId.trim() : adminId,
      defaultFee: resolvedDefaultFee,
    };

    if (address !== undefined && address !== null) {
      hospitalData.address = typeof address === 'string' ? address.trim() : address;
    }

    if (departments && Array.isArray(departments) && departments.length > 0) {
      hospitalData.departments = departments;
    }

    const hospital = await Hospital.create(hospitalData);

    res.status(201).json({
      success: true,
      message: 'Hospital created successfully',
      data: formatHospitalWithPricing(hospital),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/hospitals/:hospitalId/pricing
 * Admin-only: updates the hospital's default consultation fee (in integer paise).
 * Body: { defaultFee }
 */
const updateHospitalPricing = async (req, res, next) => {
  try {
    const { hospitalId } = req.params;
    const { defaultFee } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(hospitalId)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid hospital ID format',
      });
    }

    const feeValidation = validateFeePaise(defaultFee, { allowNull: false });
    if (!feeValidation.valid) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: feeValidation.message,
      });
    }

    const hospital = await Hospital.findById(hospitalId);
    if (!hospital) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: `Hospital not found with id: ${hospitalId}`,
      });
    }

    const authCheck = assertAdminOwnsHospital(hospital, req.user);
    if (!authCheck.ok) {
      return res.status(authCheck.status).json({
        success: false,
        code: authCheck.status,
        message: authCheck.message,
      });
    }

    hospital.defaultFee = feeValidation.value;
    await hospital.save();

    res.status(200).json({
      success: true,
      message: 'Hospital default consultation fee updated successfully',
      data: formatHospitalWithPricing(hospital),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/hospitals/:hospitalId/categories/:categoryId/pricing
 * Admin-only: sets or resets (null) a category's consultation fee override (in integer paise).
 * Body: { defaultFee } (integer paise or null)
 */
const updateCategoryPricing = async (req, res, next) => {
  try {
    const { hospitalId, categoryId } = req.params;
    const { defaultFee } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(hospitalId)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid hospital ID format',
      });
    }

    const feeValidation = validateFeePaise(defaultFee, { allowNull: true });
    if (!feeValidation.valid) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: feeValidation.message,
      });
    }

    const hospital = await Hospital.findById(hospitalId);
    if (!hospital) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: `Hospital not found with id: ${hospitalId}`,
      });
    }

    const authCheck = assertAdminOwnsHospital(hospital, req.user);
    if (!authCheck.ok) {
      return res.status(authCheck.status).json({
        success: false,
        code: authCheck.status,
        message: authCheck.message,
      });
    }

    syncCategoriesAndDepartments(hospital);

    const matchedCategory = findCategoryOnHospital(hospital, categoryId);
    if (!matchedCategory) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: `Category "${categoryId}" not found in this hospital`,
      });
    }

    const catIndex = hospital.categories.findIndex(
      (c) =>
        (matchedCategory._id && String(c._id) === String(matchedCategory._id)) ||
        c.name.toLowerCase() === matchedCategory.name.toLowerCase()
    );

    if (catIndex === -1) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: `Category "${categoryId}" not found in this hospital`,
      });
    }

    hospital.categories[catIndex].defaultFee = feeValidation.value;
    await hospital.save();

    const formatted = formatHospitalWithPricing(hospital);
    const updatedCategory = formatted.categories.find(
      (c) => c.name.toLowerCase() === matchedCategory.name.toLowerCase()
    );

    res.status(200).json({
      success: true,
      message:
        feeValidation.value === null
          ? 'Category fee reset to inherit hospital default'
          : 'Category consultation fee updated successfully',
      data: formatted,
      category: updatedCategory,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/hospitals/:hospitalId/categories/:categoryId/doctors/:doctorId/pricing
 * PATCH /api/hospitals/:hospitalId/doctors/:doctorId/pricing
 * Admin-only: sets or resets (null) a doctor's consultation fee override (in integer paise).
 * Body: { consultationFee } (integer paise or null)
 */
const updateDoctorPricing = async (req, res, next) => {
  try {
    const { hospitalId, categoryId, doctorId } = req.params;
    const { consultationFee } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(hospitalId)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid hospital ID format',
      });
    }

    const feeValidation = validateFeePaise(consultationFee, { allowNull: true });
    if (!feeValidation.valid) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: feeValidation.message,
      });
    }

    const hospital = await Hospital.findById(hospitalId);
    if (!hospital) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: `Hospital not found with id: ${hospitalId}`,
      });
    }

    const authCheck = assertAdminOwnsHospital(hospital, req.user);
    if (!authCheck.ok) {
      return res.status(authCheck.status).json({
        success: false,
        code: authCheck.status,
        message: authCheck.message,
      });
    }

    syncCategoriesAndDepartments(hospital);

    const doctor = hospital.doctors.find((d) => d.doctorId === String(doctorId));
    if (!doctor) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: `Doctor ID "${doctorId}" not found in this hospital`,
      });
    }

    if (categoryId) {
      const category = findCategoryOnHospital(hospital, categoryId);
      if (!category) {
        return res.status(404).json({
          success: false,
          code: 404,
          message: `Category "${categoryId}" not found in this hospital`,
        });
      }

      const doctorSpec = (doctor.specialization || 'General Medicine').trim().toLowerCase();
      if (doctorSpec !== category.name.trim().toLowerCase()) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: `Doctor "${doctor.name}" belongs to "${doctor.specialization}", not "${category.name}"`,
        });
      }
    }

    doctor.consultationFee = feeValidation.value;
    await hospital.save();

    const formatted = formatHospitalWithPricing(hospital);
    const updatedDoctor = formatted.doctors.find((d) => d.doctorId === String(doctorId));

    res.status(200).json({
      success: true,
      message:
        feeValidation.value === null
          ? 'Doctor fee reset to inherit category/hospital fee'
          : 'Doctor consultation fee updated successfully',
      data: formatted,
      doctor: updatedDoctor,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/hospitals/:hospitalId/categories/:categoryId/doctors/:doctorId/pricing
 * GET /api/hospitals/:hospitalId/doctors/:doctorId/pricing
 * Dynamically resolves the effective consultation fee for a doctor at a hospital.
 */
const getDoctorPricing = async (req, res, next) => {
  try {
    const { hospitalId, categoryId, doctorId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(hospitalId)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid hospital ID format',
      });
    }

    const hospital = await Hospital.findById(hospitalId).select('-adminId');
    if (!hospital) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: `Hospital not found with id: ${hospitalId}`,
      });
    }

    const doctor = hospital.doctors.find((d) => d.doctorId === String(doctorId));
    if (!doctor) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: `Doctor ID "${doctorId}" not found in this hospital`,
      });
    }

    const targetCategoryIdentifier = categoryId || doctor.specialization || 'General Medicine';
    const category = findCategoryOnHospital(hospital, targetCategoryIdentifier);

    if (categoryId && !category) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: `Category "${categoryId}" not found in this hospital`,
      });
    }

    if (categoryId && category) {
      const doctorSpec = (doctor.specialization || 'General Medicine').trim().toLowerCase();
      if (doctorSpec !== category.name.trim().toLowerCase()) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: `Doctor "${doctor.name}" belongs to "${doctor.specialization}", not "${category.name}"`,
        });
      }
    }

    const resolved = resolveConsultationFee(hospital, category, doctor);

    res.status(200).json({
      success: true,
      data: {
        hospitalId: hospital._id.toString(),
        hospitalName: hospital.name,
        isDemo: Boolean(hospital.isDemo),
        categoryId: category?._id ? category._id.toString() : (category?.name || doctor.specialization),
        categoryName: category?.name || doctor.specialization || 'General Medicine',
        doctorId: doctor.doctorId,
        doctorName: doctor.name,
        specialization: doctor.specialization,
        amount: resolved.amount,
        currency: resolved.currency,
        feeSource: resolved.feeSource,
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAllHospitals,
  getPublicHospitals,
  getHospitalById,
  getHospitalByDoctorId,
  getHospitalsByAdminId,
  addDoctorToHospital,
  removeDoctorFromHospital,
  updateHospitalAdmin,
  createHospital,
  updateHospitalPricing,
  updateCategoryPricing,
  updateDoctorPricing,
  getDoctorPricing,
};
