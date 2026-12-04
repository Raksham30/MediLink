import { authFetch } from './api';

const base = import.meta.env.VITE_HOSPITAL_API_URL || 'http://localhost:5002';

export async function reviewRequest(path, options = {}, auth) {
  const url = base + '/api' + path;
  const response = auth ? await authFetch(url, options, auth) : await fetch(url, options);
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || 'Reviews are temporarily unavailable.');
  return payload;
}
