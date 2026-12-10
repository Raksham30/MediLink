import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL as __toFileUrl } from 'node:url';
import fs from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_APP_ROOT = path.resolve(__dirname, '..');

let components;
let tmpDir;

test.before(async () => {
  const cacheRoot = path.join(WEB_APP_ROOT, 'node_modules/.cache');
  await fs.mkdir(cacheRoot, { recursive: true });
  tmpDir = await fs.mkdtemp(path.join(cacheRoot, 'patient-review-actions-'));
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
  if (tmpDir) {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('completed + unreviewed appointment renders "Write a Review" button', () => {
  const { PatientReviewActions, isAppointmentEligibleForReview } = components;
  const completedAppt = {
    _id: 'appt-completed-1',
    status: 'completed',
    paymentStatus: 'paid',
    consultationFinalized: true,
  };

  assert.equal(isAppointmentEligibleForReview(completedAppt), true);

  const html = renderToStaticMarkup(
    React.createElement(PatientReviewActions, {
      appointment: completedAppt,
      review: null,
      onWriteReview: () => {},
    })
  );

  assert.match(html, /Write a Review/);
  assert.doesNotMatch(html, /View Review/);
  assert.doesNotMatch(html, /Edit Review/);
  assert.doesNotMatch(html, /Delete Review/);
});

test('already reviewed appointment renders rating + View, Edit, Delete, and Edited badge when edited', () => {
  const { PatientReviewActions } = components;
  const completedAppt = {
    _id: 'appt-reviewed-1',
    status: 'completed',
    paymentStatus: 'paid',
  };

  const uneditedHtml = renderToStaticMarkup(
    React.createElement(PatientReviewActions, {
      appointment: completedAppt,
      review: {
        id: 'rev-1',
        appointmentId: 'appt-reviewed-1',
        rating: 5,
        feedback: 'Very helpful',
        isEdited: false,
      },
    })
  );

  assert.match(uneditedHtml, /aria-label="5\.0 out of 5 stars"/);
  assert.match(uneditedHtml, /View Review/);
  assert.match(uneditedHtml, /Edit Review/);
  assert.match(uneditedHtml, /Delete Review/);
  assert.doesNotMatch(uneditedHtml, />Edited</);

  const editedHtml = renderToStaticMarkup(
    React.createElement(PatientReviewActions, {
      appointment: completedAppt,
      review: {
        id: 'rev-1',
        appointmentId: 'appt-reviewed-1',
        rating: 4,
        feedback: 'Updated feedback',
        isEdited: true,
        editedAt: '2026-12-06T12:00:00Z',
      },
    })
  );

  assert.match(editedHtml, /aria-label="4\.0 out of 5 stars"/);
  assert.match(editedHtml, />Edited</);
});

test('non-eligible appointments render no review actions', () => {
  const { PatientReviewActions, isAppointmentEligibleForReview } = components;
  const nonEligibleCases = [
    { _id: 'a-upcoming', status: 'scheduled', paymentStatus: 'paid' },
    { _id: 'a-cancelled', status: 'cancelled', paymentStatus: 'refunded' },
    { _id: 'a-noshow', status: 'no_show', paymentStatus: 'paid' },
    { _id: 'a-noshow-dash', status: 'no-show', paymentStatus: 'paid' },
    { _id: 'a-pending-pay', status: 'completed', paymentStatus: 'pending' },
    { _id: 'a-refunded', status: 'completed', paymentStatus: 'refunded' },
    {
      _id: 'a-in-progress',
      status: 'completed',
      paymentStatus: 'paid',
      consultationFinalized: false,
    },
  ];

  for (const appt of nonEligibleCases) {
    assert.equal(
      isAppointmentEligibleForReview(appt),
      false,
      `${appt._id} should not be eligible`
    );
    const html = renderToStaticMarkup(
      React.createElement(PatientReviewActions, {
        appointment: appt,
        review: null,
      })
    );
    assert.equal(html, '', `${appt._id} should render no review actions`);
  }
});

test('ViewReviewModal, EditReviewModal (prefilled ReviewForm), and DeleteReviewModal (confirmation) render properly', () => {
  const { ViewReviewModal, EditReviewModal, DeleteReviewModal } = components;
  const review = {
    id: 'rev-9',
    appointmentId: 'appt-9',
    doctorName: 'Dr. Kavita Nair',
    specialization: 'Pediatrics',
    hospitalName: 'MediLink Care',
    rating: 4,
    feedback: 'Clear diagnosis and kind staff.',
    isEdited: true,
    editedAt: '2026-12-07T09:00:00Z',
  };

  const viewHtml = renderToStaticMarkup(
    React.createElement(ViewReviewModal, {
      isOpen: true,
      review,
      onClose: () => {},
    })
  );
  assert.match(viewHtml, /Your Consultation Review/);
  assert.match(viewHtml, /Dr\. Kavita Nair/);
  assert.match(viewHtml, />Edited</);
  assert.match(viewHtml, /Clear diagnosis and kind staff\./);

  const editHtml = renderToStaticMarkup(
    React.createElement(EditReviewModal, {
      isOpen: true,
      review,
      onClose: () => {},
      onSubmit: async () => {},
    })
  );
  assert.match(editHtml, /Edit Your Review/);
  assert.match(editHtml, /4 — Good/);
  assert.match(editHtml, /Clear diagnosis and kind staff\./);
  assert.match(editHtml, /Save Changes/);
  assert.doesNotMatch(editHtml, /I understand and consent/);

  const deleteHtml = renderToStaticMarkup(
    React.createElement(DeleteReviewModal, {
      isOpen: true,
      review,
      onClose: () => {},
      onConfirm: async () => {},
    })
  );
  assert.match(deleteHtml, /role="dialog"/);
  assert.match(deleteHtml, /Delete Review\?/);
  assert.match(deleteHtml, /Dr\. Kavita Nair/);
  assert.match(deleteHtml, /Cancel/);
  assert.match(deleteHtml, /Delete Review/);
});
