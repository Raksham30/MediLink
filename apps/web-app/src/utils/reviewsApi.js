import { authFetch } from './api.js';

const getHospitalApiUrl = () =>
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_HOSPITAL_API_URL) ||
  'http://localhost:5002';

export class ReviewsApiError extends Error {
  constructor(message, { status = 500, code = null, data = null } = {}) {
    super(message);
    this.name = 'ReviewsApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

async function parseJsonResponse(res, fallbackMessage) {
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    throw new ReviewsApiError(
      payload?.message || fallbackMessage || `Request failed with status ${res.status}`,
      {
        status: res.status,
        code: payload?.code ?? res.status,
        data: payload,
      }
    );
  }

  return payload?.data !== undefined ? payload.data : payload;
}

function buildQueryString(params = {}) {
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      searchParams.set(key, String(value));
    }
  }
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
}

function requireParam(value, name) {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (!clean) {
    throw new ReviewsApiError(`${name} is required.`, { status: 400, code: 400 });
  }
  return encodeURIComponent(clean);
}

// ── Public Doctor Review Endpoints (Unauthenticated) ─────────────────────────

/**
 * Search/list public doctors with ratingSummary and optional Highest Rated sort.
 * GET /api/doctors
 */
export async function searchPublicDoctors({
  q,
  specialization,
  hospitalId,
  sort,
  signal,
  baseUrl = getHospitalApiUrl(),
} = {}) {
  const qs = buildQueryString({ q, specialization, hospitalId, sort });
  const res = await fetch(`${baseUrl}/api/doctors${qs}`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
    signal,
  });
  return parseJsonResponse(res, 'Failed to load doctors.');
}

/**
 * Fetch paginated published reviews for a doctor.
 * GET /api/doctors/:doctorId/reviews
 */
export async function getPublicDoctorReviews(
  doctorId,
  { page, limit, rating, sort, signal, baseUrl = getHospitalApiUrl() } = {}
) {
  const encodedDoctorId = requireParam(doctorId, 'doctorId');
  const qs = buildQueryString({ page, limit, rating, sort });
  const res = await fetch(`${baseUrl}/api/doctors/${encodedDoctorId}/reviews${qs}`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
    signal,
  });
  return parseJsonResponse(res, 'Failed to load doctor reviews.');
}

/**
 * Fetch aggregate rating summary for a doctor.
 * GET /api/doctors/:doctorId/rating-summary
 */
export async function getPublicDoctorRatingSummary(
  doctorId,
  { signal, baseUrl = getHospitalApiUrl() } = {}
) {
  const encodedDoctorId = requireParam(doctorId, 'doctorId');
  const res = await fetch(`${baseUrl}/api/doctors/${encodedDoctorId}/rating-summary`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
    signal,
  });
  return parseJsonResponse(res, 'Failed to load doctor rating summary.');
}

/**
 * Fetch public doctor profile with rating summary and initial reviews.
 * GET /api/doctors/:doctorId
 */
export async function getPublicDoctorProfile(
  doctorId,
  { signal, baseUrl = getHospitalApiUrl() } = {}
) {
  const encodedDoctorId = requireParam(doctorId, 'doctorId');
  const res = await fetch(`${baseUrl}/api/doctors/${encodedDoctorId}`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
    signal,
  });
  return parseJsonResponse(res, 'Failed to load doctor profile.');
}

// ── Doctor Dashboard Endpoints (Authenticated Doctor, JWT-resolved) ──────────

/**
 * Fetch aggregate rating summary and paginated published reviews for the
 * logged-in doctor (identity resolved server-side from JWT, never a param).
 * GET /api/doctors/me/reviews
 */
export async function getMyDoctorReviews(
  { page, limit, rating, sort, signal, baseUrl = getHospitalApiUrl() } = {},
  auth = {}
) {
  const qs = buildQueryString({ page, limit, rating, sort });
  const res = await authFetch(
    `${baseUrl}/api/doctors/me/reviews${qs}`,
    {
      method: 'GET',
      signal,
    },
    auth
  );
  return parseJsonResponse(res, 'Failed to load your reviews.');
}

// ── Patient Review Endpoints (Authenticated) ─────────────────────────────────

/**
 * Submit a new verified consultation review.
 * POST /api/reviews
 */
