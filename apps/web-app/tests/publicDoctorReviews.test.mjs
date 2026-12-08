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
  tmpDir = await fs.mkdtemp(path.join(cacheRoot, 'public-doctor-reviews-'));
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

test('DoctorRatingSummary renders dynamic average, stars, count, verified indicator, and empty state', () => {
  const { DoctorRatingSummary } = components;

  const populatedHtml = renderToStaticMarkup(
    React.createElement(DoctorRatingSummary, {
      summary: {
        averageRating: 4.6,
        totalReviews: 23,
        hasReviews: true,
      },
    })
  );
  assert.match(populatedHtml, /4\.6/);
  assert.match(populatedHtml, /Based on 23 reviews/);
  assert.match(populatedHtml, /Verified appointment reviews/);

  const emptyHtml = renderToStaticMarkup(
    React.createElement(DoctorRatingSummary, {
      summary: {
        averageRating: null,
        totalReviews: 0,
        hasReviews: false,
      },
    })
  );
  assert.match(emptyHtml, /No ratings yet/);
  assert.match(emptyHtml, /Based on 0 reviews/);
});

test('RatingDistribution renders horizontal progress bars for 5 down to 1 with count and percentage', () => {
  const { RatingDistribution } = components;
  const html = renderToStaticMarkup(
    React.createElement(RatingDistribution, {
      distribution: {
        5: { count: 10, percentage: 50 },
        4: { count: 6, percentage: 30 },
        3: { count: 2, percentage: 10 },
        2: { count: 1, percentage: 5 },
        1: { count: 1, percentage: 5 },
      },
    })
  );

  assert.match(html, /5 stars: 10 reviews \(50%\)/);
  assert.match(html, /1 stars: 1 reviews \(5%\)/);
  assert.match(html, /10 \(50%\)/);
  assert.match(html, /6 \(30%\)/);
  assert.match(html, /<progress/);
});

test('DoctorReviewCard renders initials fallback, plain text, Verified Appointment, and Edited badge', () => {
  const { DoctorReviewCard, getReviewerInitials } = components;
  assert.equal(getReviewerInitials('Aarav Mehta'), 'AM');

  const html = renderToStaticMarkup(
    React.createElement(DoctorReviewCard, {
      review: {
        id: 'r1',
        rating: 5,
        feedback: 'Explained everything clearly.',
        reviewerDisplayName: 'Aarav Mehta',
        reviewerAvatarUrl: '',
        isVerifiedAppointment: true,
        publishedAt: '2026-12-01T10:00:00Z',
        isEdited: true,
        editedAt: '2026-12-02T10:00:00Z',
      },
      onReport: () => {},
    })
  );

  assert.match(html, />AM</);
  assert.match(html, /Aarav Mehta/);
  assert.match(html, /Explained everything clearly\./);
  assert.match(html, /Verified Appointment/);
  assert.match(html, />Edited</);
  assert.match(html, /Report/);
});

test('ReviewFilters renders sort (Most Recent, Highest, Lowest) and star filter (All, 5..1)', () => {
  const { ReviewFilters } = components;
  const html = renderToStaticMarkup(
    React.createElement(ReviewFilters, {
      sort: 'recent',
      ratingFilter: '',
      onSortChange: () => {},
      onRatingFilterChange: () => {},
    })
  );

  assert.match(html, /Most Recent/);
  assert.match(html, /Highest/);
  assert.match(html, /Lowest/);
  assert.match(html, /All/);
  assert.match(html, /value="5"/);
  assert.match(html, /value="1"/);
});

test('ReportReviewDialog enforces auth prompt when unauthenticated and renders report form when authenticated', () => {
  const { ReportReviewDialog } = components;
  const review = { id: 'rev-1', reviewerDisplayName: 'Patient' };

  const unauthHtml = renderToStaticMarkup(
    React.createElement(ReportReviewDialog, {
      isOpen: true,
      review,
      isAuthenticated: false,
      onClose: () => {},
    })
  );
  assert.match(unauthHtml, /Please sign in to report a review\./);
  assert.match(unauthHtml, /Sign In/);

  const authHtml = renderToStaticMarkup(
    React.createElement(ReportReviewDialog, {
      isOpen: true,
      review,
      isAuthenticated: true,
      onClose: () => {},
      onSubmitReport: async () => {},
    })
  );
  assert.match(authHtml, /Reason for reporting/);
  assert.match(authHtml, /Spam or promotional content/);
  assert.match(authHtml, /Submit Report/);
  assert.match(authHtml, /0 \/ 500/);
});

test('DoctorReviewsSection defaults to page size 10 and renders loading state initially', () => {
  const { DoctorReviewsSection, DEFAULT_REVIEWS_PAGE_SIZE } = components;
  assert.equal(DEFAULT_REVIEWS_PAGE_SIZE, 10);

  const html = renderToStaticMarkup(
    React.createElement(DoctorReviewsSection, {
      doctorId: 'doc-1',
    })
  );
  assert.match(html, /Ratings &amp; Reviews/);
  assert.match(html, /Loading patient reviews\.\.\./);
});
