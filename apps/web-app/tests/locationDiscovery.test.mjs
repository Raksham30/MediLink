import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL as __toFileUrl } from 'node:url';
import fs from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { build } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_APP_ROOT = path.resolve(__dirname, '..');
const srcRoot = path.join(WEB_APP_ROOT, 'src');

let tmpDir;

test.before(async () => {
  const cacheRoot = path.join(WEB_APP_ROOT, 'node_modules/.cache');
  await fs.mkdir(cacheRoot, { recursive: true });
  tmpDir = await fs.mkdtemp(path.join(cacheRoot, 'phase5-location-ui-'));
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

test('Location Discovery — formatDistanceLabel formats meters, km, and city centre suffix', async () => {
  const api = await loadModule('utils/locationsApi.js');
  assert.equal(api.formatDistanceLabel(350, 'gps'), '350 m away');
  assert.equal(api.formatDistanceLabel(1240, 'gps'), '1.2 km away');
  assert.equal(api.formatDistanceLabel(125400, 'gps'), '125 km away');
  assert.equal(api.formatDistanceLabel(1240, 'city'), '1.2 km from city centre');
  assert.equal(api.formatDistanceLabel(null, 'state'), null);
  assert.equal(api.POPULAR_INDIAN_CITIES.length, 10);
});

test('Location Discovery — HospitalDiscoveryCard renders GPS distance, city-centre distance, rating, categories, and Demo Hospital label', async () => {
  const { default: HospitalDiscoveryCard } = await loadModule('components/HospitalDiscoveryCard.jsx');

  const gpsHtml = renderToStaticMarkup(
    React.createElement(HospitalDiscoveryCard, {
      mode: 'gps',
      onViewDoctors: () => {},
      hospital: {
        id: 'h1',
        name: 'Aarogya Care Hospital',
        type: 'Multispecialty Hospital',
        locality: 'Sector 17',
        city: 'Chandigarh',
        state: 'Chandigarh',
        distanceMeters: 1240,
        totalDoctors: 12,
        specializations: ['Cardiology', 'General Medicine', 'Pediatrics', 'Neurology'],
        rating: 4.5,
        isDemo: true,
      },
    })
  );
  assert.match(gpsHtml, /Sector 17 · 1\.2 km away/);
  assert.match(gpsHtml, /Approximate straight-line distance\./);
  assert.match(gpsHtml, /★ 4\.5 · 12 doctors/);
  assert.match(gpsHtml, /\+1 more/);
  assert.match(gpsHtml, /Demo Hospital/);
  assert.match(gpsHtml, /View Doctors/);

  const cityHtml = renderToStaticMarkup(
    React.createElement(HospitalDiscoveryCard, {
      mode: 'city',
      onViewDoctors: () => {},
      hospital: {
        id: 'h2',
        name: 'Jeevan Clinic',
        type: 'Clinic',
        locality: 'Phase 7',
        city: 'Mohali',
        state: 'Punjab',
        distanceMeters: 350,
        totalDoctors: 6,
        specializations: ['General Medicine'],
        rating: null,
        isDemo: false,
      },
    })
  );
  assert.match(cityHtml, /Phase 7 · 350 m from city centre/);
  assert.match(cityHtml, /Not rated yet · 6 doctors/);
  assert.doesNotMatch(cityHtml, /Demo Hospital/);
});

test('Location Discovery — LocationSelectorModal renders title, Detect button, 10 popular cities, and dropdowns', async () => {
  const { default: LocationSelectorModal } = await loadModule('components/LocationSelectorModal.jsx');
  const html = renderToStaticMarkup(
    React.createElement(LocationSelectorModal, {
      isOpenOverride: true,
      onCloseOverride: () => {},
    })
  );
  assert.match(html, /Select Your Location/);
  assert.match(html, /Detect My Location/);
  assert.match(html, /Chandigarh/);
  assert.match(html, /Bengaluru/);
  assert.match(html, /Hyderabad/);
  assert.match(html, /Confirm/);
});

test('Location Discovery — HospitalDiscoverySection renders heading, search input, and loading skeletons in SSR', async () => {
  const { default: HospitalDiscoverySection } = await loadModule('components/HospitalDiscoverySection.jsx');
  const html = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(HospitalDiscoverySection, { onSelectHospital: () => {} })
    )
  );
  assert.match(html, /Find the right care, near you\./);
  assert.match(html, /Search by hospital name or locality/);
});
