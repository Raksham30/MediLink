import { authFetch } from './api';

const APPOINTMENT_API_URL =
  import.meta.env.VITE_APPOINTMENT_API_URL || 'http://localhost:5003';
const CONSULTATION_API_URL =
  import.meta.env.VITE_CONSULTATION_API_URL || 'http://localhost:5005';

export async function checkInAppointment(appointmentId, auth) {
  const res = await authFetch(
    `${APPOINTMENT_API_URL}/api/appointments/${encodeURIComponent(appointmentId)}/check-in`,
    { method: 'POST', body: JSON.stringify({}) },
    auth
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || 'Failed to start consultation.');
  }
  return data.data;
}

export async function markAppointmentNoShow(appointmentId, auth) {
  const res = await authFetch(
    `${APPOINTMENT_API_URL}/api/appointments/${encodeURIComponent(appointmentId)}/no-show`,
    { method: 'POST', body: JSON.stringify({}) },
    auth
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || 'Failed to mark appointment as no-show.');
  }
  return data.data;
}

export async function getConsultationByAppointment(appointmentId, auth) {
  const res = await authFetch(
    `${CONSULTATION_API_URL}/api/consultations/appointment/${encodeURIComponent(appointmentId)}`,
    { method: 'GET' },
    auth
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || 'Failed to load consultation.');
  }
  return data.data;
}

export async function saveConsultationDraft(consultationId, payload, auth) {
  const res = await authFetch(
    `${CONSULTATION_API_URL}/api/consultations/${encodeURIComponent(consultationId)}/draft`,
    { method: 'PATCH', body: JSON.stringify(payload) },
    auth
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || 'Failed to save consultation draft.');
    err.code = data.code;
    throw err;
  }
  return data.data;
}

export async function completeConsultation(consultationId, payload, auth) {
  const res = await authFetch(
    `${CONSULTATION_API_URL}/api/consultations/${encodeURIComponent(consultationId)}/complete`,
    { method: 'POST', body: JSON.stringify(payload || {}) },
    auth
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || 'Failed to complete consultation.');
  }
  return data;
}

export async function amendConsultation(consultationId, payload, auth) {
  const res = await authFetch(
    `${CONSULTATION_API_URL}/api/consultations/${encodeURIComponent(consultationId)}/amendments`,
    { method: 'POST', body: JSON.stringify(payload) },
    auth
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || 'Failed to amend consultation.');
  }
  return data.data;
}

export async function getMyMedicalRecords(params = {}, auth) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      qs.set(k, String(v).trim());
    }
  });
  const res = await authFetch(
    `${CONSULTATION_API_URL}/api/consultations/patient/me?${qs.toString()}`,
    { method: 'GET' },
    auth
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || 'Failed to load medical records.');
  }
  return data;
}

export async function getMyMedicalRecordById(consultationId, auth) {
  const res = await authFetch(
    `${CONSULTATION_API_URL}/api/consultations/patient/me/${encodeURIComponent(consultationId)}`,
    { method: 'GET' },
    auth
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || 'Failed to load medical record.');
  }
  return data.data;
}

export async function downloadPrescriptionPdf(consultationId, auth) {
  const makeHeaders = (token) => (token ? { Authorization: `Bearer ${token}` } : {});
  const url = `${CONSULTATION_API_URL}/api/consultations/${encodeURIComponent(
    consultationId
  )}/prescription/pdf`;

  let res = await fetch(url, { method: 'GET', headers: makeHeaders(auth?.accessToken) });
  if (res.status === 401 && typeof auth?.refreshAccessToken === 'function') {
    const fresh = await auth.refreshAccessToken();
    if (fresh) {
      res = await fetch(url, { method: 'GET', headers: makeHeaders(fresh) });
    }
  }

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.message || 'Failed to download prescription PDF.');
  }

  const blob = await res.blob();
  const blobUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = `MediLink-Prescription-${consultationId}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(blobUrl);
}
