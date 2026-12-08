import { authFetch } from './api.js';

const getConsultationApiUrl = () =>
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_CONSULTATION_API_URL) ||
  'http://localhost:5005';

export const REPORT_CATEGORIES = [
  'Blood Test',
  'Laboratory Report',
  'Radiology Report',
  'Prescription',
  'Discharge Summary',
  'Medical Certificate',
  'Previous Consultation',
  'Diagnostic Report',
  'Other',
];

export const REPORT_SHARE_CONSENT_TEXT =
  'Only the reports you select will be shared with the assigned doctor for this appointment. You can manage or revoke sharing from your medical records.';

export class MedicalReportsApiError extends Error {
  constructor(message, { status = 500, code = null, data = null } = {}) {
    super(message);
    this.name = 'MedicalReportsApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

async function parseJson(res, fallbackMessage) {
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!res.ok) {
    throw new MedicalReportsApiError(
      payload?.message || fallbackMessage || `Request failed (${res.status})`,
      {
        status: res.status,
        code: payload?.code ?? res.status,
        data: payload,
      }
    );
  }
  return payload?.data !== undefined ? payload.data : payload;
}

export function formatFileSize(bytes) {
  const num = Number(bytes || 0);
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

export async function listMedicalReports(
  { patientType, dependentId, category, q, from, to, sort, signal, baseUrl = getConsultationApiUrl() } = {},
  auth = {}
) {
  const params = new URLSearchParams();
  if (patientType) params.set('patientType', patientType);
  if (dependentId) params.set('dependentId', dependentId);
  if (category) params.set('category', category);
  if (q) params.set('q', q);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (sort) params.set('sort', sort);
  const qs = params.toString() ? `?${params.toString()}` : '';

  const res = await authFetch(
    `${baseUrl}/api/medical-reports${qs}`,
    { method: 'GET', signal },
    auth
  );
  return parseJson(res, 'Failed to load medical reports.');
}

export async function listFamilyMedicalReports(
  dependentId,
  auth = {},
  { signal, baseUrl = getConsultationApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/medical-reports/family/${encodeURIComponent(dependentId)}`,
    { method: 'GET', signal },
    auth
  );
  return parseJson(res, 'Failed to load family member medical reports.');
}

export function uploadMedicalReport(
  {
    file,
    title,
    category = 'Other',
    description = '',
    reportDate = '',
    hospitalName = '',
    doctorName = '',
    patientType = 'SELF',
    dependentId = null,
    onProgress,
    signal,
    baseUrl = getConsultationApiUrl(),
  },
  { accessToken } = {}
) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('title', title);
  formData.append('category', category);
  if (description) formData.append('description', description);
  if (reportDate) formData.append('reportDate', reportDate);
  if (hospitalName) formData.append('hospitalName', hospitalName);
  if (doctorName) formData.append('doctorName', doctorName);
  formData.append('patientType', patientType);
  if (patientType === 'DEPENDENT' && dependentId) {
    formData.append('dependentId', dependentId);
  }

  if (typeof XMLHttpRequest !== 'undefined' && typeof onProgress === 'function') {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${baseUrl}/api/medical-reports`);
      if (accessToken) {
        xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
      }

      if (signal) {
        if (signal.aborted) {
          xhr.abort();
          reject(new DOMException('Upload cancelled', 'AbortError'));
          return;
        }
        signal.addEventListener('abort', () => xhr.abort(), { once: true });
      }

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onProgress(Math.round((event.loaded / event.total) * 100));
        }
      };

      xhr.onload = () => {
        let payload = null;
        try {
          payload = JSON.parse(xhr.responseText);
        } catch {
          payload = null;
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(payload?.data !== undefined ? payload.data : payload);
        } else {
          reject(
            new MedicalReportsApiError(
              payload?.message || `Upload failed (${xhr.status})`,
              { status: xhr.status, code: payload?.code ?? xhr.status, data: payload }
            )
          );
        }
      };

      xhr.onerror = () =>
        reject(new MedicalReportsApiError('Network error during upload.', { status: 0 }));
      xhr.onabort = () =>
        reject(new DOMException('Upload cancelled', 'AbortError'));

      xhr.send(formData);
    });
  }

  return fetch(`${baseUrl}/api/medical-reports`, {
    method: 'POST',
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    body: formData,
    signal,
  }).then((res) => parseJson(res, 'Failed to upload medical report.'));
}

export async function updateMedicalReport(
  id,
  metadata,
  auth = {},
  { baseUrl = getConsultationApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/medical-reports/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(metadata),
    },
    auth
  );
  return parseJson(res, 'Failed to update report metadata.');
}

export async function deleteMedicalReport(
  id,
  auth = {},
  { baseUrl = getConsultationApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/medical-reports/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    auth
  );
  return parseJson(res, 'Failed to delete medical report.');
}

export async function fetchReportBlobUrl(
  id,
  { mode = 'preview', appointmentId, baseUrl = getConsultationApiUrl() } = {},
  auth = {}
) {
  const endpoint = mode === 'download' ? 'download' : 'preview';
  const qs = appointmentId
    ? `?appointmentId=${encodeURIComponent(appointmentId)}`
    : '';
  const res = await authFetch(
    `${baseUrl}/api/medical-reports/${encodeURIComponent(id)}/${endpoint}${qs}`,
    { method: 'GET' },
    auth
  );
  if (!res.ok) {
    let errBody = null;
    try {
      errBody = await res.json();
    } catch {
      errBody = null;
    }
    throw new MedicalReportsApiError(
      errBody?.message || 'Unable to load PDF report.',
      { status: res.status }
    );
  }
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  return { blobUrl, size: blob.size };
}

export async function getReportShares(
  id,
  auth = {},
  { baseUrl = getConsultationApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/medical-reports/${encodeURIComponent(id)}/shares`,
    { method: 'GET' },
    auth
  );
  return parseJson(res, 'Failed to load report shares.');
}

export async function getMyReportShares(
  auth = {},
  { baseUrl = getConsultationApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/medical-report-shares/me`,
    { method: 'GET' },
    auth
  );
  return parseJson(res, 'Failed to load shared reports.');
}

export async function revokeReportShare(
  shareId,
  auth = {},
  { baseUrl = getConsultationApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/medical-report-shares/${encodeURIComponent(shareId)}/revoke`,
    { method: 'POST' },
    auth
  );
  return parseJson(res, 'Failed to revoke sharing.');
}
