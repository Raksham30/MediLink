const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const SlotHold = require('../models/SlotHold');
const notificationService = require('../services/notificationService');
const hospitalClient = require('../services/hospitalClient');
const consultationClient = require('../services/consultationClient');

/**
 * POST /api/appointments
 * Free-consultation-only public booking endpoint.
 * Paid appointments MUST go through Payment Service + /internal/appointments/confirm-payment
 * and CANNOT bypass payment via this endpoint.
 */
const createAppointment = async (req, res, next) => {
  try {
    const patientId = req.user.userId;
    const {
      patientId: bodyPatientId,
      doctorId,
      hospitalId,
      categoryId,
      date,
      holdId,
      patientName,
      issueDescription,
    } = req.body || {};

    if (bodyPatientId && String(bodyPatientId) !== String(patientId)) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: Cannot create an appointment on behalf of another patient.',
      });
    }

    if (!doctorId || !hospitalId || !date) {
      return res.status(400).json({
        success: false,
        message: 'doctorId, hospitalId, and date are all required',
        code: 400,
      });
    }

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

    let hold = null;
    let resolvedAmount;
    let resolvedCurrency = 'INR';
    let resolvedFeeSource = 'hospital';
    let resolvedCategoryId = categoryId || '';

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

      if (hold.status !== 'held' || hold.expiresAt.getTime() <= now.getTime()) {
        if (hold.status === 'held') {
          hold.status = 'expired';
          await hold.save();
        }

        return res.status(410).json({
          success: false,
          code: 410,
          message:
            'Your 10-minute slot hold has expired. The slot has been released. Please select a slot again to book.',
        });
      }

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

      resolvedAmount = hold.amount;
      resolvedCurrency = hold.currency || 'INR';
      resolvedFeeSource = hold.feeSource || 'hospital';
      resolvedCategoryId = hold.categoryId || resolvedCategoryId;
    } else {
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

      const pricing = await hospitalClient.resolveDoctorPricing({
        hospitalId,
        categoryId,
        doctorId,
      });
      resolvedAmount = pricing.amount;
      resolvedCurrency = pricing.currency || 'INR';
      resolvedFeeSource = pricing.feeSource || 'hospital';
      resolvedCategoryId = pricing.categoryName || resolvedCategoryId;
    }

    // Strict Payment Gate: Paid consultations CANNOT bypass Razorpay via direct booking
    if (!Number.isSafeInteger(resolvedAmount) || resolvedAmount > 0) {
      return res.status(402).json({
        success: false,
        code: 'PAYMENT_REQUIRED',
        message:
          'Payment is required to confirm this appointment. Please complete checkout via Razorpay.',
        amount: resolvedAmount,
        currency: resolvedCurrency,
      });
    }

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

    const resolvedPatientName =
      (patientName && patientName.trim()) ||
      (hold && hold.patientName && hold.patientName.trim()) ||
      patientId;

    const resolvedIssueDescription =
      (typeof issueDescription === 'string' && issueDescription.trim()) ||
      (hold && hold.issueDescription && hold.issueDescription.trim()) ||
      '';

    let appointment;
    try {
      appointment = await Appointment.create({
        patientId,
        patientName: resolvedPatientName,
        issueDescription: resolvedIssueDescription,
        doctorId,
        hospitalId,
        categoryId: resolvedCategoryId,
        date: parsedDate,
        status: 'scheduled',
        paymentStatus: 'paid',
        amount: 0,
        currency: resolvedCurrency,
        feeSource: resolvedFeeSource,
        paidAt: now,
      });
    } catch (insertError) {
      if (insertError.code === 11000) {
        return res.status(409).json({
          success: false,
          code: 409,
          message: 'This slot was simultaneously booked by another patient.',
        });
      }
      throw insertError;
    }

    if (holdId) {
      await SlotHold.findByIdAndUpdate(holdId, {
        $set: {
          status: 'confirmed',
          paymentStatus: 'paid',
          patientName: resolvedPatientName,
          issueDescription: resolvedIssueDescription,
        },
      });
    }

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
 * GET /internal/appointments/holds/:holdId
 * Protected by verifyInternalService. Returns authoritative hold details for Payment Service.
 */
