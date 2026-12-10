const getHospitalServiceUrl = () =>
  process.env.HOSPITAL_SERVICE_URL || 'http://localhost:5002';

/**
 * Service-to-service client for Hospital Service.
 */
const hospitalClient = {
  async validateDoctorAndHospital({ hospitalId, categoryId, doctorId }) {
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

    const res = await fetch(url, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.message || `Hospital validation failed (${res.status})`);
      err.statusCode = res.status;
      err.code = data.code || res.status;
      throw err;
    }

    return data.data;
  },

  async getHospitalsByAdmin(adminId) {
    const base = getHospitalServiceUrl();
    const url = `${base}/api/hospitals/by-admin/${encodeURIComponent(adminId)}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.message || `Failed to load admin hospitals (${res.status})`);
      err.statusCode = res.status;
      err.code = data.code || res.status;
      throw err;
    }

    return data.data || [];
  },
};

module.exports = hospitalClient;
