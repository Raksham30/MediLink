const authClient = require('../services/authClient');

/**
 * Resolves and validates booking identity fields (SELF vs DEPENDENT).
 * Never trusts client-supplied owner/booker/payer IDs.
 */
async function resolvePatientIdentity({
  bookerUserId,
  patientType = 'SELF',
  dependentId = null,
  patientName = '',
  client = authClient,
}) {
  const normalizedType =
    typeof patientType === 'string' ? patientType.trim().toUpperCase() : 'SELF';

  if (normalizedType !== 'SELF' && normalizedType !== 'DEPENDENT') {
    const err = new Error('patientType must be SELF or DEPENDENT.');
    err.statusCode = 400;
    err.code = 'INVALID_PATIENT_TYPE';
    throw err;
  }

  if (normalizedType === 'DEPENDENT') {
    const cleanDependentId =
      typeof dependentId === 'string' ? dependentId.trim() : '';
    if (!cleanDependentId) {
      const err = new Error('dependentId is required when booking for a family member.');
      err.statusCode = 400;
      err.code = 'DEPENDENT_ID_REQUIRED';
      throw err;
    }

    const dependent = await client.validateDependentPatient(
      bookerUserId,
      cleanDependentId
    );

    const snapshot = {
      fullName: dependent.fullName,
      phoneNumber: dependent.phoneNumber || '',
      dateOfBirth: dependent.dateOfBirth ? new Date(dependent.dateOfBirth) : null,
      gender: dependent.gender || '',
      relationship: dependent.relationship || '',
    };

    return {
      patientId: String(bookerUserId),
      bookedByUserId: String(bookerUserId),
      patientType: 'DEPENDENT',
      patientUserId: null,
      dependentId: String(dependent.dependentId),
      paymentOwnerUserId: String(bookerUserId),
      patientName: snapshot.fullName,
      patientSnapshot: snapshot,
    };
  }

  const cleanName = typeof patientName === 'string' ? patientName.trim() : '';
  return {
    patientId: String(bookerUserId),
    bookedByUserId: String(bookerUserId),
    patientType: 'SELF',
    patientUserId: String(bookerUserId),
    dependentId: null,
    paymentOwnerUserId: String(bookerUserId),
    patientName: cleanName,
    patientSnapshot: {
      fullName: cleanName,
      phoneNumber: '',
      dateOfBirth: null,
      gender: '',
      relationship: 'Self',
    },
  };
}

module.exports = {
  resolvePatientIdentity,
};
