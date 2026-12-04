const Consultation = require('../models/Consultation');
const FollowUpReminder = require('../models/FollowUpReminder');
const ConsultationAuditLog = require('../models/ConsultationAuditLog');
const OutboxEvent = require('../models/OutboxEvent');
const appointmentClient = require('./appointmentClient');
const hospitalClient = require('./hospitalClient');
const {
  validateDraftPayload,
  validateCompletionPayload,
} = require('../validators/consultationValidator');
const {
  computeScheduledAtUtc,
  getDefaultTimeZone,
  getDefaultReminderTime,
} = require('../utils/timezone');
const { AppError } = require('../middleware/errorHandler');

async function recordAudit({
  consultationId,
  appointmentId,
  actorId,
  actorRole,
  action,
  version = 1,
  metadata = {},
}) {
  try {
    await ConsultationAuditLog.create({
      consultationId: String(consultationId),
      appointmentId: String(appointmentId),
      actorId: String(actorId),
      actorRole,
      action,
      version,
      metadata,
    });
  } catch (err) {
    console.error('[AuditLog] Failed to record audit entry:', err.message);
  }
}

/**
 * Idempotently initializes or returns an existing Consultation for an appointmentId.
 */
async function initializeConsultation({
  appointmentId,
  patientId,
  doctorId,
  hospitalId,
  categoryId = '',
  appointmentSnapshot = {},
}) {
  if (!appointmentId || !patientId || !doctorId || !hospitalId) {
    throw new AppError(
      'appointmentId, patientId, doctorId, and hospitalId are required.',
      400
    );
  }

  const existing = await Consultation.findOne({ appointmentId: String(appointmentId) });
  if (existing) {
    return existing;
  }

  let hospSummary = null;
  if (!appointmentSnapshot.hospitalName || !appointmentSnapshot.doctorName) {
    hospSummary = await hospitalClient.getHospitalSummary(hospitalId, doctorId);
  }

  const defaultTz = hospSummary?.timezone || getDefaultTimeZone();

  const snapshot = {
    doctorName: appointmentSnapshot.doctorName || hospSummary?.doctorName || '',
    doctorSpecialization:
      appointmentSnapshot.doctorSpecialization ||
      hospSummary?.doctorSpecialization ||
      categoryId ||
      'General Medicine',
    doctorRegistrationNumber: appointmentSnapshot.doctorRegistrationNumber || '',
    patientName: appointmentSnapshot.patientName || '',
    hospitalName: appointmentSnapshot.hospitalName || hospSummary?.hospitalName || '',
    categoryName:
      appointmentSnapshot.categoryName ||
      categoryId ||
      hospSummary?.doctorSpecialization ||
      'General Medicine',
    appointmentStartAt: appointmentSnapshot.appointmentStartAt || null,
    appointmentEndAt: appointmentSnapshot.appointmentEndAt || null,
  };

  try {
    const created = await Consultation.create({
      appointmentId: String(appointmentId),
      patientId: String(patientId),
      doctorId: String(doctorId),
      hospitalId: String(hospitalId),
      categoryId: String(categoryId || snapshot.categoryName || ''),
      status: 'DRAFT',
      version: 1,
      followUp: {
        required: false,
        revisitDate: null,
        timezone: defaultTz,
        reason: '',
        instructions: '',
        reminderScheduledAt: null,
      },
      appointmentSnapshot: snapshot,
      startedAt: new Date(),
    });

    await recordAudit({
      consultationId: created._id,
      appointmentId: created.appointmentId,
      actorId: doctorId,
      actorRole: 'doctor',
      action: 'CREATED',
      version: 1,
    });
    await recordAudit({
      consultationId: created._id,
      appointmentId: created.appointmentId,
      actorId: doctorId,
      actorRole: 'doctor',
      action: 'CHECKED_IN',
      version: 1,
    });

    return created;
  } catch (err) {
    if (err.code === 11000) {
      return Consultation.findOne({ appointmentId: String(appointmentId) });
    }
    throw err;
  }
}

/**
 * Retrieves a consultation by appointmentId for the assigned doctor.
 */