const getHoldInternal = async (req, res, next) => {
  try {
    const { holdId } = req.params;

    if (!holdId || !mongoose.Types.ObjectId.isValid(holdId)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid hold ID format.',
      });
    }

    const hold = await SlotHold.findById(holdId).lean();
    if (!hold) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Slot hold not found.',
      });
    }

    return res.status(200).json({
      success: true,
      data: hold,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /internal/appointments/confirm-payment
 * Protected by verifyInternalService.
 * Atomically and idempotently confirms a paid appointment once Payment Service
 * has verified Razorpay payment capture. Handles late payments safely.
 */
const confirmPaymentInternal = async (req, res, next) => {
  try {
    const {
      holdId,
      paymentId,
      razorpayOrderId,
      razorpayPaymentId,
      amount,
      currency = 'INR',
    } = req.body || {};

    if (!holdId || !paymentId || !razorpayPaymentId || amount === undefined) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'holdId, paymentId, razorpayPaymentId, and amount are required.',
      });
    }

    if (!mongoose.Types.ObjectId.isValid(holdId)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid holdId format.',
      });
    }

    // 1. Idempotency check by paymentId
    const existingByPayment = await Appointment.findOne({ paymentId: String(paymentId) });
    if (existingByPayment) {
      return res.status(200).json({
        success: true,
        alreadyConfirmed: true,
        message: 'Appointment already confirmed for this payment.',
        data: existingByPayment,
      });
    }

    // 2. Load SlotHold
    const hold = await SlotHold.findById(holdId);
    if (!hold) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Slot hold not found.',
      });
    }

    // 3. Verify locked amount & currency
    if (Number(amount) !== hold.amount) {
      return res.status(400).json({
        success: false,
        code: 'AMOUNT_MISMATCH',
        message: `Paid amount (${amount}) does not match locked hold fee (${hold.amount}).`,
      });
    }

    if (String(currency) !== String(hold.currency || 'INR')) {
      return res.status(400).json({
        success: false,
        code: 'CURRENCY_MISMATCH',
        message: 'Currency mismatch against locked hold currency.',
      });
    }

    const now = new Date();

    // 4. Verify slot is not already booked by another active appointment
    const existingSlotAppt = await Appointment.findOne({
      doctorId: hold.doctorId,
      date: hold.date,
      status: { $ne: 'cancelled' },
    });

    if (existingSlotAppt) {
      if (existingSlotAppt.paymentId === String(paymentId)) {
        return res.status(200).json({
          success: true,
          alreadyConfirmed: true,
          message: 'Appointment already confirmed for this payment.',
          data: existingSlotAppt,
        });
      }
      return res.status(409).json({
        success: false,
        code: 'SLOT_ALREADY_BOOKED',
        message: 'This slot has already been booked by another patient.',
      });
    }

    // 5. Verify slot is in the future and not explicitly released or held by another patient
    if (new Date(hold.date).getTime() <= now.getTime()) {
      return res.status(409).json({
        success: false,
        code: 'SLOT_TIME_PASSED',
        message: 'The consultation slot time has already passed.',
      });
    }

    if (hold.status === 'released') {
      return res.status(409).json({
        success: false,
        code: 'HOLD_RELEASED',
        message: 'The slot hold was explicitly released prior to payment capture.',
      });
    }

    const otherActiveHold = await SlotHold.findOne({
      doctorId: hold.doctorId,
      date: hold.date,
      status: 'held',
      expiresAt: { $gt: now },
      _id: { $ne: hold._id },
    });

    if (otherActiveHold) {
      return res.status(409).json({
        success: false,
        code: 'SLOT_HELD_BY_ANOTHER_PATIENT',
        message: 'The slot is currently reserved by another patient.',
      });
    }

    // 6. Atomically confirm hold & insert Appointment (using transaction if replica set supports it)
    let session = null;
    let useTransaction = false;

    try {
      session = await mongoose.startSession();
      session.startTransaction();
      useTransaction = true;
    } catch {
      session = null;
      useTransaction = false;
    }

    try {
      const claimOpts = session ? { session, new: true } : { new: true };
      const claimedHold = await SlotHold.findOneAndUpdate(
        {
          _id: hold._id,
          status: { $in: ['held', 'expired'] },
        },
        {
          $set: {
            status: 'confirmed',
            paymentStatus: 'paid',
          },
        },
        claimOpts
      );

      if (!claimedHold) {
        if (useTransaction && session) await session.abortTransaction();

        const concurrentByPayment = await Appointment.findOne({
          paymentId: String(paymentId),
        });
        if (concurrentByPayment) {
          return res.status(200).json({
            success: true,
            alreadyConfirmed: true,
            message: 'Appointment already confirmed for this payment.',
            data: concurrentByPayment,
          });
        }

        return res.status(409).json({
          success: false,
          code: 'HOLD_CONFLICT',
          message: 'Slot hold could not be confirmed due to concurrent state change.',
        });
      }

      const resolvedPatientName =
        (hold.patientName && hold.patientName.trim()) || hold.patientId;

      const apptPayload = {
        patientId: hold.patientId,
        patientName: resolvedPatientName,
        issueDescription: hold.issueDescription || '',
        doctorId: hold.doctorId,
        hospitalId: hold.hospitalId,
        categoryId: hold.categoryId || '',
        date: hold.date,
        status: 'scheduled',
        paymentStatus: 'paid',
        amount: hold.amount,
        currency: hold.currency || 'INR',
        feeSource: hold.feeSource || 'hospital',
        paymentId: String(paymentId),
        razorpayOrderId: razorpayOrderId ? String(razorpayOrderId) : null,
        razorpayPaymentId: String(razorpayPaymentId),
        paidAt: now,
      };

      const createdArr = session
        ? await Appointment.create([apptPayload], { session })
        : [await Appointment.create(apptPayload)];
      const appointment = createdArr[0];

      if (useTransaction && session) {
        await session.commitTransaction();
      }

      // Send booking notifications exactly once (deduplicationKey handles safety)
      try {
        await notificationService.sendBookingNotifications({ appointment });
      } catch (notifErr) {
        console.error('[Notification] Failed to dispatch booking notifications:', notifErr.message);
      }

      return res.status(201).json({
        success: true,
        alreadyConfirmed: false,
        message: 'Appointment confirmed after verified payment.',
        data: appointment,
      });
    } catch (txErr) {
      if (useTransaction && session) {
        await session.abortTransaction().catch(() => {});
      } else {
        // Standalone rollback of hold status if appointment creation failed
        await SlotHold.findOneAndUpdate(
          { _id: hold._id, status: 'confirmed' },
          {
            $set: {
              status: hold.expiresAt.getTime() > now.getTime() ? 'held' : 'expired',
              paymentStatus: 'pending',
            },
          }
        ).catch(() => {});
      }

      if (txErr.code === 11000) {
        const existingForPayment = await Appointment.findOne({
          paymentId: String(paymentId),
        });
        if (existingForPayment) {
          return res.status(200).json({
            success: true,
            alreadyConfirmed: true,
            message: 'Appointment already confirmed for this payment.',
            data: existingForPayment,
          });
        }
        return res.status(409).json({
          success: false,
          code: 'SLOT_ALREADY_BOOKED',
          message: 'This slot was concurrently booked by another patient.',
        });
      }

      throw txErr;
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
 * Automatically purges cancelled appointments after 7 days.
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

const cancelAppointment = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { reason } = req.body || {};
    const user = req.user;

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid appointment ID format.',
      });
    }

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

    const appointment = await Appointment.findById(id);

    if (!appointment) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Appointment not found.',
      });
    }

    if (appointment.status === 'cancelled') {
      return res.status(409).json({
        success: false,
        code: 409,
        message:
          'Appointment has already been cancelled. Duplicate cancellation is not permitted.',
        data: {
          appointmentId: appointment._id,
          status: appointment.status,
          cancelledAt: appointment.cancelledAt,
          cancellationReason: appointment.cancellationReason,
        },
      });
    }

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
        message:
          'Forbidden: You are not authorized to cancel this appointment. Only the assigned patient or doctor can cancel.',
      });
    }

    const cancellingRole = isAdmin ? 'admin' : isPatient ? 'patient' : 'doctor';

    const now = new Date();
    const formattedDate = formatSlotDisplay(new Date(appointment.date));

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

    let session = null;
    let useTransaction = false;

    try {
      session = await mongoose.startSession();
      session.startTransaction();
      useTransaction = true;
    } catch {
      session = null;
      useTransaction = false;
    }

    try {
      const queryOptions = session ? { session, new: true } : { new: true };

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

/**
 * POST /api/appointments/:appointmentId/check-in
 * Authenticated assigned doctor starts or resumes a consultation for an eligible appointment.
 * Idempotent: repeated check-ins return the existing consultationId.
 */
const checkInAppointment = async (req, res, next) => {
  try {
    const { appointmentId } = req.params;
    const user = req.user;

    if (!user || user.role !== 'doctor') {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: Only assigned doctors can check in and start a consultation.',
      });
    }

    if (!appointmentId || !mongoose.Types.ObjectId.isValid(appointmentId)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid appointment ID format.',
      });
    }

    const appointment = await Appointment.findById(appointmentId);
    if (!appointment) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Appointment not found.',
      });
    }

    if (String(appointment.doctorId) !== String(user.userId)) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: You are not the assigned doctor for this appointment.',
      });
    }

    if (appointment.status === 'cancelled') {
      return res.status(409).json({
        success: false,
        code: 'INVALID_STATUS_TRANSITION',
        message: 'Cannot start consultation for a cancelled appointment.',
      });
    }

    if (appointment.status === 'completed') {
      return res.status(409).json({
        success: false,
        code: 'INVALID_STATUS_TRANSITION',
        message: 'This appointment consultation has already been completed.',
      });
    }

    if (appointment.status === 'no_show') {
      return res.status(409).json({
        success: false,
        code: 'INVALID_STATUS_TRANSITION',
        message: 'Cannot start consultation for an appointment marked as no-show.',
      });
    }

    if (appointment.amount > 0 && appointment.paymentStatus !== 'paid') {
      return res.status(402).json({
        success: false,
        code: 'PAYMENT_REQUIRED',
        message: 'Cannot start consultation: appointment payment has not been completed.',
      });
    }

    const now = new Date();
    const apptStart = new Date(appointment.date);
    const slotDurationMs = 30 * 60 * 1000;
    const apptEnd = new Date(apptStart.getTime() + slotDurationMs);

    // Idempotent resume if already in_progress
    if (appointment.status === 'in_progress' && appointment.consultationId) {
      return res.status(200).json({
        success: true,
        alreadyStarted: true,
        message: 'Consultation is already in progress.',
        data: {
          appointment,
          consultationId: appointment.consultationId,
        },
      });
    }

    const earlyMinutes = parseInt(process.env.CONSULTATION_CHECKIN_EARLY_MINUTES, 10) || 0;
    const graceMinutes =
      process.env.CONSULTATION_CHECKIN_GRACE_MINUTES !== undefined
        ? parseInt(process.env.CONSULTATION_CHECKIN_GRACE_MINUTES, 10)
        : 60;

    const earliestMs = apptStart.getTime() - earlyMinutes * 60 * 1000;
    const latestMs = apptEnd.getTime() + graceMinutes * 60 * 1000;

    if (now.getTime() < earliestMs) {
      return res.status(400).json({
        success: false,
        code: 'CHECKIN_TOO_EARLY',
        message: 'Consultation cannot be started before the scheduled appointment time.',
      });
    }

    if (now.getTime() > latestMs) {
      return res.status(400).json({
        success: false,
        code: 'CHECKIN_WINDOW_EXPIRED',
        message: 'The check-in grace window for this appointment has expired.',
      });
    }

    // Create or retrieve draft consultation in Consultation Service (idempotent on appointmentId)
    const consultation = await consultationClient.initializeConsultation({
      appointmentId: appointment._id.toString(),
      patientId: appointment.patientId,
      doctorId: appointment.doctorId,
      hospitalId: appointment.hospitalId,
      categoryId: appointment.categoryId || '',
      appointmentSnapshot: {
        patientName: appointment.patientName || 'Patient',
        categoryName: appointment.categoryId || 'General Medicine',
        appointmentStartAt: apptStart.toISOString(),
        appointmentEndAt: apptEnd.toISOString(),
      },
    });

    const consultationId = String(consultation._id || consultation.consultationId);

    const updated = await Appointment.findOneAndUpdate(
      {
        _id: appointment._id,
        status: { $in: ['scheduled', 'in_progress'] },
      },
      {
        $set: {
          status: 'in_progress',
          consultationId,
          checkedInAt: appointment.checkedInAt || now,
          checkedInBy: appointment.checkedInBy || String(user.userId),
        },
      },
      { new: true }
    );

    if (!updated) {
      return res.status(409).json({
        success: false,
        code: 'CONCURRENT_STATE_CHANGE',
        message: 'Appointment status changed concurrently and could not start consultation.',
      });
    }

    return res.status(200).json({
      success: true,
      alreadyStarted: false,
      message: 'Doctor check-in successful. Consultation started.',
      data: {
        appointment: updated,
        consultationId,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/appointments/:appointmentId/no-show
 * Marks an eligible past scheduled appointment as no_show.
 */
const markAppointmentNoShow = async (req, res, next) => {
  try {
    const { appointmentId } = req.params;
    const user = req.user;

    if (!user || (user.role !== 'doctor' && user.role !== 'admin')) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: Only assigned doctors or admins can mark an appointment as no-show.',
      });
    }

    if (!appointmentId || !mongoose.Types.ObjectId.isValid(appointmentId)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid appointment ID format.',
      });
    }

    const appointment = await Appointment.findById(appointmentId);
    if (!appointment) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Appointment not found.',
      });
    }

    if (user.role === 'doctor' && String(appointment.doctorId) !== String(user.userId)) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: You are not the assigned doctor for this appointment.',
      });
    }

    if (appointment.status !== 'scheduled') {
      return res.status(409).json({
        success: false,
        code: 'INVALID_STATUS_TRANSITION',
        message: `Cannot mark appointment with status "${appointment.status}" as no-show.`,
      });
    }

    const now = new Date();
    if (now.getTime() < new Date(appointment.date).getTime()) {
      return res.status(400).json({
        success: false,
        code: 'APPOINTMENT_IN_FUTURE',
        message: 'Cannot mark a future appointment as no-show.',
      });
    }

    const updated = await Appointment.findOneAndUpdate(
      { _id: appointment._id, status: 'scheduled' },
      {
        $set: {
          status: 'no_show',
          noShowAt: now,
          noShowBy: String(user.userId),
        },
      },
      { new: true }
    );

    if (!updated) {
      return res.status(409).json({
        success: false,
        code: 'CONCURRENT_STATE_CHANGE',
        message: 'Appointment status changed concurrently.',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Appointment marked as no-show.',
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /internal/appointments/:appointmentId/consultation-context
 */
const getConsultationContextInternal = async (req, res, next) => {
  try {
    const { appointmentId } = req.params;
    if (!appointmentId || !mongoose.Types.ObjectId.isValid(appointmentId)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid appointment ID format.',
      });
    }

    const appointment = await Appointment.findById(appointmentId).lean();
    if (!appointment) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Appointment not found.',
      });
    }

    return res.status(200).json({
      success: true,
      data: appointment,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /internal/appointments/:appointmentId/consultation-started
 */
const consultationStartedInternal = async (req, res, next) => {
  try {
    const { appointmentId } = req.params;
    const { consultationId, doctorId } = req.body || {};

    if (!appointmentId || !mongoose.Types.ObjectId.isValid(appointmentId) || !consultationId) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Valid appointmentId and consultationId are required.',
      });
    }

    const existing = await Appointment.findById(appointmentId);
    if (!existing) {
      return res.status(404).json({ success: false, code: 404, message: 'Appointment not found.' });
    }

    if (existing.status === 'cancelled' || existing.status === 'no_show' || existing.status === 'completed') {
      return res.status(409).json({
        success: false,
        code: 'INVALID_STATUS_TRANSITION',
        message: `Cannot start consultation for appointment in status "${existing.status}".`,
      });
    }

    const updated = await Appointment.findOneAndUpdate(
      { _id: appointmentId, status: { $in: ['scheduled', 'in_progress'] } },
      {
        $set: {
          status: 'in_progress',
          consultationId: String(consultationId),
          checkedInAt: existing.checkedInAt || new Date(),
          checkedInBy: existing.checkedInBy || (doctorId ? String(doctorId) : existing.doctorId),
        },
      },
      { new: true }
    );

    return res.status(200).json({
      success: true,
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /internal/appointments/:appointmentId/consultation-completed
 * Idempotently transitions an in_progress appointment to completed.
 */
const consultationCompletedInternal = async (req, res, next) => {
  try {
    const { appointmentId } = req.params;
    const { consultationId, doctorId, completedAt } = req.body || {};

    if (!appointmentId || !mongoose.Types.ObjectId.isValid(appointmentId)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid appointment ID format.',
      });
    }

    const existing = await Appointment.findById(appointmentId);
    if (!existing) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Appointment not found.',
      });
    }

    if (existing.status === 'completed') {
      return res.status(200).json({
        success: true,
        alreadyCompleted: true,
        data: existing,
      });
    }

    if (existing.status === 'cancelled' || existing.status === 'no_show') {
      return res.status(409).json({
        success: false,
        code: 'INVALID_STATUS_TRANSITION',
        message: `Cannot complete appointment with status "${existing.status}".`,
      });
    }

    if (existing.amount > 0 && existing.paymentStatus !== 'paid') {
      return res.status(402).json({
        success: false,
        code: 'PAYMENT_REQUIRED',
        message: 'Cannot complete unpaid appointment.',
      });
    }

    if (existing.status !== 'in_progress' && !existing.consultationId) {
      return res.status(409).json({
        success: false,
        code: 'INVALID_STATUS_TRANSITION',
        message: 'Appointment must be checked in (in_progress) before completion.',
      });
    }

    const finalCompletedAt = completedAt ? new Date(completedAt) : new Date();
    const updated = await Appointment.findOneAndUpdate(
      { _id: appointmentId, status: { $in: ['in_progress', 'scheduled'] } },
      {
        $set: {
          status: 'completed',
          consultationId: consultationId ? String(consultationId) : existing.consultationId,
          completedAt: finalCompletedAt,
          completedBy: doctorId ? String(doctorId) : existing.doctorId,
        },
      },
      { new: true }
    );

    return res.status(200).json({
      success: true,
      alreadyCompleted: false,
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createAppointment,
  getHoldInternal,
  confirmPaymentInternal,
  checkInAppointment,
  markAppointmentNoShow,
  getConsultationContextInternal,
  consultationStartedInternal,
  consultationCompletedInternal,
  getAppointmentsByDoctor,
  getAppointmentsByPatient,
  cancelAppointment,
  getAppointmentById,
  getCancellationEvent,
  listCancellationEvents,
};
