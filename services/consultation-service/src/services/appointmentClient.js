const getAppointmentServiceUrl = () =>
  process.env.APPOINTMENT_SERVICE_URL || 'http://localhost:5003';

const getInternalSecret = () =>
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

async function callAppointmentInternal(path, options = {}) {
  const url = `${getAppointmentServiceUrl()}${path}`;
  let res;
  try {
    res = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': getInternalSecret(),
        ...(options.headers || {}),
      },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    const err = new Error('Unable to reach Appointment Service.');
    err.statusCode = 503;
    err.code = 'APPOINTMENT_SERVICE_UNAVAILABLE';
    throw err;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || 'Appointment Service request failed.');
    err.statusCode = res.status;
    err.code = data.code || res.status;
    throw err;
  }
  return data.data;
}

const appointmentClient = {
  getShareEligibility(appointmentId) {
    return callAppointmentInternal(
      `/internal/appointments/${encodeURIComponent(appointmentId)}/share-eligibility`,
      { method: 'GET' }
    );
  },

  finalizeAppointment(appointmentId) {
    return callAppointmentInternal(
      `/internal/appointments/${encodeURIComponent(appointmentId)}/finalize`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  },

  dispatchNotification(payload) {
    return callAppointmentInternal('/internal/notifications/dispatch', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};

module.exports = appointmentClient;
