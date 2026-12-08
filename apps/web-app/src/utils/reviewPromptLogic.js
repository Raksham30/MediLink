export const REVIEW_PUBLISHED_TOAST =
  'Thank you for your feedback! Your review has been published.';

export const APPOINTMENTS_UPDATED_EVENT = 'medilink:appointments-updated';

/**
 * Sorts eligible appointments with the most recent consultation first.
 */
export function sortEligibleByRecent(appointments = []) {
  return [...appointments].sort((a, b) => {
    const timeA = new Date(a?.completedAt || a?.consultationDate || a?.appointmentDate || 0).getTime();
    const timeB = new Date(b?.completedAt || b?.consultationDate || b?.appointmentDate || 0).getTime();
    return (Number.isFinite(timeB) ? timeB : 0) - (Number.isFinite(timeA) ? timeA : 0);
  });
}

/**
 * Picks the single most recent eligible appointment that has not been
 * submitted or locally cooled down in the current session.
 */
export function pickNextAutoPromptAppointment(
  eligibleAppointments = [],
  {
    submittedIds = new Set(),
    cooldownDismissedIds = new Set(),
    hasAutoPromptedThisSession = false,
    isBlocked = false,
  } = {}
) {
  if (hasAutoPromptedThisSession || isBlocked) {
    return null;
  }

  const sorted = sortEligibleByRecent(eligibleAppointments);
  for (const appt of sorted) {
    if (!appt?.appointmentId) continue;
    if (submittedIds.has(appt.appointmentId)) continue;
    if (cooldownDismissedIds.has(appt.appointmentId)) continue;
    return appt;
  }
  return null;
}

/**
 * Executes an async operation with bounded retries on transient (5xx / network) errors.
 * Never retries 4xx client/auth errors.
 */
export async function fetchWithRetry(fn, { maxRetries = 2, baseDelayMs = 1500, sleep } = {}) {
  const wait =
    sleep ||
    ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));

  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      const status = err?.status;
      const isClientOrAuthError =
        typeof status === 'number' && status >= 400 && status < 500;
      const isAborted = err?.name === 'AbortError';

      if (isClientOrAuthError || isAborted || attempt >= maxRetries) {
        throw err;
      }

      const delay = baseDelayMs * Math.pow(2, attempt);
      attempt += 1;
      await wait(delay);
    }
  }
}

/**
 * Resolves the appointment payload when a patient clicks a REVIEW_REQUEST notification.
 * Manual notification clicks intentionally ignore cooldown and session auto-prompt limits,
 * but never open for an already-submitted appointment.
 */
export function resolveNotificationReviewTarget(
  notification,
  { eligibleAppointments = [], submittedIds = new Set() } = {}
) {
  if (!notification || notification.type !== 'REVIEW_REQUEST') {
    return null;
  }

  const appointmentId =
    notification.appointmentId || notification.details?.appointmentId;
  if (!appointmentId || submittedIds.has(appointmentId)) {
    return null;
  }

  const cached = eligibleAppointments.find(
    (item) => item.appointmentId === appointmentId
  );
  if (cached) {
    return cached;
  }

  const details = notification.details || {};
  return {
    appointmentId,
    doctorId: details.doctorId || '',
    hospitalId: details.hospitalId || '',
    doctorName: details.doctorName || 'Doctor',
    specialization: details.specialization || 'Consultation',
    hospitalName: details.hospitalName || 'MediLink Hospital',
    doctorAvatarUrl: details.doctorAvatarUrl || '',
    consultationDate: details.completedAt || details.appointmentDate || null,
    appointmentDate: details.appointmentDate || null,
  };
}

/**
 * Dispatches a browser-wide signal that appointments or review requests updated.
 */
export function notifyAppointmentsUpdated(detail = {}) {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') {
    return;
  }
  window.dispatchEvent(new CustomEvent(APPOINTMENTS_UPDATED_EVENT, { detail }));
}
