import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL as __toFileUrl } from 'node:url';
import fs from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'esbuild';
import { getMyDoctorReviews } from '../src/utils/reviewsApi.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_APP_ROOT = path.resolve(__dirname, '..');

let components;
let tmpDir;

test.before(async () => {
  const cacheRoot = path.join(WEB_APP_ROOT, 'node_modules/.cache');
  await fs.mkdir(cacheRoot, { recursive: true });
  tmpDir = await fs.mkdtemp(path.join(cacheRoot, 'doctor-dashboard-reviews-'));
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

test('DoctorReviewsDashboard renders loading state initially without initialData', () => {
  const { DoctorReviewsDashboard, DOCTOR_DASHBOARD_PAGE_SIZE } = components;
  assert.equal(DOCTOR_DASHBOARD_PAGE_SIZE, 10);

  const html = renderToStaticMarkup(React.createElement(DoctorReviewsDashboard));
  assert.match(html, /Patient Ratings &amp; Reviews/);
  assert.match(html, /Read-only view/);
  assert.match(html, /Loading your published reviews\.\.\./);
});

test('DoctorReviewsDashboard renders summary, distribution, recent feedback, paginated list, and NO mutation actions', () => {
  const { DoctorReviewsDashboard } = components;

  const html = renderToStaticMarkup(
    React.createElement(DoctorReviewsDashboard, {
      initialData: {
        ratingSummary: {
          averageRating: 4.7,
          totalReviews: 15,
          hasReviews: true,
          ratingDistribution: {
            5: { count: 11, percentage: 73.3 },
            4: { count: 3, percentage: 20 },
            3: { count: 1, percentage: 6.7 },
            2: { count: 0, percentage: 0 },
            1: { count: 0, percentage: 0 },
          },
        },
        reviews: [
          {
            id: 'r1',
            rating: 5,
            feedback: 'Very thorough and reassuring.',
            reviewerDisplayName: 'Rohan S.',
            reviewerAvatarUrl: '',
            isVerifiedAppointment: true,
            publishedAt: '2026-12-03T10:00:00Z',
          },
        ],
        pagination: {
          page: 1,
          limit: 10,
          total: 15,
          totalPages: 2,
          hasMore: true,
        },
      },
    })
  );

  assert.match(html, /4\.7/);
  assert.match(html, /Based on 15 reviews/);
  assert.match(html, /Recent Feedback/);
  assert.match(html, /Very thorough and reassuring\./);
  assert.match(html, /Rohan S\./);
  assert.match(html, /Load More/);

  // Strictly read-only: no edit, delete, hide, reply, report, or submit actions
  assert.doesNotMatch(html, /Edit Review|Delete Review|Hide|Reply|Report|Submit Review/);
});

test('DoctorReviewsDashboard renders empty state when doctor has no published reviews', () => {
  const { DoctorReviewsDashboard } = components;

  const html = renderToStaticMarkup(
    React.createElement(DoctorReviewsDashboard, {
      initialData: {
        ratingSummary: {
          averageRating: null,
          totalReviews: 0,
          hasReviews: false,
          ratingDistribution: {
            5: { count: 0, percentage: 0 },
            4: { count: 0, percentage: 0 },
            3: { count: 0, percentage: 0 },
            2: { count: 0, percentage: 0 },
            1: { count: 0, percentage: 0 },
          },
        },
        reviews: [],
        pagination: { page: 1, limit: 10, total: 0, totalPages: 0, hasMore: false },
      },
    })
  );

  assert.match(html, /No ratings yet/);
  assert.match(html, /No published reviews yet/);
});

test('getMyDoctorReviews calls GET /api/doctors/me/reviews without client doctorId param', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(
      JSON.stringify({
        success: true,
        data: { ratingSummary: null, reviews: [], pagination: {} },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    await getMyDoctorReviews(
      { page: 2, limit: 10, sort: 'highest', baseUrl: 'http://hospital.test' },
      { accessToken: 'doc-jwt-token' }
    );

    assert.equal(
      calls[0].url,
      'http://hospital.test/api/doctors/me/reviews?page=2&limit=10&sort=highest'
    );
    assert.equal(calls[0].options.headers.Authorization, 'Bearer doc-jwt-token');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