export async function createReview(
  { appointmentId, rating, feedback = '', publicConsent },
  auth = {},
  { baseUrl = getHospitalApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/reviews`,
    {
      method: 'POST',
      body: JSON.stringify({ appointmentId, rating, feedback, publicConsent }),
    },
    auth
  );
  return parseJsonResponse(res, 'Failed to submit review.');
}

/**
 * Edit an existing patient review.
 * PATCH /api/reviews/:reviewId
 */
export async function editReview(
  reviewId,
  { rating, feedback },
  auth = {},
  { baseUrl = getHospitalApiUrl() } = {}
) {
  const encodedReviewId = requireParam(reviewId, 'reviewId');
  const body = {};
  if (rating !== undefined) body.rating = rating;
  if (feedback !== undefined) body.feedback = feedback;

  const res = await authFetch(
    `${baseUrl}/api/reviews/${encodedReviewId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
    auth
  );
  return parseJsonResponse(res, 'Failed to update review.');
}

/**
 * Soft-delete a patient review.
 * DELETE /api/reviews/:reviewId
 */
export async function deleteReview(
  reviewId,
  auth = {},
  { baseUrl = getHospitalApiUrl() } = {}
) {
  const encodedReviewId = requireParam(reviewId, 'reviewId');
  const res = await authFetch(
    `${baseUrl}/api/reviews/${encodedReviewId}`,
    {
      method: 'DELETE',
    },
    auth
  );
  return parseJsonResponse(res, 'Failed to delete review.');
}

/**
 * Fetch the authenticated patient's own reviews.
 * GET /api/reviews/me
 */
export async function getMyReviews(
  { page, limit, signal, baseUrl = getHospitalApiUrl() } = {},
  auth = {}
) {
  const qs = buildQueryString({ page, limit });
  const res = await authFetch(
    `${baseUrl}/api/reviews/me${qs}`,
    {
      method: 'GET',
      signal,
    },
    auth
  );
  return parseJsonResponse(res, 'Failed to load your reviews.');
}

/**
 * Fetch completed appointments eligible for a review prompt.
 * GET /api/reviews/eligible
 */
export async function getEligibleReviews(
  auth = {},
  { signal, baseUrl = getHospitalApiUrl() } = {}
) {
  const res = await authFetch(
    `${baseUrl}/api/reviews/eligible`,
    {
      method: 'GET',
      signal,
    },
    auth
  );
  return parseJsonResponse(res, 'Failed to load eligible reviews.');
}

/**
 * Fetch the patient's review and eligibility status for a specific appointment.
 * GET /api/reviews/appointment/:appointmentId
 */
export async function getReviewByAppointment(
  appointmentId,
  auth = {},
  { signal, baseUrl = getHospitalApiUrl() } = {}
) {
  const encodedAppointmentId = requireParam(appointmentId, 'appointmentId');
  const res = await authFetch(
    `${baseUrl}/api/reviews/appointment/${encodedAppointmentId}`,
    {
      method: 'GET',
      signal,
    },
    auth
  );
  return parseJsonResponse(res, 'Failed to load appointment review.');
}

/**
 * Dismiss the review prompt for an appointment ("Maybe Later").
 * POST /api/reviews/appointment/:appointmentId/dismiss
 */
export async function dismissReviewPrompt(
  appointmentId,
  auth = {},
  { baseUrl = getHospitalApiUrl() } = {}
) {
  const encodedAppointmentId = requireParam(appointmentId, 'appointmentId');
  const res = await authFetch(
    `${baseUrl}/api/reviews/appointment/${encodedAppointmentId}/dismiss`,
    {
      method: 'POST',
    },
    auth
  );
  return parseJsonResponse(res, 'Failed to dismiss review prompt.');
}

/**
 * Report a published review for moderation.
 * POST /api/reviews/:reviewId/report
 */
export async function reportReview(
  reviewId,
  { reason, note, details = '' },
  auth = {},
  { baseUrl = getHospitalApiUrl() } = {}
) {
  const encodedReviewId = requireParam(reviewId, 'reviewId');
  const res = await authFetch(
    `${baseUrl}/api/reviews/${encodedReviewId}/report`,
    {
      method: 'POST',
      body: JSON.stringify({ reason, note: note ?? details ?? '' }),
    },
    auth
  );
  return parseJsonResponse(res, 'Failed to report review.');
}

/**
 * Admin: list reported reviews for moderation.
 * GET /api/reviews/admin/reports
 */
export async function getAdminReviewReports(
  { status = 'OPEN', page = 1, limit = 20 } = {},
  auth = {},
  { baseUrl = getHospitalApiUrl() } = {}
) {
  const qs = buildQueryString({ status, page, limit });
  const res = await authFetch(
    `${baseUrl}/api/reviews/admin/reports${qs}`,
    { method: 'GET' },
    auth
  );
  return parseJsonResponse(res, 'Failed to load reported reviews.');
}

/**
 * Admin: hide a review with a moderation reason.
 * POST /api/reviews/admin/:reviewId/hide
 */
export async function adminHideReview(
  reviewId,
  reason,
  auth = {},
  { baseUrl = getHospitalApiUrl() } = {}
) {
  const encodedReviewId = requireParam(reviewId, 'reviewId');
  const res = await authFetch(
    `${baseUrl}/api/reviews/admin/${encodedReviewId}/hide`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
    auth
  );
  return parseJsonResponse(res, 'Failed to hide review.');
}

/**
 * Admin: restore a hidden review.
 * POST /api/reviews/admin/:reviewId/restore
 */
export async function adminRestoreReview(
  reviewId,
  reason = '',
  auth = {},
  { baseUrl = getHospitalApiUrl() } = {}
) {
  const encodedReviewId = requireParam(reviewId, 'reviewId');
  const res = await authFetch(
    `${baseUrl}/api/reviews/admin/${encodedReviewId}/restore`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
    auth
  );
  return parseJsonResponse(res, 'Failed to restore review.');
}

/**
 * Admin: dismiss a review report without hiding the review.
 * POST /api/reviews/admin/reports/:reportId/dismiss
 */
export async function adminDismissReviewReport(
  reportId,
  reason = '',
  auth = {},
  { baseUrl = getHospitalApiUrl() } = {}
) {
  const encodedReportId = requireParam(reportId, 'reportId');
  const res = await authFetch(
    `${baseUrl}/api/reviews/admin/reports/${encodedReportId}/dismiss`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
    auth
  );
  return parseJsonResponse(res, 'Failed to dismiss review report.');
}
