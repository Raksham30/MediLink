const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const SlotHold = require('../models/SlotHold');
const notificationService = require('../services/notificationService');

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

    // ── Notification Integration (Member 3) ─────────────────────
    // Dispatch booking confirmation to Patient and alert to Doctor.
    // Delivery failures are isolated and never reverse a successfully persisted booking.
    try {
      await notificationService.sendBookingNotifications({ appointment });
    } catch (notifErr) {
      console.error('[Notification] Failed to dispatch booking notifications:', notifErr.message);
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
 * Automatically purges cancelled appointments after 7 days.
 * Only appointments with status === 'cancelled' whose cancellation date is
 * older than 7 days are removed; all scheduled/completed appointments are kept intact.
 */
const purgeOldCancelledAppointments = async () => {
  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const deleteFilter = {
      status: 'cancelled',
      $or: [
        { cancelledAt: { $lt: sevenDaysAgo } },
        { cancelledAt: null, updatedAt: { $lt: sevenDaysAgo } },
        { cancelledAt: { $exists: false }, updatedAt: { $lt: sevenDaysAgo } },
      ],
    };
    await Appointment.deleteMany(deleteFilter);
  } catch (err) {
    console.error('[Cleanup] Error purging old cancelled appointments:', err.message);
  }
};

/**
 * GET /api/appointments/doctor/:doctorId
 * Returns list of appointments for a given doctor.
 * Excludes cancelled appointments older than 7 days and triggers purge.
 */
const getAppointmentsByDoctor = async (req, res, next) => {
  try {
    const { doctorId } = req.params;
    await purgeOldCancelledAppointments();

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const appointments = await Appointment.find({
      doctorId,
      $nor: [
        {
          status: 'cancelled',
          $or: [
            { cancelledAt: { $lt: sevenDaysAgo } },
            { cancelledAt: null, updatedAt: { $lt: sevenDaysAgo } },
            { cancelledAt: { $exists: false }, updatedAt: { $lt: sevenDaysAgo } },
          ],
        },
      ],
    }).sort({ date: -1 });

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
 * Excludes cancelled appointments older than 7 days and triggers purge.
 */
const getAppointmentsByPatient = async (req, res, next) => {
  try {
    const { patientId } = req.params;
    await purgeOldCancelledAppointments();

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const appointments = await Appointment.find({
      patientId,
      $nor: [
        {
          status: 'cancelled',
          $or: [
            { cancelledAt: { $lt: sevenDaysAgo } },
            { cancelledAt: null, updatedAt: { $lt: sevenDaysAgo } },
            { cancelledAt: { $exists: false }, updatedAt: { $lt: sevenDaysAgo } },
          ],
        },
      ],
    }).sort({ date: -1 });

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
 * Helper to format date display in cancellation events.
 */
const formatSlotDisplay = (date) => {
  return date.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'UTC',
  });
};

/**
 * POST /api/appointments/:id/cancel
 * PATCH /api/appointments/:id/cancel
 * Cancels a scheduled appointment.
 *
 * Backend validation rules:
 * 1. Validates appointment ID format.
 * 2. Requires non-empty, non-whitespace cancellation reason.
 * 3. Enforces authorization: requester must be the assigned patient, the assigned doctor, or an admin.
 * 4. Rejects unauthorized cancellation attempts with 403 Forbidden.
 * 5. Rejects already-cancelled appointments with 409 Conflict (idempotency & duplicate prevention).
 * 6. Rejects completed appointments with 400 Bad Request.
 * 7. Atomically transitions status to 'cancelled', records reason, user ID, role, and timestamp.
 * 8. Releases associated SlotHold record so the slot becomes immediately re-bookable.
 * 9. Persists and returns structured cancellationEvent for Member 3's notification system.
 */
const cancelAppointment = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { reason } = req.body || {};
    const user = req.user;

    // 1. Validate ID format
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid appointment ID format.',
      });
    }

    // 2. Validate cancellation reason: mandatory, non-empty, non-whitespace
    if (!reason || typeof reason !== 'string' || !reason.trim()) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Cancellation reason is required and cannot be empty or whitespace only.',
      });
    }

    const trimmedReason = reason.trim();
    if (trimmedReason.length < 3) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Cancellation reason must be at least 3 characters long.',
      });
    }

    // 3. Find the appointment
    const appointment = await Appointment.findById(id);

    if (!appointment) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Appointment not found.',
      });
    }

    // 4. Duplicate cancellation prevention
    if (appointment.status === 'cancelled') {
      return res.status(409).json({
        success: false,
        code: 409,
        message: 'Appointment has already been cancelled. Duplicate cancellation is not permitted.',
        data: {
          appointmentId: appointment._id,
          status: appointment.status,
          cancelledAt: appointment.cancelledAt,
          cancellationReason: appointment.cancellationReason,
        },
      });
    }

    // 5. Status eligibility check
    if (appointment.status === 'completed') {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Cannot cancel an appointment that has already been completed.',
      });
    }

    if (appointment.status !== 'scheduled') {
      return res.status(400).json({
        success: false,
        code: 400,
        message: `Cannot cancel appointment with status "${appointment.status}". Only scheduled appointments can be cancelled.`,
      });
    }

    // 6. Backend Authorization Check
    // User must be authenticated
    if (!user || !user.userId) {
      return res.status(401).json({
        success: false,
        code: 401,
        message: 'Authentication required to cancel an appointment.',
      });
    }

    const isPatient = String(user.userId) === String(appointment.patientId);
    const isDoctor = String(user.userId) === String(appointment.doctorId);
    const isAdmin = user.role === 'admin';

    if (!isPatient && !isDoctor && !isAdmin) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: You are not authorized to cancel this appointment. Only the assigned patient or doctor can cancel.',
      });
    }

    const cancellingRole = isAdmin
      ? 'admin'
      : isPatient
      ? 'patient'
      : 'doctor';

    const now = new Date();
    const formattedDate = formatSlotDisplay(new Date(appointment.date));

    // 7. Structured cancellation event contract for Member 3's notification system
    const cancellationEvent = {
      eventId: `evt_cancel_${appointment._id}_${Date.now()}`,
      eventType: 'APPOINTMENT_CANCELLED',
      timestamp: now.toISOString(),
      appointmentId: appointment._id.toString(),
      hospitalId: appointment.hospitalId,
      doctorId: appointment.doctorId,
      patientId: appointment.patientId,
      patientName: appointment.patientName || '',
      issueDescription: appointment.issueDescription || '',
      appointmentDate: appointment.date.toISOString(),
      formattedAppointmentDate: formattedDate,
      cancelledBy: user.userId,
      cancelledByRole: cancellingRole,
      reason: trimmedReason,
      cancellationReason: trimmedReason,
      recipients: [
        {
          recipientId: appointment.doctorId,
          role: 'doctor',
          action: 'notify_cancellation',
          isInitiator: cancellingRole === 'doctor',
        },
        {
          recipientId: appointment.patientId,
          role: 'patient',
          action: 'confirm_cancellation',
          isInitiator: cancellingRole === 'patient',
        },
      ],
    };

    // 8. Atomic state transition with transaction safeguard
    let session = null;
    let useTransaction = false;

    try {
      session = await mongoose.startSession();
      session.startTransaction();
      useTransaction = true;
    } catch {
      // Standalone single-node fallback (e.g. in test runner without replica set)
      session = null;
      useTransaction = false;
    }

    try {
      const queryOptions = session ? { session, new: true } : { new: true };

      // Concurrency safeguard: conditional match on status: 'scheduled' prevents race conditions
      const updatedAppointment = await Appointment.findOneAndUpdate(
        { _id: appointment._id, status: 'scheduled' },
        {
          $set: {
            status: 'cancelled',
            cancellationReason: trimmedReason,
            cancelledBy: user.userId,
            cancelledByRole: cancellingRole,
            cancelledAt: now,
            cancellationEvent,
          },
        },
        queryOptions
      );

      if (!updatedAppointment) {
        if (useTransaction && session) {
          await session.abortTransaction();
        }
        return res.status(409).json({
          success: false,
          code: 409,
          message: 'Appointment was modified concurrently or has already been cancelled.',
        });
      }

      // 9. Release the associated SlotHold so the slot can be booked again immediately
      await SlotHold.updateMany(
        {
          doctorId: appointment.doctorId,
          date: appointment.date,
          status: { $in: ['confirmed', 'held'] },
        },
        {
          $set: {
            status: 'released',
            expiresAt: new Date(0),
          },
        },
        session ? { session } : {}
      );

      if (useTransaction && session) {
        await session.commitTransaction();
      }

      // ── Notification Integration (Member 3) ─────────────────────
      // Dispatch cancellation notifications with reason to doctor / patient.
      // Delivery failures are isolated and never reverse a successfully persisted cancellation.
      try {
        await notificationService.sendCancellationNotifications({
          appointment: updatedAppointment,
          cancellationEvent,
        });
      } catch (notifErr) {
        console.error('[Notification] Failed to dispatch cancellation notifications:', notifErr.message);
      }

      return res.status(200).json({
        success: true,
        message: 'Appointment cancelled successfully. The slot has been released.',
        data: {
          appointment: updatedAppointment,
          cancellationEvent,
        },
      });
    } catch (txError) {
      if (useTransaction && session) {
        await session.abortTransaction();
      }
      throw txError;
    } finally {
      if (session) {
        session.endSession();
      }
    }
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/appointments/:id
 * Fetches single appointment details, including cancellation data if cancelled.
 */
