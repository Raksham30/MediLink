import { authFetch } from './api.js';

export const getAuthApiUrl = () =>
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AUTH_API_URL) ||
  'http://localhost:5001';

export const getHospitalApiUrl = () =>
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_HOSPITAL_API_URL) ||
  'http://localhost:5002';

export class ProfileApiError extends Error {
  constructor(message, { status = 500, code = null, data = null } = {}) {
    super(message);
    this.name = 'ProfileApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

async function parseResponse(res) {
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!res.ok) {
    throw new ProfileApiError(payload?.message || 'Request failed.', {
      status: res.status,
      code: payload?.code || res.status,
      data: payload?.data || null,
    });
  }
  return payload;
}

async function authMultipartFetch(url, formData, auth = {}) {
  const { accessToken, refreshAccessToken } = auth;
  const doFetch = (token) =>
    fetch(url, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });

  let res = await doFetch(accessToken);
  if (res.status === 401 && typeof refreshAccessToken === 'function') {
    const freshToken = await refreshAccessToken();
    if (freshToken) {
      res = await doFetch(freshToken);
    }
  }
  return res;
}

export function resolvePublicAvatarUrl(avatarUrl) {
  if (!avatarUrl) return '';
  if (/^https?:\/\//i.test(avatarUrl) || avatarUrl.startsWith('blob:') || avatarUrl.startsWith('data:')) {
    return avatarUrl;
  }
  if (avatarUrl.startsWith('/api/users/public/')) {
    return `${getAuthApiUrl()}${avatarUrl}`;
  }
  return '';
}

// ── User Account Profile & Verification (Auth Service) ─────────────────────────

export async function getMyUserProfile(auth) {
  const res = await authFetch(`${getAuthApiUrl()}/api/users/me`, { method: 'GET' }, auth);
  const payload = await parseResponse(res);
  return payload.data.user;
}

export async function updateMyUserProfile(data, auth) {
  const res = await authFetch(
    `${getAuthApiUrl()}/api/users/me`,
    { method: 'PATCH', body: JSON.stringify(data) },
    auth
  );
  const payload = await parseResponse(res);
  return payload.data.user;
}

export async function uploadMyAvatar(file, auth) {
  const formData = new FormData();
  formData.append('avatar', file);
  const res = await authMultipartFetch(`${getAuthApiUrl()}/api/users/me/avatar`, formData, auth);
  const payload = await parseResponse(res);
  return payload.data.user;
}

export async function deleteMyAvatar(auth) {
  const res = await authFetch(`${getAuthApiUrl()}/api/users/me/avatar`, { method: 'DELETE' }, auth);
  const payload = await parseResponse(res);
  return payload.data.user;
}