async function getConsultationByAppointmentForDoctor({ appointmentId, doctorId }) {
  const consultation = await Consultation.findOne({ appointmentId: String(appointmentId) });
  if (!consultation) {
    throw new AppError('Consultation record not found for this appointment.', 404);
  }
  if (String(consultation.doctorId) !== String(doctorId)) {
    throw new AppError('Forbidden: You are not authorized to access this consultation.', 403);
  }
  return consultation;
}

/**
 * Retrieves a consultation by ID for the assigned doctor.
 */
async function getConsultationByIdForDoctor({ consultationId, doctorId }) {
  const consultation = await Consultation.findById(consultationId);
  if (!consultation) {
    throw new AppError('Consultation record not found.', 404);
  }
  if (String(consultation.doctorId) !== String(doctorId)) {
    throw new AppError('Forbidden: You are not authorized to access this consultation.', 403);
  }
  return consultation;
}

/**
 * Saves consultation draft with optimistic concurrency control (`expectedVersion`).
 */
async function saveDraft({ consultationId, doctorId, payload = {}, expectedVersion }) {
  const existing = await Consultation.findById(consultationId);
  if (!existing) {
    throw new AppError('Consultation record not found.', 404);
  }
  if (String(existing.doctorId) !== String(doctorId)) {
    throw new AppError('Forbidden: You cannot modify another doctor consultation.', 403);
  }
  if (existing.status !== 'DRAFT') {
    throw new AppError(
      `Cannot edit draft: consultation is already in "${existing.status}" state.`,
      409,
      'CONSULTATION_NOT_EDITABLE'
    );
  }

  const validation = validateDraftPayload(payload);
  if (!validation.valid) {
    throw new AppError(validation.errors.join(' '), 400, 'VALIDATION_ERROR');
  }

  const query = {
    _id: existing._id,
    status: 'DRAFT',
  };
  if (expectedVersion !== undefined && expectedVersion !== null) {
    query.version = Number(expectedVersion);
  }

  const updated = await Consultation.findOneAndUpdate(
    query,
    {
      $set: validation.data,
      $inc: { version: 1 },
    },
    { new: true }
  );

  if (!updated) {
    throw new AppError(
      'This consultation was updated elsewhere. Please reload the latest draft before saving.',
      409,
      'VERSION_CONFLICT'
    );
  }

  await recordAudit({
    consultationId: updated._id,
    appointmentId: updated.appointmentId,
    actorId: doctorId,
    actorRole: 'doctor',
    action: 'DRAFT_SAVED',
    version: updated.version,
  });

  return updated;
}

/**
 * Processes durable outbox events for a finalizing/completed consultation.
 */
async function processOutboxEvent(event) {
  if (event.eventType === 'COMPLETE_APPOINTMENT') {
    await appointmentClient.markConsultationCompleted(event.appointmentId, {
      consultationId: event.consultationId,
      doctorId: event.payload?.doctorId,
      completedAt: event.payload?.completedAt,
    });

    const publishedAt = new Date();
    const completed = await Consultation.findOneAndUpdate(
      { _id: event.consultationId, status: { $in: ['FINALIZING', 'COMPLETED'] } },
      {
        $set: {
          status: 'COMPLETED',
          publishedAt,
        },
      },
      { new: true }
    );

    if (completed) {
      await recordAudit({
        consultationId: completed._id,
        appointmentId: completed.appointmentId,
        actorId: event.payload?.doctorId || completed.doctorId,
        actorRole: 'doctor',
        action: 'COMPLETED',
        version: completed.version,
      });
      await recordAudit({
        consultationId: completed._id,
        appointmentId: completed.appointmentId,
        actorId: 'system',
        actorRole: 'system',
        action: 'PUBLISHED',
        version: completed.version,
      });
    }
  } else if (event.eventType === 'SEND_COMPLETION_NOTIFICATION') {
    await appointmentClient.createNotification({
      recipientId: event.payload.patientId,
      recipientRole: 'patient',
      appointmentId: event.appointmentId,
      type: 'CONSULTATION_COMPLETED',
      title: 'Consultation Completed',
      message: 'Your consultation has been completed. Your medical record is now available.',
      details: {
        consultationId: event.consultationId,
        hospitalId: event.payload.hospitalId,
        doctorId: event.payload.doctorId,
        actionLabel: 'View Medical Record',
        actionUrl: `/patient/medical-records/${event.consultationId}`,
      },
      deduplicationKey: `consultation_completed_${event.consultationId}`,
    });
  } else if (event.eventType === 'SEND_REVIEW_REQUEST') {
    const finalized = await Consultation.exists({
      _id: event.consultationId, status: 'COMPLETED', publishedAt: { $type: 'date' },
    });
    if (!finalized) throw new Error('Waiting for consultation publication.');
    await appointmentClient.createNotification({
      recipientId: event.payload.patientId,
      recipientRole: 'patient',
      appointmentId: event.appointmentId,
      type: 'REVIEW_REQUEST',
      title: 'How was your consultation?',
      message: 'Your appointment has been completed. Share your experience by rating your doctor.',
      details: {
        actionLabel: 'Write a Review',
        actionUrl: '/patient?review=' + encodeURIComponent(event.appointmentId),
      },
      deduplicationKey: 'review_request_' + event.appointmentId,
    });
  }

  await OutboxEvent.findByIdAndUpdate(event._id, {
    $set: {
      status: 'PROCESSED',
      processedAt: new Date(),
      lastError: null,
    },
    $inc: { attempts: 1 },
  });
}

