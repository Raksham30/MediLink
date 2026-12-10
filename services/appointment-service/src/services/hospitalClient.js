const getHospitalServiceUrl = () =>
  process.env.HOSPITAL_SERVICE_URL || 'http://localhost:5002';

/**
 * Resolves authoritative doctor consultation pricing from Hospital Service.
 * Never trusts frontend-supplied amounts. Fails closed if Hospital Service
 * rejects or is unavailable.
 */
const hospitalClient = {
  async resolveDoctorPricing({ hospitalId, categoryId, doctorId }) {
    const base = getHospitalServiceUrl();
    const url = categoryId
      ? `${base}/api/hospitals/${encodeURIComponent(
          hospitalId
        )}/categories/${encodeURIComponent(categoryId)}/doctors/${encodeURIComponent(
          doctorId
        )}/pricing`
      : `${base}/api/hospitals/${encodeURIComponent(
          hospitalId
        )}/doctors/${encodeURIComponent(doctorId)}/pricing`;

    let res;
    try {
      res = await fetch(url, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
    } catch (networkErr) {
      const err = new Error(
        'Unable to reach Hospital Service to verify consultation fee.'
      );
      err.statusCode = 503;
      err.code = 'HOSPITAL_SERVICE_UNAVAILABLE';
      throw err;
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(
        data.message || `Hospital pricing verification failed (${res.status})`
      );
      err.statusCode = res.status;
      err.code = data.code || res.status;
      throw err;
    }

    return data.data;
  },
};

module.exports = hospitalClient;