export async function fetchMyAvatarBlobUrl(auth) {
  const res = await fetch(`${getAuthApiUrl()}/api/users/me/avatar?ts=${Date.now()}`, {
    method: 'GET',
    headers: auth?.accessToken ? { Authorization: `Bearer ${auth.accessToken}` } : {},
  });
  if (!res.ok) return '';
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function requestPhoneVerification(phoneNumber, auth) {
  const res = await authFetch(
    `${getAuthApiUrl()}/api/users/me/phone/request-verification`,
    {
      method: 'POST',
      body: JSON.stringify(phoneNumber ? { phoneNumber } : {}),
    },
    auth
  );
  const payload = await parseResponse(res);
  return payload.data;
}

export async function verifyPhoneOtp(code, auth) {
  const res = await authFetch(
    `${getAuthApiUrl()}/api/users/me/phone/verify`,
    { method: 'POST', body: JSON.stringify({ code }) },
    auth
  );
  const payload = await parseResponse(res);
  return payload.data.user;
}

export async function requestEmailVerification(auth) {
  const res = await authFetch(
    `${getAuthApiUrl()}/api/users/me/email/request-verification`,
    { method: 'POST', body: JSON.stringify({}) },
    auth
  );
  const payload = await parseResponse(res);
  return payload.data;
}

export async function verifyEmailCode(code, auth) {
  const res = await authFetch(
    `${getAuthApiUrl()}/api/users/me/email/verify`,
    { method: 'POST', body: JSON.stringify({ code }) },
    auth
  );
  const payload = await parseResponse(res);
  return payload.data.user;
}

// ── Doctor Professional Profile & Verification (Hospital Service) ─────────────

export async function getMyDoctorProfile(auth) {
  const res = await authFetch(`${getHospitalApiUrl()}/api/doctors/me/profile`, { method: 'GET' }, auth);
  const payload = await parseResponse(res);
  return payload.data.profile;
}

export async function updateMyDoctorProfile(data, auth) {
  const res = await authFetch(
    `${getHospitalApiUrl()}/api/doctors/me/profile`,
    { method: 'PATCH', body: JSON.stringify(data) },
    auth
  );
  const payload = await parseResponse(res);
  return payload.data.profile;
}

export async function getMyDoctorVerification(auth) {
  const res = await authFetch(`${getHospitalApiUrl()}/api/doctors/me/verification`, { method: 'GET' }, auth);
  const payload = await parseResponse(res);
  return payload.data;
}

export async function submitDoctorVerification({ registrationNumber, medicalCouncil, qualifications, notes, files, docTypes = [] }, auth) {
  const formData = new FormData();
  if (registrationNumber) formData.append('registrationNumber', registrationNumber);
  if (medicalCouncil) formData.append('medicalCouncil', medicalCouncil);
  if (Array.isArray(qualifications)) {
    formData.append('qualifications', qualifications.join(', '));
  } else if (typeof qualifications === 'string') {
    formData.append('qualifications', qualifications);
  }
  if (notes) formData.append('notes', notes);
  (files || []).forEach((file, idx) => {
    formData.append('documents', file);
    if (docTypes[idx]) formData.append('docTypes', docTypes[idx]);
  });

  const res = await authMultipartFetch(
    `${getHospitalApiUrl()}/api/doctors/me/verification`,
    formData,
    auth
  );
  const payload = await parseResponse(res);
  return payload.data.verification;
}

// ── Admin Doctor Verification Queue (Hospital Service) ────────────────────────

export async function listAdminDoctorVerifications({ status = 'PENDING', page = 1, limit = 20 } = {}, auth) {
  const params = new URLSearchParams({ status, page: String(page), limit: String(limit) });
  const res = await authFetch(
    `${getHospitalApiUrl()}/api/admin/doctor-verifications?${params.toString()}`,
    { method: 'GET' },
    auth
  );
  const payload = await parseResponse(res);
  return payload.data;
}

export async function getAdminDoctorVerification(id, auth) {
  const res = await authFetch(
    `${getHospitalApiUrl()}/api/admin/doctor-verifications/${encodeURIComponent(id)}`,
    { method: 'GET' },
    auth
  );
  const payload = await parseResponse(res);
  return payload.data.verification;
}

export async function fetchAdminVerificationDocBlobUrl(id, docId, auth) {
  const res = await fetch(
    `${getHospitalApiUrl()}/api/admin/doctor-verifications/${encodeURIComponent(id)}/documents/${encodeURIComponent(docId)}`,
    {
      method: 'GET',
      headers: auth?.accessToken ? { Authorization: `Bearer ${auth.accessToken}` } : {},
    }
  );
  if (!res.ok) {
    throw new ProfileApiError('Failed to load verification document.', { status: res.status });
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function approveDoctorVerification(id, reason = '', auth) {
  const res = await authFetch(
    `${getHospitalApiUrl()}/api/admin/doctor-verifications/${encodeURIComponent(id)}/approve`,
    { method: 'POST', body: JSON.stringify({ reason }) },
    auth
  );
  const payload = await parseResponse(res);
  return payload.data.verification;
}

export async function rejectDoctorVerification(id, reason, auth) {
  const res = await authFetch(
    `${getHospitalApiUrl()}/api/admin/doctor-verifications/${encodeURIComponent(id)}/reject`,
    { method: 'POST', body: JSON.stringify({ reason }) },
    auth
  );
  const payload = await parseResponse(res);
  return payload.data.verification;
}

export async function revokeDoctorVerification(id, reason, auth) {
  const res = await authFetch(
    `${getHospitalApiUrl()}/api/admin/doctor-verifications/${encodeURIComponent(id)}/revoke`,
    { method: 'POST', body: JSON.stringify({ reason }) },
    auth
  );
  const payload = await parseResponse(res);
  return payload.data.verification;
}
