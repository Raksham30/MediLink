import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAllBlockedWorkflows,
  getBlockedWorkflows,
  isAnyWorkflowBlocked,
  isBlockedRoute,
  isReviewPromptBlocked,
  setWorkflowBlocked,
  subscribeWorkflowBlocking,
} from '../src/utils/reviewBlocking.js';
import {
  REVIEW_PUBLISHED_TOAST,
  fetchWithRetry,
  pickNextAutoPromptAppointment,
  resolveNotificationReviewTarget,
  sortEligibleByRecent,
} from '../src/utils/reviewPromptLogic.js';
import { setRazorpayCheckoutActive } from '../src/utils/razorpay.js';

test.afterEach(() => {
  clearAllBlockedWorkflows();
});

test('single-popup-per-session rule picks most recent eligible appointment first', () => {
  const older = {
    appointmentId: 'appt-old',
    doctorName: 'Dr. Old',
    consultationDate: '2026-11-01T10:00:00Z',
  };
  const newest = {
    appointmentId: 'appt-new',
    doctorName: 'Dr. New',
    consultationDate: '2026-12-05T10:00:00Z',
  };
  const middle = {
    appointmentId: 'appt-mid',
    doctorName: 'Dr. Mid',
    consultationDate: '2026-11-20T10:00:00Z',
  };

  const sorted = sortEligibleByRecent([older, newest, middle]);
  assert.deepEqual(
    sorted.map((a) => a.appointmentId),
    ['appt-new', 'appt-mid', 'appt-old']
  );

  // First popup in session selects most recent
  const firstPick = pickNextAutoPromptAppointment([older, newest, middle], {
    hasAutoPromptedThisSession: false,
    isBlocked: false,
  });
  assert.equal(firstPick?.appointmentId, 'appt-new');

  // Subsequent evaluation in same session returns null (at most ONE automatic popup)
  const secondPick = pickNextAutoPromptAppointment([older, newest, middle], {
    hasAutoPromptedThisSession: true,
    isBlocked: false,
  });
  assert.equal(secondPick, null);
});

test('cooldown and submitted appointments are skipped until fresh session/backend recovery', () => {
  const appts = [
    { appointmentId: 'appt-1', consultationDate: '2026-12-05T10:00:00Z' },
    { appointmentId: 'appt-2', consultationDate: '2026-12-01T10:00:00Z' },
  ];

  // Dismissed in cooldown -> skipped, falls back to next eligible if not yet prompted
  const afterDismiss = pickNextAutoPromptAppointment(appts, {
    cooldownDismissedIds: new Set(['appt-1']),
    hasAutoPromptedThisSession: false,
  });
  assert.equal(afterDismiss?.appointmentId, 'appt-2');

  // Submitted -> never selected again
  const afterSubmit = pickNextAutoPromptAppointment(appts, {
    submittedIds: new Set(['appt-1', 'appt-2']),
    hasAutoPromptedThisSession: false,
  });
  assert.equal(afterSubmit, null);

  // Fresh login recovers backend-eligible appointment when not in cooldown
  const freshLoginPick = pickNextAutoPromptAppointment([appts[0]], {
    submittedIds: new Set(),
    cooldownDismissedIds: new Set(),
    hasAutoPromptedThisSession: false,
  });
  assert.equal(freshLoginPick?.appointmentId, 'appt-1');
});