/**
 * Completes and publishes a consultation durably & idempotently.
 */
async function completeConsultation({ consultationId, doctorId, payload = null, now = new Date() }) {
  const existing = await Consultation.findById(consultationId);
  if (!existing) {
    throw new AppError('Consultation record not found.', 404);
  }
  if (String(existing.doctorId) !== String(doctorId)) {
    throw new AppError('Forbidden: You cannot complete another doctor consultation.', 403);
  }

  if (existing.status === 'COMPLETED') {
    return {
      consultation: existing,
      alreadyCompleted: true,
      pendingSync: false,
    };
  }

  let targetDoc = existing;

  // Apply final form updates if provided while still in DRAFT
  if (existing.status === 'DRAFT' && payload && typeof payload === 'object') {
    const draftVal = validateDraftPayload(payload);
    if (!draftVal.valid) {
      throw new AppError(draftVal.errors.join(' '), 400, 'VALIDATION_ERROR');
    }
    const mergedObj = {
      ...existing.toObject(),
      ...draftVal.data,
      followUp: draftVal.data.followUp || existing.followUp,
      vitals: draftVal.data.vitals || existing.vitals,
    };
    const compVal = validateCompletionPayload(mergedObj, { now });
    if (!compVal.valid) {
      throw new AppError(compVal.errors.join(' '), 400, 'VALIDATION_ERROR');
    }

    targetDoc = await Consultation.findOneAndUpdate(
      { _id: existing._id, status: 'DRAFT' },
      { $set: draftVal.data, $inc: { version: 1 } },
      { new: true }
    );
    if (!targetDoc) {
      targetDoc = await Consultation.findById(existing._id);
    }
  } else if (existing.status === 'DRAFT') {
    const compVal = validateCompletionPayload(existing.toObject(), { now });
    if (!compVal.valid) {
      throw new AppError(compVal.errors.join(' '), 400, 'VALIDATION_ERROR');
    }
  }

  if (targetDoc.status === 'COMPLETED') {
    return {
      consultation: targetDoc,
      alreadyCompleted: true,
      pendingSync: false,
    };
  }

  // Compute follow-up reminder schedule if enabled
  const completedAt = targetDoc.completedAt || now;
  let reminderScheduledAt = null;
  if (targetDoc.followUp?.required && targetDoc.followUp?.revisitDate) {
    const tz = targetDoc.followUp.timezone || getDefaultTimeZone();
    reminderScheduledAt = computeScheduledAtUtc(
      targetDoc.followUp.revisitDate,
      getDefaultReminderTime(),
      tz
    );
  }

  // Transition DRAFT -> FINALIZING atomically
  const finalizingDoc = await Consultation.findOneAndUpdate(
    { _id: targetDoc._id, status: { $in: ['DRAFT', 'FINALIZING'] } },
    {
      $set: {
        status: 'FINALIZING',
        completedAt,
        'followUp.reminderScheduledAt': reminderScheduledAt,
      },
    },
    { new: true }
  );

  await recordAudit({
    consultationId: finalizingDoc._id,
    appointmentId: finalizingDoc.appointmentId,
    actorId: doctorId,
    actorRole: 'doctor',
    action: 'FINALIZATION_STARTED',
    version: finalizingDoc.version,
  });

  // Create persistent FollowUpReminder if required (idempotent on idempotencyKey)
  if (finalizingDoc.followUp?.required && finalizingDoc.followUp?.revisitDate && reminderScheduledAt) {
    const idempotencyKey = `followup_${finalizingDoc._id}`;
    await FollowUpReminder.findOneAndUpdate(
      { idempotencyKey },
      {
        $setOnInsert: {
          consultationId: String(finalizingDoc._id),
          appointmentId: finalizingDoc.appointmentId,
          patientId: finalizingDoc.patientId,
          doctorId: finalizingDoc.doctorId,
          hospitalId: finalizingDoc.hospitalId,
          revisitDate: finalizingDoc.followUp.revisitDate,
          timezone: finalizingDoc.followUp.timezone || getDefaultTimeZone(),
          scheduledAt: reminderScheduledAt,
          status: 'PENDING',
          idempotencyKey,
        },
      },
      { upsert: true, new: true }
    );
  }

  // Create durable outbox events for Appointment completion & notification
  const completeEvtKey = `complete_appt_${finalizingDoc._id}`;
  const notifEvtKey = `notify_complete_${finalizingDoc._id}`;

  const [completeEvt, notifEvt] = await Promise.all([
    OutboxEvent.findOneAndUpdate(
      { eventKey: completeEvtKey },
      {
        $setOnInsert: {
          eventKey: completeEvtKey,
          eventType: 'COMPLETE_APPOINTMENT',
          consultationId: String(finalizingDoc._id),
          appointmentId: finalizingDoc.appointmentId,
          payload: {
            doctorId: finalizingDoc.doctorId,
            completedAt: completedAt.toISOString(),
          },
          status: 'PENDING',
        },
      },
      { upsert: true, new: true }
    ),
    OutboxEvent.findOneAndUpdate(
      { eventKey: notifEvtKey },
      {
        $setOnInsert: {
          eventKey: notifEvtKey,
          eventType: 'SEND_COMPLETION_NOTIFICATION',
          consultationId: String(finalizingDoc._id),
          appointmentId: finalizingDoc.appointmentId,
          payload: {
            patientId: finalizingDoc.patientId,
            doctorId: finalizingDoc.doctorId,
            hospitalId: finalizingDoc.hospitalId,
          },
          status: 'PENDING',
        },
      },
      { upsert: true, new: true }
    ),
    OutboxEvent.findOneAndUpdate(
      { eventKey: 'notify_review_' + finalizingDoc._id },
      {
        $setOnInsert: {
          eventType: 'SEND_REVIEW_REQUEST',
          consultationId: String(finalizingDoc._id),
          appointmentId: finalizingDoc.appointmentId,
          payload: { patientId: finalizingDoc.patientId },
          status: 'PENDING',
        },
      },
      { upsert: true, new: true }
    ),
  ]);

  let pendingSync = false;

  // Execute Appointment Service completion synchronously; recover via OutboxWorker if unavailable
  if (completeEvt.status !== 'PROCESSED') {
    try {
      await processOutboxEvent(completeEvt);
    } catch (err) {
      pendingSync = true;
      await OutboxEvent.findByIdAndUpdate(completeEvt._id, {
        $set: {
          status: 'PENDING',
          nextRetryAt: new Date(Date.now() + 15000),
          lastError: err.message,
        },
        $inc: { attempts: 1 },
      });
    }
  }

  // Notification delivery is isolated; failures retry via OutboxWorker without blocking completion
  if (!pendingSync && notifEvt.status !== 'PROCESSED') {
    try {
      await processOutboxEvent(notifEvt);
    } catch (err) {
      await OutboxEvent.findByIdAndUpdate(notifEvt._id, {
        $set: {
          status: 'PENDING',
          nextRetryAt: new Date(Date.now() + 15000),
          lastError: err.message,
        },
        $inc: { attempts: 1 },
      });
    }
  }

  const finalDoc = await Consultation.findById(finalizingDoc._id);

  return {
    consultation: finalDoc,
    alreadyCompleted: false,
    pendingSync,
  };
}

