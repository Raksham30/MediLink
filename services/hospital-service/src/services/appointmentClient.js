const getAppointmentServiceUrl = () =>
  process.env.APPOINTMENT_SERVICE_URL || 'http://localhost:5003';

const getInternalSecret = () =>
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

/**
 * Internal HTTP client for querying Appointment Service review eligibility
 * and completed appointments using INTERNAL_SERVICE_SECRET.
 */
const appointmentClient = {
  async getReviewEligibility(appointmentId, patientId) {
    const base = getAppointmentServiceUrl();
    const url = `${base}/internal/appointments/${encodeURIComponent(
      appointmentId
    )}/review-eligibility?patientId=${encodeURIComponent(patientId)}`;

    let res;
    try {
      res = await fetch(url, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-secret': getInternalSecret(),
        },
        signal: AbortSignal.timeout(8000),
      });
    } catch (networkErr) {
      const err = new Error(
        'Unable to reach Appointment Service to verify review eligibility.'
      );
      err.statusCode = 503;
      err.code = 'APPOINTMENT_SERVICE_UNAVAILABLE';
      throw err;
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(
        data.message || `Appointment eligibility check failed (${res.status})`
      );
      err.statusCode = res.status;
      err.code = data.code || res.status;
      throw err;
    }

    return data.data;
  },

  async listCompletedAppointments(patientId, { page = 1, limit = 50 } = {}) {
    const base = getAppointmentServiceUrl();
    const url = `${base}/internal/appointments/patients/${encodeURIComponent(
      patientId
    )}/completed?page=${encodeURIComponent(page)}&limit=${encodeURIComponent(limit)}`;

    let res;
    try {
      res = await fetch(url, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-secret': getInternalSecret(),
        },
        signal: AbortSignal.timeout(8000),
      });
    } catch (networkErr) {
      const err = new Error(
        'Unable to reach Appointment Service to fetch completed appointments.'
      );
      err.statusCode = 503;
      err.code = 'APPOINTMENT_SERVICE_UNAVAILABLE';
      throw err;
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(
        data.message || `Completed appointments lookup failed (${res.status})`
      );
      err.statusCode = res.status;
      err.code = data.code || res.status;
      throw err;
    }

    return data.data;
  },

  async markReviewRequestActioned(appointmentId, patientId) {
    const base = getAppointmentServiceUrl();
    const url = `${base}/internal/appointments/${encodeURIComponent(
      appointmentId
    )}/review-submitted`;

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-secret': getInternalSecret(),
        },
        body: JSON.stringify({ patientId }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => ({}));
      return data.data || null;
    } catch {
      // Non-blocking: review submission must succeed even if notification update fails
      return null;
    }
  },
};

module.exports = appointmentClient;
