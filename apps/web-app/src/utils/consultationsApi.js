import { authFetch } from './api.js';

const getConsultationApiUrl = () =>
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_CONSULTATION_API_URL) ||
  'http://localhost:5005';

export const CONSULTATION_ATTACHMENT_CATEGORIES = [
  'Consultation Summary',
  'Assessment',
  'Diagnostic',
  'Advice',
  'Additional Prescription',
  'Referral Letter',
];

async function parseJson(res, fallbackMessage) {
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!res.ok) {
    const err = new Error(
      payload?.message || fallbackMessage || `Request failed (${res.status})`
    );
    err.status = res.status;
    err.code = payload?.code ?? res.status;
    throw err;
  }
  return payload?.data !== undefined ? payload.data : payload;
}

export async function getOrCreateConsultation(
  appointmentId,
  auth = {},
  { baseUrl = getConsultationApiUrl() } = {}
) {
  const signal =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(15000)
      : undefined;
  const res = await authFetch(
    `${baseUrl}/api/consultations/appointment/${encodeURIComponent(appointmentId)}`,
    { method: 'GET', ...(signal ? { signal } : {}) },
    auth
  );
  return parseJson(res, 'Failed to load consultation workspace.');
}

export async function saveConsultationDraft(
  appointmentId,
  draft,
  auth = {},
  { baseUrl = getConsultationApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/consultations/appointment/${encodeURIComponent(appointmentId)}/draft`,
    {
      method: 'PUT',
      body: JSON.stringify(draft),
    },
    auth
  );
  return parseJson(res, 'Failed to save consultation draft.');
}

export async function completeConsultation(
  consultationId,
  auth = {},
  { baseUrl = getConsultationApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/consultations/${encodeURIComponent(consultationId)}/complete`,
    { method: 'POST', body: JSON.stringify({}) },
    auth
  );
  return parseJson(res, 'Failed to complete consultation.');
}

export async function amendConsultation(
  consultationId,
  { reason, notes, additionalRemarks = '' },
  auth = {},
  { baseUrl = getConsultationApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/consultations/${encodeURIComponent(consultationId)}/amend`,
    {
      method: 'POST',
      body: JSON.stringify({ reason, notes, additionalRemarks }),
    },
    auth
  );
  return parseJson(res, 'Failed to amend consultation.');
}

export async function getSharedReportsForConsultation(
  consultationId,
  auth = {},
  { baseUrl = getConsultationApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/consultations/${encodeURIComponent(consultationId)}/shared-reports`,
    { method: 'GET' },
    auth
  );
  return parseJson(res, 'Failed to load shared medical reports.');
}

export async function uploadConsultationAttachment(
  consultationId,
  { file, title, category, description = '' },
  { accessToken, baseUrl = getConsultationApiUrl() } = {}
) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('title', title);
  formData.append('category', category);
  if (description) formData.append('description', description);

  const res = await fetch(
    `${baseUrl}/api/consultations/${encodeURIComponent(consultationId)}/attachments`,
    {
      method: 'POST',
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      body: formData,
    }
  );
  return parseJson(res, 'Failed to upload consultation attachment.');
}

export async function deleteDraftAttachment(
  consultationId,
  reportId,
  auth = {},
  { baseUrl = getConsultationApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/consultations/${encodeURIComponent(
      consultationId
    )}/attachments/${encodeURIComponent(reportId)}`,
    { method: 'DELETE' },
    auth
  );
  return parseJson(res, 'Failed to remove draft attachment.');
}

export async function getMyConsultations(
  auth = {},
  { baseUrl = getConsultationApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/consultations/me`,
    { method: 'GET' },
    auth
  );
  return parseJson(res, 'Failed to load your consultation history.');
}

export async function getFamilyConsultations(
  dependentId,
  auth = {},
  { baseUrl = getConsultationApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/consultations/family/${encodeURIComponent(dependentId)}`,
    { method: 'GET' },
    auth
  );
  return parseJson(res, 'Failed to load family member records.');
}

export async function fetchPrescriptionPdfUrl(
  consultationId,
  auth = {},
  { baseUrl = getConsultationApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/consultations/${encodeURIComponent(consultationId)}/prescription-pdf`,
    { method: 'GET' },
    auth
  );
  if (!res.ok) {
    throw new Error('Unable to load prescription PDF.');
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}
