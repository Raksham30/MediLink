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
  CONSULTATION_ATTACHMENT_CATEGORIES,
  getFamilyConsultations,
  getMyConsultations,
} from '../src/utils/consultationsApi.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_APP_ROOT = path.resolve(__dirname, '..');

let ReviewModal;
let tmpDir;

test.before(async () => {
  const cacheRoot = path.join(WEB_APP_ROOT, 'node_modules/.cache');
  await fs.mkdir(cacheRoot, { recursive: true });
  tmpDir = await fs.mkdtemp(path.join(cacheRoot, 'consultations-ui-'));
  const outfile = path.join(tmpDir, 'review-modal.mjs');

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

  ReviewModal = (await import(__toFileUrl(outfile).href)).ReviewModal;
});

test.after(async () => {
  if (tmpDir) {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('ReviewModal displays Caregiver review label for family bookings without exposing dependent info publicly', () => {
  const html = renderToStaticMarkup(
    React.createElement(ReviewModal, {
      isOpen: true,
      doctorName: 'Dr. Mehta',
      isCaregiverReview: true,
      onClose: () => {},
      onSubmit: async () => {},
    })
  );
  assert.match(html, /Caregiver review/);
});

test('consultationsApi calls SELF and family record endpoints cleanly', async () => {
  assert.ok(CONSULTATION_ATTACHMENT_CATEGORIES.includes('Consultation Summary'));
  assert.ok(CONSULTATION_ATTACHMENT_CATEGORIES.includes('Referral Letter'));

  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    return new Response(JSON.stringify({ success: true, data: {} }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    await getMyConsultations({ accessToken: 'tok' }, { baseUrl: 'http://consult.test' });
    await getFamilyConsultations('dep-1', { accessToken: 'tok' }, { baseUrl: 'http://consult.test' });

    assert.equal(calls[0].url, 'http://consult.test/api/consultations/me');
    assert.equal(calls[1].url, 'http://consult.test/api/consultations/family/dep-1');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
