const getConsultationServiceUrl = () =>
  process.env.CONSULTATION_SERVICE_URL || 'http://localhost:5005';

const getInternalSecret = () =>
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

async function postInternal(path, body) {
  const url = `${getConsultationServiceUrl()}${path}`;
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': getInternalSecret(),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    const err = new Error(
      'Unable to reach Consultation Service for medical report sharing.'
    );
    err.statusCode = 503;
    err.code = 'CONSULTATION_SERVICE_UNAVAILABLE';
    throw err;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      data.message || 'Medical report sharing validation failed.'
    );
    err.statusCode = res.status;
    err.code = data.code || res.status;
    throw err;
  }

  return data.data;
}

const consultationClient = {
  createPendingShares(payload) {
    return postInternal('/internal/medical-reports/shares/pending', payload);
  },
  activateShares(payload) {
    return postInternal('/internal/medical-reports/shares/activate', payload);
  },
  revokeAppointmentShares(payload) {
    return postInternal(
      '/internal/medical-reports/shares/revoke-appointment',
      payload
    );
  },
};

module.exports = consultationClient;
