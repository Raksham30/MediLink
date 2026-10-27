const Appointment = require('../models/Appointment');
const SlotHold = require('../models/SlotHold');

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

/**
 * Format a Date object into "09:00 AM" display string.
 */
const formatTimeDisplay = (date) => {
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'UTC',
  });
};

/**
 * Helper to build slot date-time objects for a given calendar date string (YYYY-MM-DD).
 */
const generateDaySlots = (dateStr) => {
  const [year, month, day] = dateStr.split('-').map(Number);
  return STANDARD_SLOT_TIMES.map((timeStr) => {
    const [hours, minutes] = timeStr.split(':').map(Number);
    // Create consistent UTC datetime for slot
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
 * Returns all slots for a doctor on a given date with availability status:
 * 'available' | 'held' | 'booked' | 'past'
 *
 * Query params:
 *   doctorId (required)
 *   date (required, YYYY-MM-DD or ISO string)
 *   patientId (optional, identifies if hold belongs to requesting patient)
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

    // Normalize date string to YYYY-MM-DD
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

    // 1. Fetch all active appointments for this doctor on this day
    const appointments = await Appointment.find({
      doctorId,
      date: { $gte: startOfDay, $lte: endOfDay },
      status: { $ne: 'cancelled' },
    }).lean();

    // 2. Fetch all active holds for this doctor on this day
    const holds = await SlotHold.find({
      doctorId,
      date: { $gte: startOfDay, $lte: endOfDay },
      status: 'held',
      expiresAt: { $gt: now },
    }).lean();

    // Map booked datetimes (in ms) for instant O(1) lookup
    const bookedTimeMap = new Set(
      appointments.map((a) => new Date(a.date).getTime())
    );

    // Map active holds by datetime (in ms)
    const holdMap = new Map();
    for (const h of holds) {
      holdMap.set(new Date(h.date).getTime(), h);
    }

    // Determine status for each slot
    const slots = daySlots.map((slot) => {
      const slotTimeMs = slot.dateObj.getTime();

      let status = 'available';
      let isHeldByMe = false;
      let holdId = null;
      let holdExpiresAt = null;

      if (bookedTimeMap.has(slotTimeMs)) {
        status = 'booked';
      } else if (holdMap.has(slotTimeMs)) {
        const hold = holdMap.get(slotTimeMs);
        status = 'held';
        holdId = hold._id.toString();
        holdExpiresAt = hold.expiresAt;
        if (patientId && hold.patientId === patientId) {
          isHeldByMe = true;
        }
      } else {
        // Compare slot calendar date and rawTime with current time in client's local timezone
        const clientTzOffset = req.query.timezoneOffset !== undefined ? Number(req.query.timezoneOffset) : now.getTimezoneOffset();
        // Client's current local date and time
        const clientNow = new Date(now.getTime() - clientTzOffset * 60000);
        const clientTodayStr = clientNow.toISOString().split('T')[0];
        
        if (dateStr < clientTodayStr) {
          status = 'past';
        } else if (dateStr === clientTodayStr) {
          const clientHour = clientNow.getUTCHours();
          const clientMinute = clientNow.getUTCMinutes();
          const [slotHour, slotMinute] = slot.rawTime.split(':').map(Number);
          if (slotHour < clientHour || (slotHour === clientHour && slotMinute <= clientMinute)) {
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
      };
    });

    // Exclude unbooked slots that have already passed (keep booked/held, remove unbooked past slots)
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
 * Places a 5-minute temporary hold on a slot for a patient.
 *
 * Body: { patientId, doctorId, hospitalId, date }
 */
const holdSlot = async (req, res, next) => {
  try {
    const {
      patientId,
      doctorId,
      hospitalId,
      date,
      patientName,
      issueDescription,
    } = req.body;

    if (!patientId || !doctorId || !hospitalId || !date) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'patientId, doctorId, hospitalId, and date are all required',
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

    // Validate slot is not in the past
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

    // 2. Check if the slot is currently held by another patient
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

    // 3. 10-minute hold expiry
    const HOLD_DURATION_MS = 10 * 60 * 1000;
    const expiresAt = new Date(now.getTime() + HOLD_DURATION_MS);

    const updateFields = {
      patientId,
      hospitalId,
      expiresAt,
      status: 'held',
    };

    if (patientName && patientName.trim()) {
      updateFields.patientName = patientName.trim();
    }
    if (typeof issueDescription === 'string') {
      updateFields.issueDescription = issueDescription.trim();
    }

    // 4. Atomically upsert or refresh the hold for this patient
    try {
      const hold = await SlotHold.findOneAndUpdate(
        {
          doctorId,
          date: parsedDate,
          $or: [
            { expiresAt: { $lte: now } }, // previous hold expired
            { status: { $ne: 'held' } },   // previous hold was released or confirmed
            { patientId: patientId },      // same patient extending/re-holding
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
          patientId: hold.patientId,
          patientName: hold.patientName || '',
          issueDescription: hold.issueDescription || '',
          date: hold.date,
          expiresAt: hold.expiresAt,
          expiresInSeconds: 600,
        },
      });
    } catch (upsertError) {
      // E11000 duplicate key error means another concurrent request won the slot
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
 * Validates patient details and active 10-minute hold before payment initiation.
 * Integrates cleanly with future payment gateways without falsely reporting
 * payment success or confirming un-paid appointments.
 *
 * Body: { patientId, patientName, issueDescription? }
 */
const checkoutHold = async (req, res, next) => {
  try {
    const { holdId } = req.params;
    const { patientId, patientName, issueDescription } = req.body;

    if (!patientId) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'patientId is required',
      });
    }

    // Patient name is mandatory and cannot be empty or whitespace-only
    if (!patientName || !patientName.trim()) {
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
        message: 'Your 10-minute slot hold has expired. The slot has been released. Please select a slot again.',
      });
    }

    // Verify slot is not already booked by an active appointment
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

    // Persist patient details on the hold record
    hold.patientName = patientName.trim();
    if (typeof issueDescription === 'string') {
      hold.issueDescription = issueDescription.trim();
    }
    await hold.save();

    // Check payment gateway status (currently not configured)
    const isGatewayConfigured = process.env.PAYMENT_GATEWAY_CONFIGURED === 'true';

    return res.status(200).json({
      success: true,
      paymentGatewayConfigured: isGatewayConfigured,
      code: isGatewayConfigured ? 'PAYMENT_GATEWAY_READY' : 'PAYMENT_GATEWAY_NOT_CONFIGURED',
      message: isGatewayConfigured
        ? 'Payment gateway ready.'
        : 'Payment gateway integration is not yet configured. Your slot hold and patient details have been validated and saved.',
      data: {
        holdId: hold._id,
        doctorId: hold.doctorId,
        hospitalId: hold.hospitalId,
        patientId: hold.patientId,
        patientName: hold.patientName,
        issueDescription: hold.issueDescription,
        date: hold.date,
        expiresAt: hold.expiresAt,
        paymentStatus: 'pending',
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/appointments/slots/hold/:holdId/release
 * DELETE /api/appointments/slots/hold/:holdId
 * Explicitly releases a temporary hold, making the slot available immediately.
 */
const releaseHold = async (req, res, next) => {
  try {
    const { holdId } = req.params;
    const patientId = req.body?.patientId || req.query?.patientId;

    const query = { _id: holdId };
    if (patientId) {
      query.patientId = patientId;
    }

    const hold = await SlotHold.findOneAndUpdate(
      query,
      {
        $set: {
          status: 'released',
          expiresAt: new Date(0), // immediately expired
        },
      },
      { new: true }
    );

    if (!hold) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Slot hold not found or already released.',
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

module.exports = {
  getAvailableSlots,
  holdSlot,
  checkoutHold,
  releaseHold,
  generateDaySlots,
};