const getAppointmentById = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid appointment ID format.',
      });
    }

    const appointment = await Appointment.findById(id);

    if (!appointment) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Appointment not found.',
      });
    }

    res.status(200).json({
      success: true,
      data: appointment,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/appointments/:id/cancellation-event
 * Exposes reliable cancellation event payload for Member 3's notification system.
 */
const getCancellationEvent = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid appointment ID format.',
      });
    }

    const appointment = await Appointment.findById(id);

    if (!appointment) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Appointment not found.',
      });
    }

    if (appointment.status !== 'cancelled' || !appointment.cancellationEvent) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'No cancellation event found. Appointment is not cancelled.',
      });
    }

    res.status(200).json({
      success: true,
      data: appointment.cancellationEvent,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/appointments/events/cancellations
 * Exposes list of cancellation events for Member 3's notification system.
 */
const listCancellationEvents = async (req, res, next) => {
  try {
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const cancelledAppointments = await Appointment.find({
      status: 'cancelled',
      cancellationEvent: { $ne: null },
    })
      .sort({ cancelledAt: -1 })
      .limit(limit)
      .lean();

    const events = cancelledAppointments.map((a) => a.cancellationEvent).filter(Boolean);

    res.status(200).json({
      success: true,
      count: events.length,
      data: events,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createAppointment,
  getAppointmentsByDoctor,
  getAppointmentsByPatient,
  cancelAppointment,
  getAppointmentById,
  getCancellationEvent,
  listCancellationEvents,
};

