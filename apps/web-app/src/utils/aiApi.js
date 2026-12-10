import { authFetch } from './api.js';

export const AI_API_URL = import.meta.env?.VITE_AI_API_URL || 'http://localhost:5006';

export const AI_DISCLAIMER_TEXT =
  'MediLink AI provides general health information and helps you find suitable doctors. It does not provide a medical diagnosis or replace professional medical advice.';

export const AI_DISCLOSURE_STORAGE_KEY = 'medilink_ai_disclosure_accepted_v1';

export const AI_STARTER_PROMPTS = [
  {
    id: 'headache',
    label: 'Headache',
    prompt: 'I have been having a mild headache since yesterday. What could be causing it and which doctor should I consult?',
  },
  {
    id: 'stomach',
    label: 'Stomach discomfort',
    prompt: 'I have mild stomach discomfort and bloating after meals. What should I watch out for?',
  },
  {
    id: 'skin',
    label: 'Skin concern',
    prompt: 'I noticed an itchy red rash on my arm a few days ago. Which specialist should I see?',
  },
  {
    id: 'tiredness',
    label: 'Unusual tiredness',
    prompt: 'I have been feeling unusually tired and low on energy for the past two weeks.',
  },
  {
    id: 'unsure',
    label: 'Unsure which doctor',
    prompt: 'I am not sure which specialist doctor to consult for my symptoms. Can you help guide me?',
  },
];

export function buildLocationPayload(location) {
  if (!location || location.mode === 'UNSELECTED') return null;
  if (
    location.mode === 'GPS' &&
    typeof location.latitude === 'number' &&
    typeof location.longitude === 'number'
  ) {
    return {
      mode: 'gps',
      lat: location.latitude,
      lng: location.longitude,
      city: location.city || undefined,
      state: location.state || undefined,
    };
  }
  if (location.mode === 'CITY' && (location.cityId || location.city)) {
    return {
      mode: 'city',
      cityId: location.cityId || undefined,
      city: location.city || undefined,
      stateCode: location.stateCode || undefined,
      state: location.state || undefined,
    };
  }
  if (location.mode === 'STATE' && (location.stateCode || location.state)) {
    return {
      mode: 'state',
      stateCode: location.stateCode || undefined,
      state: location.state || undefined,
    };
  }
  return null;
}

async function parseJsonSafe(res) {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

export async function listConversations(auth, { signal } = {}) {
  const res = await authFetch(`${AI_API_URL}/api/ai/conversations`, { signal }, auth);
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error(data.message || 'Could not load conversations.');
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data.conversations || [];
}

export async function createConversation(title, auth, { signal } = {}) {
  const res = await authFetch(
    `${AI_API_URL}/api/ai/conversations`,
    {
      method: 'POST',
      body: JSON.stringify(title ? { title } : {}),
      signal,
    },
    auth
  );
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error(data.message || 'Could not create conversation.');
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data.conversation;
}

export async function getConversation(conversationId, auth, { signal } = {}) {
  const res = await authFetch(
    `${AI_API_URL}/api/ai/conversations/${encodeURIComponent(conversationId)}`,
    { signal },
    auth
  );
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error(data.message || 'Could not load conversation.');
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export async function deleteConversation(conversationId, auth, { signal } = {}) {
  const res = await authFetch(
    `${AI_API_URL}/api/ai/conversations/${encodeURIComponent(conversationId)}`,
    { method: 'DELETE', signal },
    auth
  );
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error(data.message || 'Could not delete conversation.');
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export async function sendMessage(
  conversationId,
  { content, location, demoRankingMode, timezoneOffset },
  auth,
  { signal } = {}
) {
  const res = await authFetch(
    `${AI_API_URL}/api/ai/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({
        content,
        location: buildLocationPayload(location),
        demoRankingMode,
        timezoneOffset: timezoneOffset ?? new Date().getTimezoneOffset(),
      }),
      signal,
    },
    auth
  );
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error(data.message || 'AI assistant is temporarily unavailable.');
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export async function refreshRecommendations(
  conversationId,
  { location, offset = 0, limit = 3, demoRankingMode, timezoneOffset },
  auth,
  { signal } = {}
) {
  const res = await authFetch(
    `${AI_API_URL}/api/ai/conversations/${encodeURIComponent(conversationId)}/recommendations`,
    {
      method: 'POST',
      body: JSON.stringify({
        location: buildLocationPayload(location),
        offset,
        limit,
        demoRankingMode,
        timezoneOffset: timezoneOffset ?? new Date().getTimezoneOffset(),
      }),
      signal,
    },
    auth
  );
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error(data.message || 'Could not refresh doctor recommendations.');
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export function formatBookingHandoffUrl({ hospitalId, categoryId, doctorId }) {
  const params = new URLSearchParams();
  if (hospitalId) params.set('hospitalId', hospitalId);
  if (categoryId) params.set('categoryId', categoryId);
  if (doctorId) params.set('doctorId', doctorId);
  return `/book-appointment?${params.toString()}`;
}
