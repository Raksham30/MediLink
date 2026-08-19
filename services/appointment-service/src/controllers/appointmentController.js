const Appointment = require('../models/Appointment');

/**
 * POST /api/appointments
 * Creates a new appointment booking.
 * Body: { patientId, doctorId, hospitalId, date }
 *
 * This endpoint did not exist before — the patient booking flow had no way
 * to actually persist a booking, even though GET /doctor/:id and
 * GET /patient/:id already existed to read appointments back out.
 */
const createAppointment = async (req, res, next) => {
  try {
    const { patientId, doctorId, hospitalId, date } = req.body;

    if (!patientId || !doctorId || !hospitalId || !date) {
      return res.status(400).json({
        success: false,
        message: 'patientId, doctorId, hospitalId, and date are all required',
        code: 400,
      });
    }

    const parsedDate = new Date(date);
    if (Number.isNaN(parsedDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: 'date must be a valid date/time',
        code: 400,
      });
    }

    if (parsedDate.getTime() < Date.now()) {
      return res.status(400).json({
        success: false,
        message: 'Appointment date must be in the future',
        code: 400,
      });
    }

    const appointment = await Appointment.create({
      patientId,
      doctorId,
      hospitalId,
      date: parsedDate,
      status: 'scheduled',
    });

    res.status(201).json({
      success: true,
      message: 'Appointment booked successfully',
      data: appointment,
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      return res.status(400).json({
        success: false,
        message: error.message,
        code: 400,
      });
    }
    next(error);
  }
};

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
  createAppointment,
  getAppointmentsByDoctor,
  getAppointmentsByPatient,
};
