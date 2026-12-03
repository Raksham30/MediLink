const getAppointmentServiceUrl = () =>
  process.env.APPOINTMENT_SERVICE_URL || 'http://localhost:5003';

const getInternalSecret = () =>
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

const appointmentClient = {
  async getConsultationContext(appointmentId) {
    const url = `${getAppointmentServiceUrl()}/internal/appointments/${encodeURIComponent(
      appointmentId
    )}/consultation-context`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'x-internal-secret': getInternalSecret(),
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.message || `Appointment context error (${res.status})`);
      err.statusCode = res.status;
      err.code = data.code || res.status;
      throw err;
    }
    return data.data;
  },

  async markConsultationStarted(appointmentId, { consultationId, doctorId }) {
    const url = `${getAppointmentServiceUrl()}/internal/appointments/${encodeURIComponent(
      appointmentId
    )}/consultation-started`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'x-internal-secret': getInternalSecret(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ consultationId, doctorId }),
      signal: AbortSignal.timeout(8000),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.message || `Failed to mark consultation started (${res.status})`);
      err.statusCode = res.status;
      err.code = data.code || res.status;
      throw err;
    }
    return data.data;
  },

  async markConsultationCompleted(appointmentId, { consultationId, doctorId, completedAt }) {
    const url = `${getAppointmentServiceUrl()}/internal/appointments/${encodeURIComponent(
      appointmentId
    )}/consultation-completed`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'x-internal-secret': getInternalSecret(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ consultationId, doctorId, completedAt }),
      signal: AbortSignal.timeout(8000),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(
        data.message || `Failed to mark consultation completed (${res.status})`
      );
      err.statusCode = res.status;
      err.code = data.code || res.status;
      throw err;
    }
    return data.data;
  },

  async createNotification(payload) {
    const url = `${getAppointmentServiceUrl()}/internal/notifications/create`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'x-internal-secret': getInternalSecret(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.message || `Notification creation failed (${res.status})`);
      err.statusCode = res.status;
      err.code = data.code || res.status;
      throw err;
    }
    return data.data;
  },
};

module.exports = appointmentClient;