/**
 * Controlled amendment of a COMPLETED consultation record.
 * Preserves full prior snapshot, records reason + timestamp, and increments version.
 */
async function amendConsultation({ consultationId, doctorId, reason, updates = {}, now = new Date() }) {
  if (!reason || typeof reason !== 'string' || reason.trim().length < 5) {
    throw new AppError(
      'An amendment reason of at least 5 characters is required.',
      400,
      'AMENDMENT_REASON_REQUIRED'
    );
  }

  const existing = await Consultation.findById(consultationId);
  if (!existing) {
    throw new AppError('Consultation record not found.', 404);
  }
  if (String(existing.doctorId) !== String(doctorId)) {
    throw new AppError('Forbidden: Only the assigned doctor can amend this record.', 403);
  }
  if (existing.status !== 'COMPLETED') {
    throw new AppError(
      'Only completed consultation records can be amended.',
      409,
      'INVALID_STATUS_FOR_AMENDMENT'
    );
  }

  const validation = validateDraftPayload(updates);
  if (!validation.valid) {
    throw new AppError(validation.errors.join(' '), 400, 'VALIDATION_ERROR');
  }

  const mergedObj = {
    ...existing.toObject(),
    ...validation.data,
    followUp: validation.data.followUp || existing.followUp,
    vitals: validation.data.vitals || existing.vitals,
  };

  const compVal = validateCompletionPayload(mergedObj, { now });
  if (!compVal.valid) {
    throw new AppError(compVal.errors.join(' '), 400, 'VALIDATION_ERROR');
  }

  const previousData = {
    symptoms: existing.symptoms,
    diagnosis: existing.diagnosis,
    diagnosisStatus: existing.diagnosisStatus,
    vitals: existing.vitals,
    noMedicationPrescribed: existing.noMedicationPrescribed,
    prescriptions: existing.prescriptions,
    recommendedTests: existing.recommendedTests,
    medicalAdvice: existing.medicalAdvice,
    followUp: existing.followUp,
  };

  const newVersion = existing.version + 1;
  const updateFields = { ...validation.data };

  // Handle follow-up reminder rescheduling/cancellation on amendment
  const newFollowUp = updateFields.followUp;
  if (newFollowUp) {
    if (!newFollowUp.required) {
      await FollowUpReminder.updateMany(
        { consultationId: String(existing._id), status: { $in: ['PENDING', 'FAILED'] } },
        { $set: { status: 'CANCELLED', lastError: 'Cancelled via consultation amendment' } }
      );
      updateFields.followUp.reminderScheduledAt = null;
    } else if (newFollowUp.revisitDate) {
      const tz = newFollowUp.timezone || getDefaultTimeZone();
      const scheduledAt = computeScheduledAtUtc(
        newFollowUp.revisitDate,
        getDefaultReminderTime(),
        tz
      );
      updateFields.followUp.reminderScheduledAt = scheduledAt;

      // Cancel old unsent reminders and schedule new one
      await FollowUpReminder.updateMany(
        { consultationId: String(existing._id), status: { $in: ['PENDING', 'FAILED'] } },
        { $set: { status: 'CANCELLED', lastError: 'Rescheduled via consultation amendment' } }
      );

      const newKey = `followup_${existing._id}_v${newVersion}`;
      await FollowUpReminder.findOneAndUpdate(
        { idempotencyKey: newKey },
        {
          $setOnInsert: {
            consultationId: String(existing._id),
            appointmentId: existing.appointmentId,
            patientId: existing.patientId,
            doctorId: existing.doctorId,
            hospitalId: existing.hospitalId,
            revisitDate: newFollowUp.revisitDate,
            timezone: tz,
            scheduledAt,
            status: 'PENDING',
            idempotencyKey: newKey,
          },
        },
        { upsert: true, new: true }
      );
    }
  }

  const amended = await Consultation.findByIdAndUpdate(
    existing._id,
    {
      $set: updateFields,
      $push: {
        amendments: {
          version: existing.version,
          amendedBy: String(doctorId),
          amendedAt: now,
          reason: reason.trim(),
          previousData,
        },
      },
      $inc: { version: 1 },
    },
    { new: true }
  );

  await recordAudit({
    consultationId: amended._id,
    appointmentId: amended.appointmentId,
    actorId: doctorId,
    actorRole: 'doctor',
    action: 'AMENDED',
    version: amended.version,
    metadata: { reason: reason.trim() },
  });

  return amended;
}

