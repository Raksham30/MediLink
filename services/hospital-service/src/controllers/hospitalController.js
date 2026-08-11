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

module.exports = {
  getAllHospitals,
  getHospitalById,
  getHospitalByDoctorId,
};
