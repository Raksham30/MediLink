const getConsultationServiceUrl = () =>
  process.env.CONSULTATION_SERVICE_URL || 'http://localhost:5005';

const getInternalSecret = () =>
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

/**
 * Service-to-service client for Consultation Service internal APIs.
 */
const consultationClient = {
  async initializeConsultation(payload) {
    const url = `${getConsultationServiceUrl()}/internal/consultations/initialize`;
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'x-internal-secret': getInternalSecret(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      });
    } catch (networkErr) {
      const err = new Error(
        'Unable to reach Consultation Service to initialize consultation.'
      );
      err.statusCode = 503;
      err.code = 'CONSULTATION_SERVICE_UNAVAILABLE';
      throw err;
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(
        data.message || `Consultation initialization failed (${res.status})`
      );
      err.statusCode = res.status;
      err.code = data.code || res.status;
      throw err;
    }

    return data.data;
  },
};

module.exports = consultationClient;
