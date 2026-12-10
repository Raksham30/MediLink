import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL as __toFileUrl } from 'node:url';
import fs from 'node:fs/promises';
import os from 'node:os';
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
  tmpDir = await fs.mkdtemp(path.join(cacheRoot, 'review-tests-'));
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

test('StarRating renders fractional fill percentages and accessible label', () => {
  const { StarRating } = components;
  const html = renderToStaticMarkup(
    React.createElement(StarRating, {
      rating: 4.3,
      showValue: true,
      reviewCount: 12,
    })
  );

  assert.match(html, /role="img"/);
  assert.match(html, /aria-label="4\.3 out of 5 stars, based on 12 reviews"/);
  assert.match(html, /width:100%/);
  assert.match(html, /width:30%/);
  assert.match(html, />4\.3</);
  assert.match(html, /\(12 reviews\)/);

  const emptyHtml = renderToStaticMarkup(
    React.createElement(StarRating, { rating: null })
  );
  assert.match(emptyHtml, /aria-label="No ratings yet"/);
});

test('InteractiveStarRating has NO preselected value, radio-group semantics, and 1-5 labels', () => {
  const { InteractiveStarRating, RATING_LABELS } = components;
  assert.deepEqual(RATING_LABELS, {
    1: 'Very Poor',
    2: 'Poor',
    3: 'Average',
    4: 'Good',
    5: 'Excellent',
  });

  const unselectedHtml = renderToStaticMarkup(
    React.createElement(InteractiveStarRating, { onChange: () => {} })
  );

  assert.match(unselectedHtml, /role="radiogroup"/);
  assert.match(unselectedHtml, /Select a rating/);
  assert.doesNotMatch(unselectedHtml, /checked=""|checked(?:=|\s|>)/);
  assert.match(unselectedHtml, /1 star - Very Poor/);
  assert.match(unselectedHtml, /2 stars - Poor/);
  assert.match(unselectedHtml, /3 stars - Average/);
  assert.match(unselectedHtml, /4 stars - Good/);
  assert.match(unselectedHtml, /5 stars - Excellent/);

  const selectedHtml = renderToStaticMarkup(
    React.createElement(InteractiveStarRating, { value: 4, onChange: () => {} })
  );
  assert.match(selectedHtml, /4 — Good/);
  assert.match(selectedHtml, /checked=""/);
});

test('ReviewForm renders placeholder, 1000 counter, consent notice, and disables submit without rating', () => {
  const { ReviewForm, DEFAULT_CONSENT_NOTICE, validateFeedbackText } = components;
  const html = renderToStaticMarkup(
    React.createElement(ReviewForm, {
      onSubmit: async () => {},
      onCancel: () => {},
    })
  );

  assert.match(html, /placeholder="Share your experience with the doctor\.\.\."/);
  assert.match(html, /maxLength="1000"/);
  assert.match(html, /0 \/ 1000/);
  assert.ok(html.includes(DEFAULT_CONSENT_NOTICE));
  assert.match(html, /<button[^>]*type="submit"[^>]*disabled=""/);
  assert.match(html, /Submit Review/);
  assert.match(html, /Maybe Later/);

  // Validation rejects HTML/script/links and preserves plain text
  assert.equal(validateFeedbackText('<b>Bold</b>').valid, false);
  assert.equal(validateFeedbackText('Visit https://example.com').valid, false);
  assert.equal(validateFeedbackText('a'.repeat(1001)).valid, false);
  assert.deepEqual(validateFeedbackText('  Very   attentive doctor.  '), {
    valid: true,
    feedback: 'Very attentive doctor.',
  });
});

test('ReviewModal renders heading, doctor details, initials fallback, and dialog aria attributes', () => {
  const { ReviewModal, getDoctorInitials } = components;

  assert.equal(getDoctorInitials('Dr. Priya Sharma'), 'PS');
  assert.equal(getDoctorInitials('Ananya'), 'AN');

  const closedHtml = renderToStaticMarkup(
    React.createElement(ReviewModal, { isOpen: false })
  );
  assert.equal(closedHtml, '');

  const openHtml = renderToStaticMarkup(
    React.createElement(ReviewModal, {
      isOpen: true,
      doctorName: 'Dr. Priya Sharma',
      specialization: 'Cardiology',
      hospitalName: 'MediLink Heart Center',
      consultationDate: '2026-12-01T10:00:00Z',
      onClose: () => {},
      onSubmit: async () => {},
    })
  );

  assert.match(openHtml, /role="dialog"/);
  assert.match(openHtml, /aria-modal="true"/);
  assert.match(openHtml, /aria-labelledby=/);
  assert.match(openHtml, /How was your consultation\?/);
  assert.match(openHtml, /Dr\. Priya Sharma/);
  assert.match(openHtml, /Cardiology • MediLink Heart Center/);
  assert.match(openHtml, />PS</);
  assert.match(openHtml, /aria-label="Close"/);
  assert.match(openHtml, /Submit Review/);
  assert.match(openHtml, /Maybe Later/);

  const withPhotoHtml = renderToStaticMarkup(
    React.createElement(ReviewModal, {
      isOpen: true,
      doctorName: 'Dr. Priya Sharma',
      doctorAvatarUrl: 'https://cdn.example.com/priya.jpg',
      onClose: () => {},
      onSubmit: async () => {},
    })
  );
  assert.match(withPhotoHtml, /<img[^>]*src="https:\/\/cdn\.example\.com\/priya\.jpg"/);
});

test('Review components never use dangerouslySetInnerHTML', async () => {
  const files = [
    'src/components/reviews/StarRating.jsx',
    'src/components/reviews/InteractiveStarRating.jsx',
    'src/components/reviews/ReviewForm.jsx',
    'src/components/reviews/ReviewModal.jsx',
  ];
  for (const rel of files) {
    const content = await fs.readFile(path.join(WEB_APP_ROOT, rel), 'utf8');
    assert.equal(
      content.includes('dangerouslySetInnerHTML'),
      false,
      `${rel} must not use dangerouslySetInnerHTML`
    );
  }
});
