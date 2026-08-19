const Hospital = require('../models/Hospital');

/**
 * GET /api/hospitals
 * Returns a list of all hospitals.
 */
const getAllHospitals = async (req, res, next) => {
  try {
    const hospitals = await Hospital.find({});
    res.status(200).json({
      success: true,
      count: hospitals.length,
      data: hospitals,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/hospitals/public
 * Returns all hospitals with only patient-safe fields (no adminId).
 * Used by the Patient Panel to browse hospitals -> categories -> doctors
 * without exposing admin-ownership data.
 */
const getPublicHospitals = async (req, res, next) => {
  try {
    // Explicitly exclude adminId — this is the "public/patient" view.
    const hospitals = await Hospital.find({}).select('-adminId');

    res.status(200).json({
      success: true,
      count: hospitals.length,
      data: hospitals,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/hospitals/:id
 * Returns detail of a single hospital by ID.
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

    res.status(200).json({
      success: true,
      data: hospital,
    });
  } catch (error) {
    // Handle invalid ObjectId format
    if (error.kind === 'ObjectId') {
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

    res.status(200).json({
      success: true,
      data: hospital,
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

    res.status(200).json({
      success: true,
      count: hospitals.length,
      data: hospitals,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/hospitals/:hospitalId/doctors
 * Adds a doctor to the hospital's doctors array.
 * Body: { doctorId, name, specialization }
 */
const addDoctorToHospital = async (req, res, next) => {
  try {
    const { hospitalId } = req.params;
    const { doctorId, name, specialization } = req.body;

    if (!doctorId || !name) {
      return res.status(400).json({
        success: false,
        message: 'Doctor ID and Doctor Name are required',
        code: 400,
      });
    }

    const hospital = await Hospital.findById(hospitalId);
    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: `Hospital not found with id: ${hospitalId}`,
        code: 404,
      });
    }

    // Check if doctor is already assigned to this hospital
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
    };

    hospital.doctors.push(newDoctor);
    await hospital.save();

    res.status(201).json({
      success: true,
      message: 'Doctor successfully added to hospital',
      data: hospital,
    });
  } catch (error) {
    if (error.kind === 'ObjectId') {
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

    // Remove doctor from array
    hospital.doctors.splice(doctorIndex, 1);
    await hospital.save();

    res.status(200).json({
      success: true,
      message: 'Doctor successfully removed from hospital',
      data: hospital,
    });
  } catch (error) {
    if (error.kind === 'ObjectId') {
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
      data: hospital,
    });
  } catch (error) {
    if (error.kind === 'ObjectId') {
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
 * Body: { name, address, adminId, departments? }
 */
const createHospital = async (req, res, next) => {
  try {
    const { name, address, adminId, departments } = req.body;

    if (!name || !adminId) {
      return res.status(400).json({
        success: false,
        message: 'Hospital name and admin ID are required',
        code: 400,
      });
    }

    const hospitalData = {
      name: typeof name === 'string' ? name.trim() : name,
      adminId: typeof adminId === 'string' ? adminId.trim() : adminId,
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
      data: hospital,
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
};

