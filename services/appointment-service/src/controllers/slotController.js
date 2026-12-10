const Appointment = require('../models/Appointment');
const SlotHold = require('../models/SlotHold');
const hospitalClient = require('../services/hospitalClient');
const consultationClient = require('../services/consultationClient');
const { resolvePatientIdentity } = require('../utils/patientIdentity');

// Standard clinical consultation slot times (30-minute intervals)
const STANDARD_SLOT_TIMES = [
  '09:00',
  '09:30',
  '10:00',
  '10:30',
  '11:00',
  '11:30',
  '12:00',
  '14:00',
  '14:30',
  '15:00',
  '15:30',
  '16:00',
  '16:30',
];

const formatTimeDisplay = (date) => {
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'UTC',
  });
};

const generateDaySlots = (dateStr) => {
  const [year, month, day] = dateStr.split('-').map(Number);
  return STANDARD_SLOT_TIMES.map((timeStr) => {
    const [hours, minutes] = timeStr.split(':').map(Number);
    const slotDate = new Date(Date.UTC(year, month - 1, day, hours, minutes, 0, 0));
    return {
      time: formatTimeDisplay(slotDate),
      rawTime: timeStr,
      datetime: slotDate.toISOString(),
      dateObj: slotDate,
    };
  });
};

/**
 * GET /api/appointments/slots
 */
