import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'esbuild';
import {
  REPORT_CATEGORIES,
  REPORT_SHARE_CONSENT_TEXT,
  formatFileSize,
  listFamilyMedicalReports,
  listMedicalReports,
  revokeReportShare,
} from '../src/utils/medicalReportsApi.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_APP_ROOT = path.resolve(__dirname, '..');

let Selector;
let ManageSharing;
let UploadModal;
let tmpDir;

test.before(async () => {
  const cacheRoot = path.join(WEB_APP_ROOT, 'node_modules/.cache');
  await fs.mkdir(cacheRoot, { recursive: true });
  tmpDir = await fs.mkdtemp(path.join(cacheRoot, 'medical-reports-'));

  const selectorOut = path.join(tmpDir, 'selector.mjs');
  const shareOut = path.join(tmpDir, 'sharing.mjs');
  const uploadOut = path.join(tmpDir, 'upload.mjs');

  await Promise.all([
    build({
      entryPoints: [path.join(WEB_APP_ROOT, 'src/components/medical/MedicalReportSelector.jsx')],
      outfile: selectorOut,
      bundle: true,
      format: 'esm',
      platform: 'node',
      jsx: 'automatic',
      external: ['react', 'react-dom', 'lucide-react'],
      loader: { '.css': 'empty' },
      define: { 'import.meta.env': '{}' },
    }),
    build({
      entryPoints: [path.join(WEB_APP_ROOT, 'src/components/medical/ManageSharingModal.jsx')],
      outfile: shareOut,
      bundle: true,
      format: 'esm',
      platform: 'node',
      jsx: 'automatic',
      external: ['react', 'react-dom', 'lucide-react'],
      loader: { '.css': 'empty' },
      define: { 'import.meta.env': '{}' },
    }),
    build({
      entryPoints: [path.join(WEB_APP_ROOT, 'src/components/medical/UploadReportModal.jsx')],
      outfile: uploadOut,
      bundle: true,
      format: 'esm',
      platform: 'node',
      jsx: 'automatic',
      external: ['react', 'react-dom', 'lucide-react'],
      loader: { '.css': 'empty' },
      define: { 'import.meta.env': '{}' },
    }),
  ]);

  Selector = (await import(pathToFileURL(selectorOut).href)).default;
  ManageSharing = (await import(pathToFileURL(shareOut).href)).default;
  UploadModal = (await import(pathToFileURL(uploadOut).href)).default;
});

test.after(async () => {
  if (tmpDir) {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('MedicalReportSelector is OFF by default and renders consent text when reports selected', () => {
  const offHtml = renderToStaticMarkup(
    React.createElement(Selector, {
      patientType: 'SELF',
      enabled: false,
      selectedReportIds: [],
      consentChecked: false,
    })
  );
  assert.match(offHtml, /Share Medical Reports \(Optional\)/);
  assert.match(offHtml, />Off</);
  assert.doesNotMatch(offHtml, /Select All/);

  assert.equal(
    REPORT_SHARE_CONSENT_TEXT,
    'Only the reports you select will be shared with the assigned doctor for this appointment. You can manage or revoke sharing from your medical records.'
  );
});

test('ManageSharingModal displays revocation limitation notice', () => {
  const html = renderToStaticMarkup(
    React.createElement(ManageSharing, {
      isOpen: true,
      report: { id: 'r1', title: 'CBC', category: 'Blood Test' },
      onClose: () => {},
    })
  );
  assert.match(html, /cannot recall copies already downloaded or alter finalized clinical records/);
});

test('UploadReportModal renders drag-and-drop, categories, and patient association', () => {
  const html = renderToStaticMarkup(
    React.createElement(UploadModal, {
      isOpen: true,
      onClose: () => {},
      familyMembers: [{ id: 'd1', fullName: 'Sunita', relationship: 'Mother' }],
    })
  );
  assert.match(html, /Drag &amp; drop your PDF here/);
  assert.match(html, /Associated Patient/);
  assert.ok(REPORT_CATEGORIES.includes('Blood Test'));
  assert.ok(REPORT_CATEGORIES.includes('Discharge Summary'));
});

test('medicalReportsApi calls expected endpoints and formats file sizes', async () => {
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(2048), '2.0 KB');
  assert.equal(formatFileSize(2 * 1024 * 1024), '2.00 MB');

  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    return new Response(JSON.stringify({ success: true, data: { reports: [] } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const auth = { accessToken: 'tok' };
  const opts = { baseUrl: 'http://consult.test' };
  try {
    await listMedicalReports({ patientType: 'SELF', ...opts }, auth);
    await listFamilyMedicalReports('dep-1', auth, opts);
    await revokeReportShare('share-1', auth, opts);

    assert.equal(calls[0].url, 'http://consult.test/api/medical-reports?patientType=SELF');
    assert.equal(calls[1].url, 'http://consult.test/api/medical-reports/family/dep-1');
    assert.equal(calls[2].url, 'http://consult.test/api/medical-report-shares/share-1/revoke');
    assert.equal(calls[2].options.method, 'POST');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
