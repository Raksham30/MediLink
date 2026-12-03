const getHospitalServiceUrl = () =>
  process.env.HOSPITAL_SERVICE_URL || 'http://localhost:5002';

const hospitalClient = {
  async getHospitalSummary(hospitalId, doctorId) {
    if (!hospitalId) return null;
    try {
      const url = `${getHospitalServiceUrl()}/api/hospitals/${encodeURIComponent(hospitalId)}`;
      const res = await fetch(url, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => ({}));
      const hospital = data.data;
      if (!hospital) return null;

      const doctor = (hospital.doctors || []).find(
        (d) => String(d.doctorId) === String(doctorId)
      );

      return {
        hospitalName: hospital.name || '',
        hospitalAddress: hospital.address || '',
        timezone: hospital.timezone || null,
        doctorName: doctor?.name || '',
        doctorSpecialization: doctor?.specialization || '',
      };
    } catch {
      return null;
    }
  },
};

module.exports = hospitalClient;