const getAvailableSlots = async (req, res, next) => {
  try {
    const { doctorId, date, patientId } = req.query;

    if (!doctorId) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'doctorId query parameter is required',
      });
    }

    if (!date) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'date query parameter is required (format: YYYY-MM-DD)',
      });
    }

    let dateStr = date;
    if (date.includes('T')) {
      dateStr = date.split('T')[0];
    }

    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    if (!datePattern.test(dateStr)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'date must be in YYYY-MM-DD format',
      });
    }

    const daySlots = generateDaySlots(dateStr);
    const startOfDay = daySlots[0].dateObj;
    const endOfDay = new Date(
      Date.UTC(
        startOfDay.getUTCFullYear(),
        startOfDay.getUTCMonth(),
        startOfDay.getUTCDate(),
        23,
        59,
        59,
        999
      )
    );

    const now = new Date();

    const appointments = await Appointment.find({
      doctorId,
      date: { $gte: startOfDay, $lte: endOfDay },
      status: { $ne: 'cancelled' },
    }).lean();

    const holds = await SlotHold.find({
      doctorId,
      date: { $gte: startOfDay, $lte: endOfDay },
      status: 'held',
      expiresAt: { $gt: now },
    }).lean();

    const bookedTimeMap = new Set(
      appointments.map((a) => new Date(a.date).getTime())
    );

    const holdMap = new Map();
    for (const h of holds) {
      holdMap.set(new Date(h.date).getTime(), h);
    }

    const slots = daySlots.map((slot) => {
      const slotTimeMs = slot.dateObj.getTime();

      let status = 'available';
      let isHeldByMe = false;
      let holdId = null;
      let holdExpiresAt = null;
      let holdDetails = null;

      if (bookedTimeMap.has(slotTimeMs)) {
        status = 'booked';
      } else if (holdMap.has(slotTimeMs)) {
        const hold = holdMap.get(slotTimeMs);
        status = 'held';
        holdId = hold._id.toString();
        holdExpiresAt = hold.expiresAt;
        if (patientId && hold.patientId === patientId) {
          isHeldByMe = true;
          holdDetails = {
            amount: hold.amount,
            currency: hold.currency || 'INR',
            feeSource: hold.feeSource || 'hospital',
            priceLockedAt: hold.priceLockedAt,
            categoryId: hold.categoryId || '',
            patientName: hold.patientName || '',
            issueDescription: hold.issueDescription || '',
          };
        }
      } else {
        const clientTzOffset =
          req.query.timezoneOffset !== undefined
            ? Number(req.query.timezoneOffset)
            : now.getTimezoneOffset();
        const clientNow = new Date(now.getTime() - clientTzOffset * 60000);
        const clientTodayStr = clientNow.toISOString().split('T')[0];

        if (dateStr < clientTodayStr) {
          status = 'past';
        } else if (dateStr === clientTodayStr) {
          const clientHour = clientNow.getUTCHours();
          const clientMinute = clientNow.getUTCMinutes();
          const [slotHour, slotMinute] = slot.rawTime.split(':').map(Number);
          if (
            slotHour < clientHour ||
            (slotHour === clientHour && slotMinute <= clientMinute)
          ) {
            status = 'past';
          }
        }
      }

      return {
        time: slot.time,
        rawTime: slot.rawTime,
        datetime: slot.datetime,
        status,
        isHeldByMe,
        holdId,
        holdExpiresAt,
        ...(holdDetails ? { holdDetails } : {}),
      };
    });

    const activeSlots = slots.filter((slot) => slot.status !== 'past');

    res.status(200).json({
      success: true,
      data: {
        doctorId,
        date: dateStr,
        slots: activeSlots,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/appointments/slots/hold
 * Authenticated patient endpoint: places a 10-minute temporary hold and locks
 * the resolved consultation fee snapshot on the hold record.
 */
const holdSlot = async (req, res, next) => {
  try {
    const patientId = req.user.userId;
    const {
      patientId: bodyPatientId,
      doctorId,
      hospitalId,
      categoryId,
      date,
      patientName,
      issueDescription,
      patientType,
      dependentId,
    } = req.body || {};

    if (bodyPatientId && String(bodyPatientId) !== String(patientId)) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: Cannot place a slot hold on behalf of another user.',
      });
    }

    if (!doctorId || !hospitalId || !date) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'doctorId, hospitalId, and date are all required',
      });
    }

    const parsedDate = new Date(date);
    if (Number.isNaN(parsedDate.getTime())) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'date must be a valid ISO date/time',
      });
    }

    const now = new Date();

    if (parsedDate.getTime() <= now.getTime()) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Cannot hold a slot in the past',
      });
    }

    // 1. Check if the slot is already booked in an active appointment
    const existingAppointment = await Appointment.findOne({
      doctorId,
      date: parsedDate,
      status: { $ne: 'cancelled' },
    });

    if (existingAppointment) {
      return res.status(409).json({
        success: false,
        code: 409,
        message: 'This slot is already booked and unavailable.',
      });
    }

    // 2. Check existing active hold on this slot
    const activeHold = await SlotHold.findOne({
      doctorId,
      date: parsedDate,
      status: 'held',
      expiresAt: { $gt: now },
    });

    if (activeHold && activeHold.patientId !== patientId) {
      const secondsLeft = Math.max(
        0,
        Math.ceil((activeHold.expiresAt.getTime() - now.getTime()) / 1000)
      );
      return res.status(409).json({
        success: false,
        code: 409,
        message: `This slot is temporarily on hold by another patient. Please choose another slot or try again in ${secondsLeft} seconds.`,
        secondsRemaining: secondsLeft,
      });
    }

    // If the same patient already has a valid active hold, preserve the locked price snapshot
    if (activeHold && activeHold.patientId === patientId) {
      const secondsRemaining = Math.max(
        0,
        Math.ceil((activeHold.expiresAt.getTime() - now.getTime()) / 1000)
      );
      return res.status(200).json({
        success: true,
        message: 'Existing slot hold retrieved with locked consultation fee',
        data: {
          holdId: activeHold._id,
          doctorId: activeHold.doctorId,
          hospitalId: activeHold.hospitalId,
          categoryId: activeHold.categoryId || '',
          patientId: activeHold.patientId,
          patientName: activeHold.patientName || '',
          issueDescription: activeHold.issueDescription || '',
          date: activeHold.date,
          expiresAt: activeHold.expiresAt,
          expiresInSeconds: secondsRemaining,
          amount: activeHold.amount,
          currency: activeHold.currency || 'INR',
          feeSource: activeHold.feeSource || 'hospital',
          priceLockedAt: activeHold.priceLockedAt,
        },
      });
    }

    // 3. Resolve booking identity (SELF vs DEPENDENT) and authoritative fee
    const identity = await resolvePatientIdentity({
      bookerUserId: patientId,
      patientType: patientType || 'SELF',
      dependentId: dependentId || null,
      patientName: patientName || '',
    });

    const pricing = await hospitalClient.resolveDoctorPricing({
      hospitalId,
      categoryId,
      doctorId,
    });

    const HOLD_DURATION_MS = 10 * 60 * 1000;
    const expiresAt = new Date(now.getTime() + HOLD_DURATION_MS);

    const updateFields = {
      patientId: identity.patientId,
      bookedByUserId: identity.bookedByUserId,
      patientType: identity.patientType,
      patientUserId: identity.patientUserId,
      dependentId: identity.dependentId,
      paymentOwnerUserId: identity.paymentOwnerUserId,
      patientSnapshot: identity.patientSnapshot,
      hospitalId: String(hospitalId),
      categoryId: pricing.categoryName || categoryId || '',
      expiresAt,
      status: 'held',
      paymentStatus: pricing.amount === 0 ? 'unpaid' : 'pending',
      amount: pricing.amount,
      currency: pricing.currency || 'INR',
      feeSource: pricing.feeSource || 'hospital',
      priceLockedAt: now,
    };

    if (identity.patientName) {
      updateFields.patientName = identity.patientName;
    } else {
      updateFields.patientName = '';
    }
    if (typeof issueDescription === 'string') {
      updateFields.issueDescription = issueDescription.trim();
    } else {
      updateFields.issueDescription = '';
    }

    // 4. Atomically upsert or replace expired/released/confirmed hold for this slot
    try {
      const hold = await SlotHold.findOneAndUpdate(
        {
          doctorId,
          date: parsedDate,
          $or: [
            { expiresAt: { $lte: now } },
            { status: { $ne: 'held' } },
            { patientId },
          ],
        },
        {
          $set: updateFields,
          $setOnInsert: {
            doctorId,
            date: parsedDate,
          },
        },
        {
          new: true,
          upsert: true,
          setDefaultsOnInsert: true,
        }
      );

      return res.status(200).json({
        success: true,
        message: 'Slot held successfully for 10 minutes',
        data: {
          holdId: hold._id,
          doctorId: hold.doctorId,
          hospitalId: hold.hospitalId,
          categoryId: hold.categoryId,
          patientId: hold.patientId,
          bookedByUserId: hold.bookedByUserId || hold.patientId,
          patientType: hold.patientType || 'SELF',
          patientUserId: hold.patientUserId ?? null,
          dependentId: hold.dependentId || null,
          paymentOwnerUserId: hold.paymentOwnerUserId || hold.patientId,
          patientSnapshot: hold.patientSnapshot || null,
          patientName: hold.patientName || '',
          issueDescription: hold.issueDescription || '',
          date: hold.date,
          expiresAt: hold.expiresAt,
          expiresInSeconds: 600,
          amount: hold.amount,
          currency: hold.currency,
          feeSource: hold.feeSource,
          priceLockedAt: hold.priceLockedAt,
        },
      });
    } catch (upsertError) {
      if (upsertError.code === 11000) {
        return res.status(409).json({
          success: false,
          code: 409,
          message: 'This slot was just selected by another patient. Please choose another slot.',
        });
      }
      throw upsertError;
    }
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/appointments/slots/hold/:holdId/checkout
 * Validates patient details and active 10-minute hold, returning the locked price snapshot.
 */
