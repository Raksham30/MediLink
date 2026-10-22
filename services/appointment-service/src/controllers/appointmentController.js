const Appointment = require('../models/Appointment');
const SlotHold = require('../models/SlotHold');

/**
 * POST /api/appointments
 * Creates a new appointment booking.
 * Body: { patientId, doctorId, hospitalId, date, holdId? }
 *
 * Implements strict backend validation:
 * 1. Validates all required booking fields and future date.
 * 2. If holdId is provided:
 *    - Validates hold belongs to this patient and matches doctor & date.
 *    - Validates hold has NOT expired (5-minute window).
 *    - Ensures an expired hold cannot be used to book.
 * 3. Prevents booking slots that are already booked (status !== 'cancelled').
 * 4. Prevents booking slots currently held by another patient.
 * 5. Uses MongoDB partial unique index on { doctorId, date } to prevent
 *    concurrent duplicate bookings.
 * 6. Marks hold as 'confirmed' upon successful booking.
 */
const createAppointment = async (req, res, next) => {
  try {
    const {
      patientId,
      doctorId,
      hospitalId,
      date,
      holdId,
      patientName,
      issueDescription,
    } = req.body;

    if (!patientId || !doctorId || !hospitalId || !date) {
      return res.status(400).json({
        success: false,
        message: 'patientId, doctorId, hospitalId, and date are all required',
        code: 400,
      });
    }

    // Validate patient name if provided (cannot be empty or whitespace only)
    if (typeof patientName === 'string' && !patientName.trim()) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Patient name is required and cannot be empty or whitespace.',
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

    const now = new Date();
    if (parsedDate.getTime() <= now.getTime()) {
      return res.status(400).json({
        success: false,
        message: 'Appointment date must be in the future',
        code: 400,
      });
    }

    // ── Hold Validation ──────────────────────────────────────────
    let hold = null;
    if (holdId) {
      hold = await SlotHold.findById(holdId);

      if (!hold) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: 'Slot hold record not found. Please select an available slot first.',
        });
      }

      if (hold.patientId !== patientId) {
        return res.status(403).json({
          success: false,
          code: 403,
          message: 'This slot hold does not belong to you.',
        });
      }

      // Check if hold has expired (10-minute hold window)
      if (hold.status !== 'held' || hold.expiresAt.getTime() <= now.getTime()) {
        if (hold.status === 'held') {
          hold.status = 'expired';
          await hold.save();
        }

        return res.status(410).json({
          success: false,
          code: 410,
          message: 'Your 10-minute slot hold has expired. The slot has been released. Please select a slot again to book.',
        });
      }

      // Verify slot parameters match hold
      if (
        hold.doctorId !== doctorId ||
        new Date(hold.date).getTime() !== parsedDate.getTime()
      ) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: 'Booking details do not match the held slot parameters.',
        });
      }
    } else {
      // If no holdId passed directly, ensure no other patient actively holds this slot
      const otherPatientHold = await SlotHold.findOne({
        doctorId,
        date: parsedDate,
        status: 'held',
        expiresAt: { $gt: now },
      });

      if (otherPatientHold && otherPatientHold.patientId !== patientId) {
        return res.status(409).json({
          success: false,
          code: 409,
          message: 'This slot is currently held by another patient. Please choose another slot.',
        });
      }
    }

    // ── Check Existing Bookings ──────────────────────────────────
    const existingAppointment = await Appointment.findOne({
      doctorId,
      date: parsedDate,
      status: { $ne: 'cancelled' },
    });

    if (existingAppointment) {
      return res.status(409).json({
        success: false,
        code: 409,
        message: 'This appointment slot has already been booked and is unavailable.',
      });
    }

    // Determine final patient name: entered name, or hold's name, or default to patientId
    const resolvedPatientName =
      (patientName && patientName.trim()) ||
      (hold && hold.patientName && hold.patientName.trim()) ||
      patientId;

    const resolvedIssueDescription =
      (typeof issueDescription === 'string' && issueDescription.trim()) ||
      (hold && hold.issueDescription && hold.issueDescription.trim()) ||
      '';

    // ── Create Confirmed Appointment ─────────────────────────────
    let appointment;
    try {
      appointment = await Appointment.create({
        patientId,
        patientName: resolvedPatientName,
        issueDescription: resolvedIssueDescription,
        doctorId,
        hospitalId,
        date: parsedDate,
        status: 'scheduled',
        paymentStatus: 'pending', // Separate payment status: unpaid/pending until payment gateway verifies
      });
    } catch (insertError) {
      // Code 11000 = duplicate key on partial unique index { doctorId: 1, date: 1 }
      if (insertError.code === 11000) {
        return res.status(409).json({
          success: false,
          code: 409,
          message: 'This slot was simultaneously booked by another patient.',
        });
      }
      throw insertError;
    }

    // If booking was backed by a hold, transition hold to 'confirmed'
    if (holdId) {
      await SlotHold.findByIdAndUpdate(holdId, {
        $set: {
          status: 'confirmed',
          patientName: resolvedPatientName,
          issueDescription: resolvedIssueDescription,
        },
      });
    }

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
