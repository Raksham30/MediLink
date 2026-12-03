const {
  isValidTimeZone,
  getDefaultTimeZone,
  getDateStringInTimeZone,
} = require('../utils/timezone');

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function validateVitals(vitals) {
  if (!vitals || typeof vitals !== 'object') {
    return { valid: true, value: {} };
  }

  const errors = [];
  const sanitized = {};

  const numericChecks = [
    { key: 'temperature', min: 25, max: 46, unitAware: true, label: 'Temperature' },
    { key: 'bloodPressureSystolic', min: 40, max: 300, label: 'Systolic BP' },
    { key: 'bloodPressureDiastolic', min: 20, max: 200, label: 'Diastolic BP' },
    { key: 'heartRate', min: 20, max: 260, label: 'Heart rate' },
    { key: 'oxygenSaturation', min: 40, max: 100, label: 'Oxygen saturation' },
    { key: 'weight', min: 0.5, max: 500, label: 'Weight' },
    { key: 'height', min: 20, max: 280, label: 'Height' },
  ];

  const tempUnit = vitals.temperatureUnit === 'C' ? 'C' : 'F';
  sanitized.temperatureUnit = tempUnit;

  for (const check of numericChecks) {
    const raw = vitals[check.key];
    if (raw === null || raw === undefined || raw === '') {
      sanitized[check.key] = null;
      continue;
    }

    const num = Number(raw);
    if (!Number.isFinite(num)) {
      errors.push(`${check.label} must be a valid number.`);
      continue;
    }

    let min = check.min;
    let max = check.max;
    if (check.key === 'temperature' && tempUnit === 'F') {
      min = 80;
      max = 115;
    }

    if (num < min || num > max) {
      errors.push(`${check.label} must be between ${min} and ${max}.`);
      continue;
    }

    sanitized[check.key] = num;
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, value: sanitized };
}

function sanitizePrescriptions(list) {
  if (!Array.isArray(list)) return [];
  return list.map((item) => ({
    medicineName: String(item?.medicineName || '').trim(),
    strength: String(item?.strength || '').trim(),
    dosage: String(item?.dosage || '').trim(),
    frequency: String(item?.frequency || '').trim(),
    route: String(item?.route || 'Oral').trim() || 'Oral',
    duration: String(item?.duration || '').trim(),
    mealTiming: String(item?.mealTiming || 'After food').trim() || 'After food',
    instructions: String(item?.instructions || '').trim(),
  }));
}

function sanitizeRecommendedTests(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((t) => ({
      testName: String(t?.testName || '').trim(),
      instructions: String(t?.instructions || '').trim(),
      notes: String(t?.notes || '').trim(),
    }))
    .filter((t) => t.testName.length > 0);
}

/**
 * Validates clinical payload for draft save (permissive on incomplete fields, strict on types/ranges).
 */
function validateDraftPayload(body = {}) {
  const errors = [];
  const data = {};

  if (body.symptoms !== undefined) {
    data.symptoms = String(body.symptoms || '').trim();
  }
  if (body.diagnosis !== undefined) {
    data.diagnosis = String(body.diagnosis || '').trim();
  }
  if (body.diagnosisStatus !== undefined) {
    const allowed = ['PENDING', 'PROVISIONAL', 'CONFIRMED'];
    if (!allowed.includes(body.diagnosisStatus)) {
      errors.push('diagnosisStatus must be PENDING, PROVISIONAL, or CONFIRMED.');
    } else {
      data.diagnosisStatus = body.diagnosisStatus;
    }
  }
  if (body.vitals !== undefined) {
    const vitalsCheck = validateVitals(body.vitals);
    if (!vitalsCheck.valid) {
      errors.push(...vitalsCheck.errors);
    } else {
      data.vitals = vitalsCheck.value;
    }
  }
  if (body.noMedicationPrescribed !== undefined) {
    data.noMedicationPrescribed = Boolean(body.noMedicationPrescribed);
  }
  if (body.prescriptions !== undefined) {
    data.prescriptions = sanitizePrescriptions(body.prescriptions);
  }
  if (body.recommendedTests !== undefined) {
    data.recommendedTests = sanitizeRecommendedTests(body.recommendedTests);
  }
  if (body.medicalAdvice !== undefined) {
    data.medicalAdvice = String(body.medicalAdvice || '').trim();
  }
  if (body.followUp !== undefined && typeof body.followUp === 'object') {
    const fu = body.followUp || {};
    const required = Boolean(fu.required);
    const tz = fu.timezone && isValidTimeZone(fu.timezone) ? fu.timezone : getDefaultTimeZone();
    if (!required) {
      data.followUp = {
        required: false,
        revisitDate: null,
        timezone: tz,
        reason: '',
        instructions: '',
        reminderScheduledAt: null,
      };
    } else {
      data.followUp = {
        required: true,
        revisitDate: fu.revisitDate ? String(fu.revisitDate).trim() : null,
        timezone: tz,
        reason: String(fu.reason || '').trim(),
        instructions: String(fu.instructions || '').trim(),
      };
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    data,
  };
}

/**
 * Validates full consultation payload before completion/finalization.
 */
function validateCompletionPayload(consultation, { now = new Date() } = {}) {
  const errors = [];

  if (!consultation.symptoms || !String(consultation.symptoms).trim()) {
    errors.push('Symptoms and chief complaints are required before completing the consultation.');
  }

  const vitalsCheck = validateVitals(consultation.vitals);
  if (!vitalsCheck.valid) {
    errors.push(...vitalsCheck.errors);
  }

  const meds = Array.isArray(consultation.prescriptions) ? consultation.prescriptions : [];
  if (!consultation.noMedicationPrescribed && meds.length > 0) {
    meds.forEach((m, idx) => {
      if (!m.medicineName || !m.dosage || !m.frequency || !m.duration) {
        errors.push(
          `Medicine #${idx + 1} is incomplete. Medicine name, dosage, frequency, and duration are required.`
        );
      }
    });
  }

  if (consultation.followUp && consultation.followUp.required) {
    const revisitDate = consultation.followUp.revisitDate;
    const tz = consultation.followUp.timezone || getDefaultTimeZone();

    if (!revisitDate || !DATE_REGEX.test(revisitDate)) {
      errors.push('A valid revisit date (YYYY-MM-DD) is required when follow-up is enabled.');
    } else {
      const todayStr = getDateStringInTimeZone(now, tz);
      if (revisitDate < todayStr) {
        errors.push('Follow-up revisit date cannot be in the past.');
      }
      if (consultation.appointmentSnapshot?.appointmentStartAt) {
        const apptDateStr = getDateStringInTimeZone(
          new Date(consultation.appointmentSnapshot.appointmentStartAt),
          tz
        );
        if (revisitDate <= apptDateStr) {
          errors.push('Follow-up revisit date must be later than the consultation date.');
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

module.exports = {
  validateVitals,
  validateDraftPayload,
  validateCompletionPayload,
};
