const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const SlotHold = require('../models/SlotHold');
const notificationService = require('../services/notificationService');
const hospitalClient = require('../services/hospitalClient');
const consultationClient = require('../services/consultationClient');
const paymentClient = require('../services/paymentClient');
const { resolvePatientIdentity } = require('../utils/patientIdentity');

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
      patientType,
      dependentId,
      sharedReportIds,
      shareConsent,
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

    const effectivePatientType =
      patientType || (hold && hold.patientType) || 'SELF';
    const effectiveDependentId =
      dependentId !== undefined ? dependentId : (hold && hold.dependentId) || null;
    const rawPatientName =
      (patientName && patientName.trim()) ||
      (hold && hold.patientSnapshot?.fullName) ||
      (hold && hold.patientName && hold.patientName.trim()) ||
      patientId;

    const identity = await resolvePatientIdentity({
      bookerUserId: patientId,
      patientType: effectivePatientType,
      dependentId: effectiveDependentId,
      patientName: rawPatientName,
    });

    const resolvedPatientName = identity.patientName || rawPatientName;

    const resolvedIssueDescription =
      (typeof issueDescription === 'string' && issueDescription.trim()) ||
      (hold && hold.issueDescription && hold.issueDescription.trim()) ||
      '';

    const resolvedReportIds =
      Array.isArray(sharedReportIds) && sharedReportIds.length > 0
        ? Array.from(new Set(sharedReportIds.map((r) => String(r).trim()).filter(Boolean)))
        : Array.isArray(hold?.pendingSharedReportIds)
        ? hold.pendingSharedReportIds
        : [];
    const resolvedConsentAt =
      resolvedReportIds.length > 0
        ? (shareConsent === true ? new Date() : hold?.shareConsentGivenAt || new Date())
        : null;

    let appointment;
    try {
      appointment = await Appointment.create({
        patientId: identity.patientId,
        bookedByUserId: identity.bookedByUserId,
        patientType: identity.patientType,
        patientUserId: identity.patientUserId,
        dependentId: identity.dependentId,
        paymentOwnerUserId: identity.paymentOwnerUserId,
        patientSnapshot: identity.patientSnapshot,
        patientName: resolvedPatientName,
        issueDescription: resolvedIssueDescription,
        pendingSharedReportIds: resolvedReportIds,
        shareConsentGivenAt: resolvedConsentAt,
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
          bookedByUserId: identity.bookedByUserId,
          patientType: identity.patientType,
          patientUserId: identity.patientUserId,
          dependentId: identity.dependentId,
          paymentOwnerUserId: identity.paymentOwnerUserId,
          patientSnapshot: identity.patientSnapshot,
          patientName: resolvedPatientName,
          issueDescription: resolvedIssueDescription,
        },
      });
    }

    if (resolvedReportIds.length > 0) {
      try {
        await consultationClient.activateShares({
          holdId: holdId ? String(holdId) : null,
          appointmentId: String(appointment._id),
          reportIds: resolvedReportIds,
          ownerUserId: identity.bookedByUserId,
          patientType: identity.patientType,
          dependentId: identity.dependentId,
          doctorId,
          hospitalId,
          consentGivenAt: resolvedConsentAt,
        });
      } catch (shareErr) {
        console.error('[MedicalReportShare] Failed to activate shares on free booking:', shareErr.message);
      }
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
        (hold.patientSnapshot?.fullName && hold.patientSnapshot.fullName.trim()) ||
        (hold.patientName && hold.patientName.trim()) ||
        hold.patientId;

      const resolvedPatientType = hold.patientType || 'SELF';
      const resolvedBookerId = hold.bookedByUserId || hold.patientId;

      const apptPayload = {
        patientId: resolvedBookerId,
        bookedByUserId: resolvedBookerId,
        patientType: resolvedPatientType,
        patientUserId:
          resolvedPatientType === 'DEPENDENT'
            ? null
            : hold.patientUserId || resolvedBookerId,
        dependentId: hold.dependentId || null,
        paymentOwnerUserId: hold.paymentOwnerUserId || resolvedBookerId,
        patientSnapshot: hold.patientSnapshot || {
          fullName: resolvedPatientName,
          phoneNumber: '',
          dateOfBirth: null,
          gender: '',
          relationship: resolvedPatientType === 'DEPENDENT' ? '' : 'Self',
        },
        patientName: resolvedPatientName,
        issueDescription: hold.issueDescription || '',
        pendingSharedReportIds: hold.pendingSharedReportIds || [],
        shareConsentGivenAt: hold.shareConsentGivenAt || null,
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

      if (Array.isArray(hold.pendingSharedReportIds) && hold.pendingSharedReportIds.length > 0) {
        try {
          await consultationClient.activateShares({
            holdId: String(hold._id),
            appointmentId: String(appointment._id),
            reportIds: hold.pendingSharedReportIds,
            ownerUserId: resolvedBookerId,
            patientType: resolvedPatientType,
            dependentId: hold.dependentId || null,
            doctorId: hold.doctorId,
            hospitalId: hold.hospitalId,
            consentGivenAt: hold.shareConsentGivenAt,
          });
        } catch (shareErr) {
          console.error('[MedicalReportShare] Failed to activate shares on paid confirmation:', shareErr.message);
        }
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
    const isAdmin = req.user?.role === 'admin';
    const isSelfDoctor =
      req.user?.role === 'doctor' && String(req.user.userId) === String(doctorId);
    if (!isAdmin && !isSelfDoctor) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: You are not authorized to view these doctor appointments.',
      });
    }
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
    const isAdmin = req.user?.role === 'admin';
    if (!isAdmin && String(req.user?.userId) !== String(patientId)) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: You are not authorized to view these patient appointments.',
      });
    }
    const { patientType, dependentId } = req.query || {};
    await purgeOldCancelledAppointments();

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const query = {
      $or: [{ bookedByUserId: patientId }, { patientId }],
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
    };

    if (patientType === 'SELF' || patientType === 'DEPENDENT') {
      query.patientType = patientType;
    }
    if (dependentId) {
      query.dependentId = String(dependentId).trim();
    }

    const appointments = await Appointment.find(query).sort({ date: -1 });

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

    const bookerId = appointment.bookedByUserId || appointment.patientId;
    const isPatient = String(user.userId) === String(bookerId);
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
    const displayPatientName =
      appointment.patientSnapshot?.fullName || appointment.patientName || '';

    const cancellationEvent = {
      eventId: `evt_cancel_${appointment._id}_${Date.now()}`,
      eventType: 'APPOINTMENT_CANCELLED',
      timestamp: now.toISOString(),
      appointmentId: appointment._id.toString(),
      hospitalId: appointment.hospitalId,
      doctorId: appointment.doctorId,
      patientId: bookerId,
      patientName: displayPatientName,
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
          recipientId: bookerId,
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

      try {
        await consultationClient.revokeAppointmentShares({
          appointmentId: String(updatedAppointment._id),
          reason: 'cancelled',
          actorUserId: user.userId,
        });
      } catch (shareErr) {
        console.error('[MedicalReportShare] Failed to revoke shares on cancel:', shareErr.message);
      }

      let refundTriggered = false;
      if (updatedAppointment.paymentStatus === 'paid' && Number(updatedAppointment.amount) > 0) {
        try {
          const refundRes = await paymentClient.initiateCancellationRefund({
            appointmentId: String(updatedAppointment._id),
            reason: `Appointment cancelled by ${cancellingRole}: ${trimmedReason}`,
          });
          refundTriggered = Boolean(refundRes?.refunded);
        } catch (refundErr) {
          console.error('[PaymentRefund] Failed to trigger cancellation refund:', refundErr.message);
        }
      }

      return res.status(200).json({
        success: true,
        message: 'Appointment cancelled successfully. The slot has been released.',
        data: {
          appointment: updatedAppointment,
          cancellationEvent,
          refundTriggered,
        },
      });
    } catch (txError) {
      if (useTransaction && session && typeof session.inTransaction === 'function' && session.inTransaction()) {
        await session.abortTransaction();
      } else if (useTransaction && session && typeof session.inTransaction !== 'function') {
        try {
          await session.abortTransaction();
        } catch {
          // Ignore if already committed
        }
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

    const ownerId = String(appointment.bookedByUserId || appointment.patientId);
    const isOwner = String(req.user?.userId) === ownerId;
    const isDoc = String(req.user?.userId) === String(appointment.doctorId);
    if (req.user?.role !== 'admin' && !isOwner && !isDoc) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: You are not authorized to view this appointment.',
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

    const ownerId = String(appointment.bookedByUserId || appointment.patientId);
    const isOwner = String(req.user?.userId) === ownerId;
    const isDoc = String(req.user?.userId) === String(appointment.doctorId);
    if (req.user?.role !== 'admin' && !isOwner && !isDoc) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: You are not authorized to view this cancellation event.',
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
    const filter = {
      status: 'cancelled',
      cancellationEvent: { $ne: null },
    };
    if (req.user?.role !== 'admin') {
      filter.$or = [
        { bookedByUserId: String(req.user.userId) },
        { patientId: String(req.user.userId) },
        { doctorId: String(req.user.userId) },
      ];
    }
    const cancelledAppointments = await Appointment.find(filter)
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

const isAppointmentPaymentConfirmed = (appointment) => {
  const amount = Number(appointment.amount ?? 0);
  if (appointment.paymentStatus === 'pending' || appointment.paymentStatus === 'refunded') {
    return false;
  }
  if (amount > 0) {
    return (
      appointment.paymentStatus === 'paid' &&
      Boolean(appointment.paymentId || appointment.razorpayPaymentId)
    );
  }
  // Free (Rs 0) bookings have no payment record and are eligible once completed
  return appointment.paymentStatus === 'paid' || appointment.paymentStatus === 'unpaid';
};

const evaluateReviewEligibility = (appointment, requestingPatientId) => {
  const appointmentId = String(appointment._id);
  const ownerId = appointment.bookedByUserId || appointment.patientId;

  if (String(ownerId) !== String(requestingPatientId)) {
    return {
      eligible: false,
      reason: 'wrong_owner',
      appointmentId,
      patientId: null,
      doctorId: null,
      hospitalId: null,
      status: null,
      consultationFinalized: false,
      completedAt: null,
      appointmentDate: null,
    };
  }

  const isFinalized =
    appointment.status === 'completed' && appointment.consultationFinalized !== false;
  const completedAt =
    appointment.status === 'completed'
      ? appointment.completedAt || appointment.updatedAt || appointment.date || null
      : null;

  const basePayload = {
    appointmentId,
    patientId: appointment.patientId,
    patientType: appointment.patientType || 'SELF',
    dependentId: appointment.dependentId || null,
    doctorId: appointment.doctorId,
    hospitalId: appointment.hospitalId,
    status: appointment.status,
    consultationFinalized: Boolean(isFinalized),
    completedAt,
    appointmentDate: appointment.date || null,
  };

  if (appointment.status === 'cancelled') {
    return { eligible: false, reason: 'cancelled', ...basePayload };
  }

  if (appointment.status === 'no_show' || appointment.status === 'no-show') {
    return { eligible: false, reason: 'no_show', ...basePayload };
  }

  if (appointment.status === 'in_progress' || appointment.status === 'in-progress') {
    return { eligible: false, reason: 'consultation_in_progress', ...basePayload };
  }

  if (appointment.status === 'scheduled') {
    const reason =
      appointment.paymentStatus === 'pending' ? 'pending_payment' : 'upcoming';
    return { eligible: false, reason, ...basePayload };
  }

  if (appointment.status !== 'completed') {
    return { eligible: false, reason: 'upcoming', ...basePayload };
  }

  if (appointment.consultationFinalized === false) {
    return { eligible: false, reason: 'consultation_in_progress', ...basePayload };
  }

  if (!isAppointmentPaymentConfirmed(appointment)) {
    return { eligible: false, reason: 'pending_payment', ...basePayload };
  }

  return {
    eligible: true,
    reason: null,
    ...basePayload,
  };
};

/**
 * GET /internal/appointments/:appointmentId/review-eligibility
 * Protected by verifyInternalService.
 * Verifies ownership, completion, consultation finalization, and booking payment confirmation.
 */
const getReviewEligibilityInternal = async (req, res, next) => {
  try {
    const { appointmentId } = req.params;
    const rawPatientId =
      req.query.patientId || req.headers['x-patient-id'] || req.headers['x-user-id'];
    const requestingPatientId =
      typeof rawPatientId === 'string' ? rawPatientId.trim() : '';

    if (!requestingPatientId) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'patientId query parameter or x-patient-id header is required.',
      });
    }

    const notFoundPayload = (reason = 'not_found') => ({
      eligible: false,
      reason,
      appointmentId: appointmentId ? String(appointmentId) : null,
      patientId: null,
      doctorId: null,
      hospitalId: null,
      status: null,
      consultationFinalized: false,
      completedAt: null,
      appointmentDate: null,
    });

    if (!appointmentId || !mongoose.Types.ObjectId.isValid(appointmentId)) {
      return res.status(200).json({
        success: true,
        data: notFoundPayload('not_found'),
      });
    }

    const appointment = await Appointment.findById(appointmentId)
      .select(
        'patientId doctorId hospitalId date status paymentStatus amount paymentId razorpayPaymentId completedAt consultationFinalized updatedAt'
      )
      .lean();

    if (!appointment) {
      // Check if the ID corresponds to an expired/unconfirmed slot hold
      const hold = await SlotHold.findById(appointmentId)
        .select('patientId status expiresAt')
        .lean();

      if (hold) {
        if (String(hold.patientId) !== requestingPatientId) {
          return res.status(200).json({
            success: true,
            data: notFoundPayload('wrong_owner'),
          });
        }
        const isExpired =
          hold.status === 'expired' ||
          (hold.status === 'held' && hold.expiresAt && new Date(hold.expiresAt) <= new Date());
        if (isExpired) {
          return res.status(200).json({
            success: true,
            data: notFoundPayload('expired_slot_hold'),
          });
        }
        if (hold.status === 'held') {
          return res.status(200).json({
            success: true,
            data: notFoundPayload('pending_payment'),
          });
        }
      }

      return res.status(200).json({
        success: true,
        data: notFoundPayload('not_found'),
      });
    }

    const result = evaluateReviewEligibility(appointment, requestingPatientId);
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /internal/appointments/patients/:patientId/completed
 * Protected by verifyInternalService.
 * Lists a patient's completed appointments (paginated, most recent first) without clinical data.
 */
const listCompletedAppointmentsInternal = async (req, res, next) => {
  try {
    const patientId =
      typeof req.params.patientId === 'string' ? req.params.patientId.trim() : '';

    if (!patientId) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Patient ID is required.',
      });
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const filter = {
      $or: [{ bookedByUserId: patientId }, { patientId }],
      status: 'completed',
    };

    const [appointments, total] = await Promise.all([
      Appointment.find(filter)
        .select(
          'patientId bookedByUserId patientType dependentId patientSnapshot patientName doctorId hospitalId date status paymentStatus amount paymentId razorpayPaymentId completedAt consultationFinalized updatedAt'
        )
        .sort({ completedAt: -1, date: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Appointment.countDocuments(filter),
    ]);

    const items = appointments.map((appt) =>
      evaluateReviewEligibility(appt, patientId)
    );

    const totalPages = Math.ceil(total / limit) || 1;

    return res.status(200).json({
      success: true,
      data: {
        items,
        pagination: {
          page,
          limit,
          total,
          totalPages,
          hasMore: page < totalPages,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Finalizes an appointment as completed and triggers an idempotent,
 * failure-isolated REVIEW_REQUEST notification for the patient.
 */
const finalizeAppointmentAndNotify = async (appointment) => {
  if (appointment.status === 'cancelled') {
    const err = new Error('Cannot complete a cancelled appointment.');
    err.statusCode = 409;
    throw err;
  }

  const alreadyCompleted =
    appointment.status === 'completed' && appointment.consultationFinalized !== false;

  if (!alreadyCompleted) {
    appointment.status = 'completed';
    appointment.consultationFinalized = true;
    appointment.completedAt = appointment.completedAt || new Date();
    await appointment.save();
  }

  try {
    await consultationClient.revokeAppointmentShares({
      appointmentId: String(appointment._id),
      reason: 'completed',
      actorUserId: String(appointment.doctorId || 'system'),
    });
  } catch (shareErr) {
    console.error(
      `[MedicalReportShare] Isolated expire failure for appointment ${appointment._id}:`,
      shareErr.message
    );
  }

  let notification = null;
  try {
    notification = await notificationService.sendReviewRequestNotification({
      appointment,
    });
  } catch (notifyErr) {
    console.error(
      `[Notification] Isolated REVIEW_REQUEST failure for appointment ${appointment._id}:`,
      notifyErr.message
    );
  }

  return { appointment, notification, alreadyCompleted };
};

/**
 * POST/PATCH /api/appointments/:id/complete
 * Doctor or admin completes a scheduled/in-progress appointment.
 */
const completeAppointment = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { userId, role } = req.user;

    if (role !== 'doctor' && role !== 'admin') {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Only doctors or admins can mark an appointment as completed.',
      });
    }

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid appointment ID.',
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

    if (role === 'doctor' && String(appointment.doctorId) !== String(userId)) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'You are not authorized to complete another doctor’s appointment.',
      });
    }

    const { appointment: updated } = await finalizeAppointmentAndNotify(appointment);

    return res.status(200).json({
      success: true,
      message: 'Appointment marked as completed.',
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /internal/appointments/:appointmentId/finalize
 * Protected by verifyInternalService (for Consultation Service or internal callers).
 */
const finalizeAppointmentInternal = async (req, res, next) => {
  try {
    const { appointmentId } = req.params;
    if (!appointmentId || !mongoose.Types.ObjectId.isValid(appointmentId)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid appointment ID.',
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

    const { appointment: updated } = await finalizeAppointmentAndNotify(appointment);

    return res.status(200).json({
      success: true,
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /internal/appointments/:appointmentId/review-submitted
 * Protected by verifyInternalService.
 * Marks the REVIEW_REQUEST notification as read & actioned after review submission.
 */
const markReviewSubmittedInternal = async (req, res, next) => {
  try {
    const { appointmentId } = req.params;
    const { patientId } = req.body || {};

    if (!appointmentId || !mongoose.Types.ObjectId.isValid(appointmentId)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid appointment ID.',
      });
    }

    const updated = await notificationService.markReviewRequestActioned({
      appointmentId,
      patientId,
    });

    return res.status(200).json({
      success: true,
      data: {
        updated: Boolean(updated),
        notificationId: updated ? String(updated._id) : null,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /internal/appointments/:appointmentId/share-eligibility
 * Verifies whether an appointment is confirmed & active (eligible for doctor report access).
 */
const getShareEligibilityInternal = async (req, res, next) => {
  try {
    const { appointmentId } = req.params;
    if (!appointmentId || !mongoose.Types.ObjectId.isValid(appointmentId)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Appointment not found.',
      });
    }

    const appt = await Appointment.findById(appointmentId)
      .select(
        'patientId bookedByUserId patientType dependentId patientSnapshot patientName doctorId hospitalId date status paymentStatus'
      )
      .lean();

    if (!appt) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Appointment not found.',
      });
    }

    const isConfirmed =
      appt.paymentStatus === 'paid' || appt.paymentStatus === 'unpaid';
    const isActiveConsultation =
      appt.status === 'scheduled' ||
      appt.status === 'in_progress' ||
      appt.status === 'in-progress';

    return res.status(200).json({
      success: true,
      data: {
        appointmentId: String(appt._id),
        doctorId: appt.doctorId,
        hospitalId: appt.hospitalId,
        date: appt.date || null,
        bookedByUserId: appt.bookedByUserId || appt.patientId,
        patientType: appt.patientType || 'SELF',
        dependentId: appt.dependentId || null,
        patientSnapshot: appt.patientSnapshot || {
          fullName: appt.patientName || 'Patient',
          relationship: appt.patientType === 'DEPENDENT' ? '' : 'Self',
        },
        status: appt.status,
        paymentStatus: appt.paymentStatus,
        shareEligible: Boolean(isConfirmed && isActiveConsultation),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/appointments/:id/reschedule
 * PATCH /api/appointments/:id/reschedule
 * Transactionally moves a scheduled appointment to a new available future slot.
 */
const rescheduleAppointment = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { newDate } = req.body || {};

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid appointment ID format.',
      });
    }

    if (!newDate) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'newDate is required.',
      });
    }

    const parsedNewDate = new Date(newDate);
    if (Number.isNaN(parsedNewDate.getTime())) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'newDate must be a valid ISO date/time.',
      });
    }

    const now = new Date();
    if (parsedNewDate.getTime() <= now.getTime()) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Cannot reschedule to a slot in the past.',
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

    if (appointment.status !== 'scheduled') {
      return res.status(409).json({
        success: false,
        code: 409,
        message: `Cannot reschedule an appointment in "${appointment.status}" status.`,
      });
    }

    const bookerId = String(appointment.bookedByUserId || appointment.patientId);
    const isPatient = String(req.user?.userId) === bookerId;
    const isDoctor = String(req.user?.userId) === String(appointment.doctorId);
    const isAdmin = req.user?.role === 'admin';

    if (!isPatient && !isDoctor && !isAdmin) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: You are not authorized to reschedule this appointment.',
      });
    }

    if (new Date(appointment.date).getTime() === parsedNewDate.getTime()) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'New slot must be different from the current appointment slot.',
      });
    }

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
      const txOpts = session ? { session } : {};
      const oldDate = appointment.date;

      const conflictAppt = await Appointment.findOne(
        {
          _id: { $ne: appointment._id },
          doctorId: appointment.doctorId,
          date: parsedNewDate,
          status: { $ne: 'cancelled' },
        },
        null,
        txOpts
      );
      if (conflictAppt) {
        if (useTransaction && session && session.inTransaction()) {
          await session.abortTransaction();
        }
        return res.status(409).json({
          success: false,
          code: 409,
          message: 'Selected slot is already booked.',
        });
      }

      const conflictHold = await SlotHold.findOne(
        {
          doctorId: appointment.doctorId,
          date: parsedNewDate,
          status: 'held',
          expiresAt: { $gt: now },
          patientId: { $ne: bookerId },
        },
        null,
        txOpts
      );
      if (conflictHold) {
        if (useTransaction && session && session.inTransaction()) {
          await session.abortTransaction();
        }
        return res.status(409).json({
          success: false,
          code: 409,
          message: 'Selected slot is currently held by another patient.',
        });
      }

      const updated = await Appointment.findOneAndUpdate(
        { _id: appointment._id, status: 'scheduled' },
        { $set: { date: parsedNewDate } },
        session ? { session, new: true } : { new: true }
      );

      if (!updated) {
        if (useTransaction && session && session.inTransaction()) {
          await session.abortTransaction();
        }
        return res.status(409).json({
          success: false,
          code: 409,
          message: 'Appointment was modified concurrently.',
        });
      }

      await SlotHold.updateMany(
        {
          doctorId: appointment.doctorId,
          date: oldDate,
          status: { $in: ['confirmed', 'held'] },
        },
        { $set: { status: 'released', expiresAt: new Date(0) } },
        txOpts
      );

      if (useTransaction && session) {
        await session.commitTransaction();
      }

      return res.status(200).json({
        success: true,
        message: 'Appointment rescheduled successfully.',
        data: updated,
      });
    } catch (txError) {
      if (useTransaction && session && typeof session.inTransaction === 'function' && session.inTransaction()) {
        await session.abortTransaction();
      }
      throw txError;
    } finally {
      if (session) {
        session.endSession();
      }
    }
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/appointments/admin/analytics
 * Admin-only cross-facility appointment & booking metrics.
 */
