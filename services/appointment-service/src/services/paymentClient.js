const PAYMENT_SERVICE_URL =
  process.env.PAYMENT_SERVICE_URL || 'http://localhost:5004';

const getInternalSecret = () =>
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

async function initiateCancellationRefund({ appointmentId, reason }) {
  const res = await fetch(
    `${PAYMENT_SERVICE_URL}/internal/payments/refund-by-appointment`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': getInternalSecret(),
      },
      body: JSON.stringify({ appointmentId, reason }),
      signal: AbortSignal.timeout(5000),
    }
  );

  if (!res.ok) {
    throw new Error(`Payment service refund error (${res.status})`);
  }
  return res.json();
}

module.exports = {
  initiateCancellationRefund,
};
