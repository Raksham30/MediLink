const getInternalSecret = () =>
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

const getAuthServiceUrl = () =>
  process.env.AUTH_SERVICE_URL || 'http://localhost:5001';

const getAppointmentServiceUrl = () =>
  process.env.APPOINTMENT_SERVICE_URL || 'http://localhost:5003';

const fetchDoctorAccountFromAuth = async (doctorId) => {
  try {
    const res = await fetch(`${getAuthServiceUrl()}/internal/users/${encodeURIComponent(doctorId)}/doctor-account`, {
      method: 'GET',
      headers: {
        'x-internal-secret': getInternalSecret(),
      },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const payload = await res.json();
    return payload?.data || null;
  } catch {
    return null;
  }
};

const dispatchVerificationNotification = async ({
  recipientId,
  recipientRole = 'doctor',
  type,
  title,
  message,
  actionLabel = 'View Profile',
  deduplicationKey,
  details = {},
}) => {
  try {
    const res = await fetch(`${getAppointmentServiceUrl()}/internal/notifications/dispatch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': getInternalSecret(),
      },
      body: JSON.stringify({
        recipientId: String(recipientId),
        recipientRole,
        type,
        title,
        message,
        actionLabel,
        deduplicationKey,
        details,
      }),
      signal: AbortSignal.timeout(4000),
    });
    return res.ok;
  } catch {
    return false;
  }
};

module.exports = {
  fetchDoctorAccountFromAuth,
  dispatchVerificationNotification,
};