const checkoutHold = async (req, res, next) => {
  try {
    const { holdId } = req.params;
    const patientId = req.user.userId;
    const {
      patientId: bodyPatientId,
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
        message: 'Forbidden: Cannot access checkout for another user.',
      });
    }

    const effectivePatientType = patientType || 'SELF';
    if (effectivePatientType === 'SELF' && (!patientName || !patientName.trim())) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Patient name is required and cannot be empty or whitespace.',
      });
    }

    const hold = await SlotHold.findById(holdId);

    if (!hold) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Slot hold record not found. Please select an available slot first.',
      });
    }

    if (hold.patientId !== patientId) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'This slot hold does not belong to your account.',
      });
    }

    const now = new Date();
    if (hold.status !== 'held' || hold.expiresAt.getTime() <= now.getTime()) {
      if (hold.status === 'held') {
        hold.status = 'expired';
        await hold.save();
      }
      return res.status(410).json({
        success: false,
        code: 410,
        message:
          'Your 10-minute slot hold has expired. The slot has been released. Please select a slot again.',
      });
    }

    const existingAppointment = await Appointment.findOne({
      doctorId: hold.doctorId,
      date: hold.date,
      status: { $ne: 'cancelled' },
    });

    if (existingAppointment) {
      return res.status(409).json({
        success: false,
        code: 409,
        message: 'This appointment slot has already been booked and is unavailable.',
      });
    }

    const resolvedIdentity = await resolvePatientIdentity({
      bookerUserId: patientId,
      patientType: patientType || hold.patientType || 'SELF',
      dependentId:
        dependentId !== undefined ? dependentId : hold.dependentId || null,
      patientName:
        (patientName && patientName.trim()) ||
        hold.patientSnapshot?.fullName ||
        hold.patientName ||
        '',
    });

    const cleanSharedReportIds = Array.isArray(sharedReportIds)
      ? Array.from(new Set(sharedReportIds.map((id) => String(id).trim()).filter(Boolean)))
      : [];

    if (cleanSharedReportIds.length > 0 && shareConsent !== true) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Explicit sharing consent is required to share medical reports.',
      });
    }

    const consentGivenAt = cleanSharedReportIds.length > 0 ? new Date() : null;
    if (cleanSharedReportIds.length > 0) {
      await consultationClient.createPendingShares({
        reportIds: cleanSharedReportIds,
        ownerUserId: resolvedIdentity.bookedByUserId,
        patientType: resolvedIdentity.patientType,
        dependentId: resolvedIdentity.dependentId,
        holdId: String(hold._id),
        doctorId: hold.doctorId,
        hospitalId: hold.hospitalId,
        consentGivenAt,
      });
    }

    hold.bookedByUserId = resolvedIdentity.bookedByUserId;
    hold.patientType = resolvedIdentity.patientType;
    hold.patientUserId = resolvedIdentity.patientUserId;
    hold.dependentId = resolvedIdentity.dependentId;
    hold.paymentOwnerUserId = resolvedIdentity.paymentOwnerUserId;
    hold.patientSnapshot = resolvedIdentity.patientSnapshot;
    hold.patientName = resolvedIdentity.patientName;
    hold.pendingSharedReportIds = cleanSharedReportIds;
    hold.shareConsentGivenAt = consentGivenAt;
    if (typeof issueDescription === 'string') {
      hold.issueDescription = issueDescription.trim();
    }
    await hold.save();

    const isFree = hold.amount === 0;

    return res.status(200).json({
      success: true,
      paymentGatewayConfigured: true,
      code: isFree ? 'FREE_CONSULTATION' : 'PAYMENT_GATEWAY_READY',
      message: isFree
        ? 'Free consultation validated. Ready to confirm.'
        : 'Slot hold and locked consultation fee validated. Ready for Razorpay checkout.',
      data: {
        holdId: hold._id,
        doctorId: hold.doctorId,
        hospitalId: hold.hospitalId,
        categoryId: hold.categoryId || '',
        patientId: hold.patientId,
        bookedByUserId: hold.bookedByUserId,
        patientType: hold.patientType,
        patientUserId: hold.patientUserId,
        dependentId: hold.dependentId,
        paymentOwnerUserId: hold.paymentOwnerUserId,
        patientSnapshot: hold.patientSnapshot,
        patientName: hold.patientName,
        pendingSharedReportIds: hold.pendingSharedReportIds || [],
        shareConsentGivenAt: hold.shareConsentGivenAt || null,
        issueDescription: hold.issueDescription,
        date: hold.date,
        expiresAt: hold.expiresAt,
        paymentStatus: hold.paymentStatus,
        amount: hold.amount,
        currency: hold.currency || 'INR',
        feeSource: hold.feeSource || 'hospital',
        priceLockedAt: hold.priceLockedAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/appointments/slots/hold/:holdId/release
 * DELETE /api/appointments/slots/hold/:holdId
 * Releases a temporary hold owned by the authenticated patient (never releases confirmed holds).
 */
const releaseHold = async (req, res, next) => {
  try {
    const { holdId } = req.params;
    const patientId = req.user.userId;

    const hold = await SlotHold.findOneAndUpdate(
      {
        _id: holdId,
        patientId,
        status: { $in: ['held', 'expired'] },
      },
      {
        $set: {
          status: 'released',
          expiresAt: new Date(0),
        },
      },
      { new: true }
    );

    if (!hold) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Active slot hold not found for your account or already finalized.',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Slot hold released successfully. The slot is now available.',
      data: {
        holdId: hold._id,
        doctorId: hold.doctorId,
        date: hold.date,
        status: hold.status,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /internal/appointments/availability/batch
 * Body: { doctorIds: string[], daysAhead?: number, timezoneOffset?: number }
 * Returns each doctor's earliest currently available slot without creating slot docs or holds.
 */
const getBatchAvailabilityInternal = async (req, res, next) => {
  try {
    const rawDoctorIds = Array.isArray(req.body?.doctorIds) ? req.body.doctorIds : [];
    const doctorIds = [...new Set(rawDoctorIds.map((id) => String(id).trim()).filter(Boolean))].slice(0, 30);

    if (doctorIds.length === 0) {
      return res.status(200).json({
        success: true,
        availability: {},
      });
    }

    const daysAhead = Math.min(14, Math.max(1, Number.parseInt(req.body?.daysAhead, 10) || 7));
    const now = new Date();
    const tzOffset =
      req.body?.timezoneOffset !== undefined && Number.isFinite(Number(req.body.timezoneOffset))
        ? Number(req.body.timezoneOffset)
        : -330; // Default Asia/Kolkata (-330 mins)

    const clientNow = new Date(now.getTime() - tzOffset * 60000);
    const clientTodayStr = clientNow.toISOString().split('T')[0];
    const clientHour = clientNow.getUTCHours();
    const clientMinute = clientNow.getUTCMinutes();

    const [startYear, startMonth, startDay] = clientTodayStr.split('-').map(Number);
    const dateStrings = [];
    for (let d = 0; d < daysAhead; d += 1) {
      const dt = new Date(Date.UTC(startYear, startMonth - 1, startDay + d));
      dateStrings.push(dt.toISOString().split('T')[0]);
    }

    const startOfWindow = new Date(Date.UTC(startYear, startMonth - 1, startDay, 0, 0, 0, 0));
    const endOfWindow = new Date(Date.UTC(startYear, startMonth - 1, startDay + daysAhead - 1, 23, 59, 59, 999));

    const [appointments, holds] = await Promise.all([
      Appointment.find({
        doctorId: { $in: doctorIds },
        date: { $gte: startOfWindow, $lte: endOfWindow },
        status: { $ne: 'cancelled' },
      })
        .select('doctorId date')
        .lean(),
      SlotHold.find({
        doctorId: { $in: doctorIds },
        date: { $gte: startOfWindow, $lte: endOfWindow },
        status: 'held',
        expiresAt: { $gt: now },
      })
        .select('doctorId date')
        .lean(),
    ]);

    const unavailableByDoctor = new Map();
    for (const id of doctorIds) {
      unavailableByDoctor.set(id, new Set());
    }
    for (const appt of appointments) {
      const set = unavailableByDoctor.get(String(appt.doctorId));
      if (set) set.add(new Date(appt.date).getTime());
    }
    for (const hold of holds) {
      const set = unavailableByDoctor.get(String(hold.doctorId));
      if (set) set.add(new Date(hold.date).getTime());
    }

    const availability = {};
    for (const doctorId of doctorIds) {
      const taken = unavailableByDoctor.get(doctorId) || new Set();
      let earliest = null;

      for (let dayOffset = 0; dayOffset < dateStrings.length; dayOffset += 1) {
        const dateStr = dateStrings[dayOffset];
        const daySlots = generateDaySlots(dateStr);

        for (const slot of daySlots) {
          const slotMs = slot.dateObj.getTime();
          if (taken.has(slotMs)) continue;

          if (dayOffset === 0) {
            const [sHour, sMinute] = slot.rawTime.split(':').map(Number);
            if (sHour < clientHour || (sHour === clientHour && sMinute <= clientMinute)) {
              continue;
            }
          }

          earliest = {
            datetime: slot.datetime,
            date: dateStr,
            time: slot.time,
            rawTime: slot.rawTime,
            daysFromToday: dayOffset,
          };
          break;
        }

        if (earliest) break;
      }

      availability[doctorId] = earliest;
    }

    return res.status(200).json({
      success: true,
      availability,
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getAvailableSlots,
  holdSlot,
  checkoutHold,
  releaseHold,
  generateDaySlots,
  getBatchAvailabilityInternal,
};
