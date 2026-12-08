import { authFetch } from './api.js';

const getAuthApiUrl = () =>
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AUTH_API_URL) ||
  'http://localhost:5001';

export const FAMILY_RELATIONSHIPS = [
  'Father',
  'Mother',
  'Brother',
  'Sister',
  'Spouse',
  'Son',
  'Daughter',
  'Friend',
  'Grandparent',
  'Other',
];

export const FAMILY_GENDERS = ['Male', 'Female', 'Other', 'Prefer not to say'];

export class FamilyMembersApiError extends Error {
  constructor(message, { status = 500, code = null, data = null } = {}) {
    super(message);
    this.name = 'FamilyMembersApiError';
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
    throw new FamilyMembersApiError(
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

export function getMemberInitials(fullName) {
  if (typeof fullName !== 'string' || !fullName.trim()) return 'FM';
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function calculateAge(dateOfBirth) {
  if (!dateOfBirth) return null;
  const dob = new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const monthDiff = today.getMonth() - dob.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}

export async function listFamilyMembers(
  { status = 'ACTIVE', signal, baseUrl = getAuthApiUrl() } = {},
  auth = {}
) {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  const res = await authFetch(
    `${baseUrl}/api/family-members${qs}`,
    { method: 'GET', signal },
    auth
  );
  return parseJson(res, 'Failed to load family members.');
}

export async function createFamilyMember(
  payload,
  auth = {},
  { baseUrl = getAuthApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/family-members`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    auth
  );
  return parseJson(res, 'Failed to add family member.');
}

export async function getFamilyMemberById(
  id,
  auth = {},
  { baseUrl = getAuthApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/family-members/${encodeURIComponent(id)}`,
    { method: 'GET' },
    auth
  );
  return parseJson(res, 'Failed to load family member.');
}

export async function updateFamilyMember(
  id,
  payload,
  auth = {},
  { baseUrl = getAuthApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/family-members/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    auth
  );
  return parseJson(res, 'Failed to update family member.');
}

export async function archiveFamilyMember(
  id,
  auth = {},
  { baseUrl = getAuthApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/family-members/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    auth
  );
  return parseJson(res, 'Failed to archive family member.');
}
