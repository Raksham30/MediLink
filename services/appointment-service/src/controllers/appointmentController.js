const Appointment = require('../models/Appointment');

/**
 * GET /api/appointments/doctor/:doctorId
 * Returns list of appointments for a given doctor.
 */
const getAppointmentsByDoctor = async (req, res, next) => {
  try {
    const { doctorId } = req.params;

    const appointments = await Appointment.find({ doctorId }).sort({ date: -1 });

    res.status(200).json({
      success: true,
      count: appointments.length,
      data: appointments,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/appointments/patient/:patientId
 * Returns list of appointments for a given patient.
 */
const getAppointmentsByPatient = async (req, res, next) => {
  try {
    const { patientId } = req.params;

    const appointments = await Appointment.find({ patientId }).sort({ date: -1 });

    res.status(200).json({
      success: true,
      count: appointments.length,
      data: appointments,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAppointmentsByDoctor,
  getAppointmentsByPatient,
};