/**
 * Patient medical records listing (only COMPLETED / published records owned by patientId).
 */
async function getPatientMedicalRecords({
  patientId,
  page = 1,
  limit = 10,
  search = '',
  category = '',
  fromDate = '',
  toDate = '',
}) {
  const safePage = Math.max(1, parseInt(page, 10) || 1);
  const safeLimit = Math.min(50, Math.max(1, parseInt(limit, 10) || 10));
  const skip = (safePage - 1) * safeLimit;

  const filter = {
    patientId: String(patientId),
    status: 'COMPLETED',
    publishedAt: { $ne: null },
  };

  if (category) {
    filter.$or = [
      { categoryId: { $regex: category, $options: 'i' } },
      { 'appointmentSnapshot.categoryName': { $regex: category, $options: 'i' } },
    ];
  }

  if (search) {
    const regex = { $regex: search, $options: 'i' };
    filter.$and = [
      ...(filter.$and || []),
      {
        $or: [
          { 'appointmentSnapshot.doctorName': regex },
          { 'appointmentSnapshot.hospitalName': regex },
          { 'appointmentSnapshot.categoryName': regex },
        ],
      },
    ];
  }

  if (fromDate || toDate) {
    filter.completedAt = {};
    if (fromDate) filter.completedAt.$gte = new Date(fromDate);
    if (toDate) {
      const end = new Date(toDate);
      end.setUTCHours(23, 59, 59, 999);
      filter.completedAt.$lte = end;
    }
  }

  const [records, total, allCompleted] = await Promise.all([
    Consultation.find(filter)
      .sort({ completedAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .lean(),
    Consultation.countDocuments(filter),
    Consultation.find({
      patientId: String(patientId),
      status: 'COMPLETED',
      publishedAt: { $ne: null },
    })
      .select('completedAt prescriptions noMedicationPrescribed followUp')
      .sort({ completedAt: -1 })
      .lean(),
  ]);

  const todayStr = new Date().toISOString().split('T')[0];
  const summary = {
    totalConsultations: allCompleted.length,
    upcomingFollowUps: allCompleted.filter(
      (r) => r.followUp?.required && r.followUp?.revisitDate >= todayStr
    ).length,
    latestConsultationAt: allCompleted[0]?.completedAt || null,
    availablePrescriptions: allCompleted.filter(
      (r) => !r.noMedicationPrescribed && (r.prescriptions || []).length > 0
    ).length,
  };

  return {
    records,
    total,
    page: safePage,
    pages: Math.ceil(total / safeLimit) || 1,
    summary,
  };
}

/**
 * Retrieves a single published medical record for the owning patient.
 */
async function getPatientMedicalRecordById({ consultationId, patientId }) {
  const consultation = await Consultation.findById(consultationId).lean();
  if (!consultation) {
    throw new AppError('Medical record not found.', 404);
  }
  if (String(consultation.patientId) !== String(patientId)) {
    throw new AppError('Forbidden: You are not authorized to access this medical record.', 403);
  }
  if (consultation.status !== 'COMPLETED' || !consultation.publishedAt) {
    throw new AppError(
      'This consultation is not yet completed and published.',
      403,
      'RECORD_NOT_PUBLISHED'
    );
  }

  await recordAudit({
    consultationId: consultation._id,
    appointmentId: consultation.appointmentId,
    actorId: patientId,
    actorRole: 'patient',
    action: 'RECORD_ACCESSED',
    version: consultation.version,
  });

  return consultation;
}

module.exports = {
  recordAudit,
  initializeConsultation,
  getConsultationByAppointmentForDoctor,
  getConsultationByIdForDoctor,
  saveDraft,
  processOutboxEvent,
  completeConsultation,
  amendConsultation,
  getPatientMedicalRecords,
  getPatientMedicalRecordById,
};