test('blocking workflow checks cover checkout routes, auth routes, BookingModal, and Razorpay', () => {
  const patient = { id: 'p1', role: 'patient' };
  const doctor = { id: 'd1', role: 'doctor' };

  // Non-patient users are always blocked
  assert.equal(isReviewPromptBlocked({ pathname: '/patient', user: null }), true);
  assert.equal(isReviewPromptBlocked({ pathname: '/patient', user: doctor }), true);

  // Auth & checkout routes are blocked
  assert.equal(isBlockedRoute('/login'), true);
  assert.equal(isBlockedRoute('/auth'), true);
  assert.equal(isBlockedRoute('/register'), true);
  assert.equal(isBlockedRoute('/checkout'), true);
  assert.equal(isBlockedRoute('/patient/checkout'), true);
  assert.equal(isBlockedRoute('/patient'), false);

  assert.equal(isReviewPromptBlocked({ pathname: '/checkout', user: patient }), true);
  assert.equal(isReviewPromptBlocked({ pathname: '/login', user: patient }), true);
  assert.equal(isReviewPromptBlocked({ pathname: '/patient', user: patient }), false);

  // BookingModal flag blocks prompt while open and unblocks when closed
  const events = [];
  const unsubscribe = subscribeWorkflowBlocking((list) => events.push(list));

  setWorkflowBlocked('booking_modal', true);
  assert.equal(isAnyWorkflowBlocked(), true);
  assert.deepEqual(getBlockedWorkflows(), ['booking_modal']);
  assert.equal(isReviewPromptBlocked({ pathname: '/patient', user: patient }), true);

  setWorkflowBlocked('booking_modal', false);
  assert.equal(isAnyWorkflowBlocked(), false);
  assert.equal(isReviewPromptBlocked({ pathname: '/patient', user: patient }), false);

  // Razorpay popup flag blocks prompt during payment and clears on success/failure/dismissal
  setRazorpayCheckoutActive(true);
  assert.equal(isReviewPromptBlocked({ pathname: '/patient', user: patient }), true);
  setRazorpayCheckoutActive(false);
  assert.equal(isReviewPromptBlocked({ pathname: '/patient', user: patient }), false);

  unsubscribe();
  assert.equal(events.length, 4);
});

test('fetchWithRetry retries transient errors and stops immediately on 401 session expiry', async () => {
  let transientAttempts = 0;
  const result = await fetchWithRetry(
    async () => {
      transientAttempts += 1;
      if (transientAttempts < 3) {
        const err = new Error('Server busy');
        err.status = 503;
        throw err;
      }
      return { eligibleAppointments: [{ appointmentId: 'a1' }] };
    },
    { maxRetries: 2, baseDelayMs: 1, sleep: async () => {} }
  );
  assert.equal(transientAttempts, 3);
  assert.equal(result.eligibleAppointments.length, 1);

  let authAttempts = 0;
  await assert.rejects(
    () =>
      fetchWithRetry(
        async () => {
          authAttempts += 1;
          const err = new Error('Unauthorized');
          err.status = 401;
          throw err;
        },
        { maxRetries: 2, baseDelayMs: 1, sleep: async () => {} }
      ),
    (err) => err.status === 401
  );
  assert.equal(authAttempts, 1);
});

test('notification click resolves REVIEW_REQUEST target and ignores cooldown', () => {
  const notif = {
    _id: 'n1',
    type: 'REVIEW_REQUEST',
    appointmentId: 'appt-cooled-down',
    details: {
      doctorId: 'doc-9',
      hospitalId: 'hosp-2',
      doctorName: 'Dr. Meera',
      specialization: 'Dermatology',
      hospitalName: 'MediLink Skin Clinic',
      completedAt: '2026-12-06T11:00:00Z',
    },
  };

  // Even when not in eligibleAppointments (e.g. cooled down on backend),
  // manual notification click resolves the target for that appointment
  const target = resolveNotificationReviewTarget(notif, {
    eligibleAppointments: [],
    submittedIds: new Set(),
  });
  assert.equal(target?.appointmentId, 'appt-cooled-down');
  assert.equal(target?.doctorName, 'Dr. Meera');
  assert.equal(target?.specialization, 'Dermatology');

  // Already submitted appointment is not reopened
  const alreadySubmitted = resolveNotificationReviewTarget(notif, {
    eligibleAppointments: [],
    submittedIds: new Set(['appt-cooled-down']),
  });
  assert.equal(alreadySubmitted, null);

  // Non-review notifications are ignored
  assert.equal(
    resolveNotificationReviewTarget({ type: 'BOOKING_CONFIRMED', appointmentId: 'a1' }),
    null
  );
});

test('toast copy matches exact required confirmation text', () => {
  assert.equal(
    REVIEW_PUBLISHED_TOAST,
    'Thank you for your feedback! Your review has been published.'
  );
});