const getAdminBookingAnalytics = async (req, res, next) => {
  try {
    if (req.user?.role !== 'admin') {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Admin access required to view booking analytics.',
      });
    }

    const [statusAgg, hospitalAgg, dailyAgg] = await Promise.all([
      Appointment.aggregate([
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
          },
        },
      ]),
      Appointment.aggregate([
        {
          $group: {
            _id: '$hospitalId',
            total: { $sum: 1 },
            scheduled: {
              $sum: { $cond: [{ $eq: ['$status', 'scheduled'] }, 1, 0] },
            },
            completed: {
              $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] },
            },
            cancelled: {
              $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] },
            },
          },
        },
        { $sort: { total: -1 } },
        { $limit: 10 },
      ]),
      Appointment.aggregate([
        {
          $group: {
            _id: {
              $dateToString: {
                format: '%Y-%m-%d',
                date: '$date',
                timezone: 'Asia/Kolkata',
              },
            },
            total: { $sum: 1 },
            scheduled: {
              $sum: { $cond: [{ $eq: ['$status', 'scheduled'] }, 1, 0] },
            },
            completed: {
              $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] },
            },
            cancelled: {
              $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] },
            },
          },
        },
        { $sort: { _id: 1 } },
        { $limit: 14 },
      ]),
    ]);

    const countsByStatus = {
      scheduled: 0,
      completed: 0,
      cancelled: 0,
    };

    for (const row of statusAgg) {
      if (row._id && Object.prototype.hasOwnProperty.call(countsByStatus, row._id)) {
        countsByStatus[row._id] = row.count;
      }
    }

    const total =
      countsByStatus.scheduled + countsByStatus.completed + countsByStatus.cancelled;

    const byStatus = [
      { status: 'scheduled', label: 'Scheduled', count: countsByStatus.scheduled },
      { status: 'completed', label: 'Completed', count: countsByStatus.completed },
      { status: 'cancelled', label: 'Cancelled', count: countsByStatus.cancelled },
    ];

    const byHospital = hospitalAgg.map((h) => ({
      hospitalId: String(h._id || ''),
      total: h.total,
      scheduled: h.scheduled,
      completed: h.completed,
      cancelled: h.cancelled,
    }));

    const dailyTrend = dailyAgg.map((entry) => {
      const [y, m, d] = String(entry._id).split('-').map(Number);
      const localDate = new Date(y, (m || 1) - 1, d || 1);
      return {
        date: entry._id,
        label: localDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        total: entry.total || 0,
        scheduled: entry.scheduled || 0,
        completed: entry.completed || 0,
        cancelled: entry.cancelled || 0,
      };
    });

    return res.status(200).json({
      success: true,
      data: {
        summary: {
          total,
          scheduled: countsByStatus.scheduled,
          completed: countsByStatus.completed,
          cancelled: countsByStatus.cancelled,
        },
        byStatus,
        byHospital,
        dailyTrend,
      },
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  createAppointment,
  getHoldInternal,
  confirmPaymentInternal,
  getReviewEligibilityInternal,
  getShareEligibilityInternal,
  listCompletedAppointmentsInternal,
  evaluateReviewEligibility,
  finalizeAppointmentAndNotify,
  completeAppointment,
  finalizeAppointmentInternal,
  markReviewSubmittedInternal,
  getAppointmentsByDoctor,
  getAppointmentsByPatient,
  cancelAppointment,
  rescheduleAppointment,
  getAppointmentById,
  getCancellationEvent,
  listCancellationEvents,
  getAdminBookingAnalytics,
};
