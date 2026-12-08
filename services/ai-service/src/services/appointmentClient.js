const { getAiConfig } = require('../config/env');

async function getBatchAvailability({ doctorIds, daysAhead = 7, timezoneOffset } = {}) {
  const config = getAiConfig();
  const res = await fetch(
    `${config.appointmentServiceUrl}/internal/appointments/availability/batch`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': config.internalServiceSecret,
      },
      body: JSON.stringify({
        doctorIds,
        daysAhead,
        timezoneOffset,
      }),
      signal: AbortSignal.timeout(6000),
    }
  );

  if (!res.ok) {
    throw new Error(`Appointment service batch availability error (${res.status})`);
  }
  const data = await res.json();
  return data.availability || {};
}

module.exports = {
  getBatchAvailability,
};
