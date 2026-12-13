import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL as __toFileUrl } from 'node:url';
import fs from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { build } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_APP_ROOT = path.resolve(__dirname, '..');
const srcRoot = path.join(WEB_APP_ROOT, 'src');

let tmpDir;

test.before(async () => {
  const cacheRoot = path.join(WEB_APP_ROOT, 'node_modules/.cache');
  await fs.mkdir(cacheRoot, { recursive: true });
  tmpDir = await fs.mkdtemp(path.join(cacheRoot, 'phase5-profiles-'));
});

test.after(async () => {
  if (tmpDir) {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

async function loadModule(relPath) {
  const safeName = relPath.replace(/[^a-zA-Z0-9]/g, '_') + '.mjs';
  const outfile = path.join(tmpDir, safeName);
  await build({
    entryPoints: [path.join(srcRoot, relPath)],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react-router-dom', 'lucide-react'],
    loader: { '.css': 'empty' },
    define: { 'import.meta.env': '{}' },
  });
  return import(__toFileUrl(outfile).href);
}

test('Phase 5 Frontend — profileApi resolvePublicAvatarUrl handles public doctor URLs safely', async () => {
  const api = await loadModule('utils/profileApi.js');
  assert.equal(
    api.resolvePublicAvatarUrl('/api/users/public/doc-1/avatar?v=123'),
    'http://localhost:5001/api/users/public/doc-1/avatar?v=123'
  );
  assert.equal(api.resolvePublicAvatarUrl('/api/users/me/avatar?v=123'), '');
  assert.equal(api.resolvePublicAvatarUrl('https://cdn.example.com/a.jpg'), 'https://cdn.example.com/a.jpg');
});

test('Phase 5 Frontend — ProfileCompletenessCard renders percentage and missing fields', async () => {
  const { default: ProfileCompletenessCard } = await loadModule('components/ProfileCompletenessCard.jsx');
  const html = renderToStaticMarkup(
    React.createElement(ProfileCompletenessCard, {
      completeness: {
        percentage: 71,
        completedCount: 5,
        totalCount: 7,
        missingFields: [
          { key: 'phoneVerified', label: 'Verified phone number' },
          { key: 'avatar', label: 'Profile photo' },
        ],
      },
    })
  );
  assert.match(html, /71%/);
  assert.match(html, /5 of 7 items completed/);
  assert.match(html, /Verified phone number/);
});

test('Phase 5 Frontend — PatientProfilePage & DoctorProfilePage & AdminDoctorVerificationPanel render in SSR', async () => {
  const { default: PatientProfilePage } = await loadModule('pages/PatientProfilePage.jsx');
  const { default: DoctorProfilePage } = await loadModule('pages/DoctorProfilePage.jsx');
  const { default: AdminDoctorVerificationPanel } = await loadModule('components/AdminDoctorVerificationPanel.jsx');

  const patientHtml = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/patient/profile'] },
      React.createElement(PatientProfilePage)
    )
  );
  assert.match(patientHtml, /My Profile|Loading your profile/i);

  const doctorHtml = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/doctor/profile'] },
      React.createElement(DoctorProfilePage)
    )
  );
  assert.match(doctorHtml, /Doctor Profile|Loading doctor profile/i);

  const adminHtml = renderToStaticMarkup(
    React.createElement(AdminDoctorVerificationPanel, { auth: { accessToken: null } })
  );
  assert.match(adminHtml, /Doctor Credential Verifications/);
});

test('Phase 5 Frontend — PublicDoctorProfile route renders cleanly in SSR', async () => {
  const { default: PublicDoctorProfile } = await loadModule('pages/PublicDoctorProfile.jsx');
  const html = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/doctors/doc-1'] },
      React.createElement(
        Routes,
        null,
        React.createElement(Route, {
          path: '/doctors/:doctorId',
          element: React.createElement(PublicDoctorProfile),
        })
      )
    )
  );
  assert.match(html, /MediLink/);
});

test('Demo mode hides phone actions and retains email verification', async () => {
  const { default: Panel } = await loadModule('components/ContactVerificationPanel.jsx');
  const html = renderToStaticMarkup(React.createElement(Panel, { user: { phoneVerificationMode: 'disabled' } }));
  assert.match(html, /Demo mode/);
  assert.doesNotMatch(html, /Send OTP|Verify OTP|type="tel"/);
  assert.match(html, /Email Verification/);
});
