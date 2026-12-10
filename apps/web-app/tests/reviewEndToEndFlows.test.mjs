import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL as __toFileUrl } from 'node:url';
import fs from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'esbuild';
import {
  clearAllBlockedWorkflows,
  isReviewPromptBlocked,
  setWorkflowBlocked,
} from '../src/utils/reviewBlocking.js';
import { pickNextAutoPromptAppointment } from '../src/utils/reviewPromptLogic.js';
import { setRazorpayCheckoutActive } from '../src/utils/razorpay.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_APP_ROOT = path.resolve(__dirname, '..');

let components;
let tmpDir;

test.before(async () => {
  const cacheRoot = path.join(WEB_APP_ROOT, 'node_modules/.cache');
  await fs.mkdir(cacheRoot, { recursive: true });
  tmpDir = await fs.mkdtemp(path.join(cacheRoot, 'e2e-flows-'));
  const outfile = path.join(tmpDir, 'reviews-bundle.mjs');

  await build({
    entryPoints: [path.join(WEB_APP_ROOT, 'src/components/reviews/index.js')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'lucide-react'],
    loader: { '.css': 'empty' },
    define: { 'import.meta.env': '{}' },
  });

  components = await import(__toFileUrl(outfile).href);
});

test.after(async () => {
  clearAllBlockedWorkflows();
  if (tmpDir) {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('E2E state flow: paid Razorpay booking & free Rs 0 booking eligibility, second visit, and dismissal cooldown', () => {
  const { isAppointmentEligibleForReview } = components;
  const patient = { id: 'pat-1', role: 'patient' };

  // 1. During Razorpay checkout, automatic prompt is blocked
  setRazorpayCheckoutActive(true);
  assert.equal(isReviewPromptBlocked({ pathname: '/checkout', user: patient }), true);
  setRazorpayCheckoutActive(false);

  // 2. Paid completed consultation & free Rs 0 completed consultation are both eligible
  const paidCompleted = {
    _id: 'appt-paid-1',
    doctorId: 'doc-1',
    status: 'completed',
    paymentStatus: 'paid',
    amount: 50000,
    consultationFinalized: true,
    completedAt: '2026-12-01T10:00:00Z',
  };
  const freeCompleted = {
    _id: 'appt-free-2',
    doctorId: 'doc-1',
    status: 'completed',
    paymentStatus: 'unpaid',
    amount: 0,
    consultationFinalized: true,
    completedAt: '2026-12-05T10:00:00Z',
  };

  assert.equal(isAppointmentEligibleForReview(paidCompleted), true);
  assert.equal(isAppointmentEligibleForReview(freeCompleted), true);

  // 3. Second visit to same doctor gets its own eligible entry
  const firstPick = pickNextAutoPromptAppointment(
    [
      { appointmentId: paidCompleted._id, completedAt: paidCompleted.completedAt },
      { appointmentId: freeCompleted._id, completedAt: freeCompleted.completedAt },
    ],
    { hasAutoPromptedThisSession: false }
  );
  assert.equal(firstPick?.appointmentId, 'appt-free-2');

  // 4. Dismissal cooldown skips dismissed appointment; offline completion + fresh login recovers non-dismissed
  const afterDismiss = pickNextAutoPromptAppointment(
    [
      { appointmentId: paidCompleted._id, completedAt: paidCompleted.completedAt },
      { appointmentId: freeCompleted._id, completedAt: freeCompleted.completedAt },
    ],
    {
      cooldownDismissedIds: new Set(['appt-free-2']),
      hasAutoPromptedThisSession: false,
    }
  );
  assert.equal(afterDismiss?.appointmentId, 'appt-paid-1');
});

test('DoctorReviewCard escapes XSS strings via React plain-text rendering', () => {
  const { DoctorReviewCard } = components;
  const html = renderToStaticMarkup(
    React.createElement(DoctorReviewCard, {
      review: {
        id: 'r-xss',
        rating: 5,
        feedback: '<script>alert("xss")</script>',
        reviewerDisplayName: '<img src=x onerror=alert(1)>',
        isVerifiedAppointment: true,
      },
    })
  );

  assert.doesNotMatch(html, /<script>/);
  assert.doesNotMatch(html, /<img[^>]*onerror/);
  assert.match(html, /&lt;script&gt;alert/);
});
