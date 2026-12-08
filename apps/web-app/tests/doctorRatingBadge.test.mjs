import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL as __toFileUrl } from 'node:url';
import fs from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'esbuild';
import { searchPublicDoctors } from '../src/utils/reviewsApi.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_APP_ROOT = path.resolve(__dirname, '..');

let components;
let tmpDir;

test.before(async () => {
  const cacheRoot = path.join(WEB_APP_ROOT, 'node_modules/.cache');
  await fs.mkdir(cacheRoot, { recursive: true });
  tmpDir = await fs.mkdtemp(path.join(cacheRoot, 'doctor-rating-badge-'));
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

test('DoctorRatingBadge renders "4.8 ★ (124 reviews)" for rated doctors and "Not rated yet" for unrated', () => {
  const { DoctorRatingBadge } = components;

  const ratedHtml = renderToStaticMarkup(
    React.createElement(DoctorRatingBadge, {
      ratingSummary: { averageRating: 4.8, totalReviews: 124 },
    })
  );
  assert.match(ratedHtml, /4\.8 ★ \(124 reviews\)/);
  assert.match(ratedHtml, /role="img"/);

  const singularHtml = renderToStaticMarkup(
    React.createElement(DoctorRatingBadge, {
      ratingSummary: { averageRating: 4.5, totalReviews: 1 },
    })
  );
  assert.match(singularHtml, /4\.5 ★ \(1 review\)/);

  const unratedHtml = renderToStaticMarkup(
    React.createElement(DoctorRatingBadge, {
      ratingSummary: { averageRating: null, totalReviews: 0 },
    })
  );
  assert.match(unratedHtml, /Not rated yet/);
  assert.doesNotMatch(unratedHtml, /5\.0|0\.0|role="img"/);
});

test('sortDoctorsByRating puts unrated doctors last and tie-breaks by review count', () => {
  const { sortDoctorsByRating } = components;
  const doctors = [
    { doctorId: 'd-unrated', name: 'Dr. Beta', ratingSummary: { averageRating: null, totalReviews: 0 } },
    { doctorId: 'd-tie-low', name: 'Dr. Low', ratingSummary: { averageRating: 4.8, totalReviews: 10 } },
    { doctorId: 'd-tie-high', name: 'Dr. High', ratingSummary: { averageRating: 4.8, totalReviews: 124 } },
  ];

  const sorted = sortDoctorsByRating(doctors);
  assert.deepEqual(
    sorted.map((d) => d.doctorId),
    ['d-tie-high', 'd-tie-low', 'd-unrated']
  );
});

test('searchPublicDoctors calls GET /api/doctors with sort and query params', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(
      JSON.stringify({ success: true, data: { doctors: [] } }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    await searchPublicDoctors({
      q: 'cardio',
      sort: 'highest_rated',
      baseUrl: 'http://hospital.test',
    });
    assert.equal(
      calls[0].url,
      'http://hospital.test/api/doctors?q=cardio&sort=highest_rated'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
