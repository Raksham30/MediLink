const getAppointmentServiceUrl = () =>
  process.env.APPOINTMENT_SERVICE_URL || 'http://localhost:5003';

const getInternalSecret = () =>
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

/**
 * Service-to-service client for Appointment Service internal APIs.
 */
const appointmentClient = {
  async getHold(holdId) {
    const url = `${getAppointmentServiceUrl()}/internal/appointments/holds/${encodeURIComponent(
      holdId
    )}`;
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
      const err = new Error(data.message || `Appointment Service error (${res.status})`);
      err.statusCode = res.status;
      err.code = data.code || res.status;
      throw err;
    }
    return data.data;
  },

  async confirmPayment({
    holdId,
    paymentId,
    razorpayOrderId,
    razorpayPaymentId,
    amount,
    currency,
  }) {
    const url = `${getAppointmentServiceUrl()}/internal/appointments/confirm-payment`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'x-internal-secret': getInternalSecret(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        holdId,
        paymentId,
        razorpayOrderId,
        razorpayPaymentId,
        amount,
        currency,
      }),
      signal: AbortSignal.timeout(10000),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.message || `Appointment confirmation error (${res.status})`);
      err.statusCode = res.status;
      err.code = data.code || res.status;
      throw err;
    }
    return data;
  },
};

module.exports = appointmentClient;
