import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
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
  tmpDir = await fs.mkdtemp(path.join(cacheRoot, 'phase6c-ai-ui-'));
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
  return import(pathToFileURL(outfile).href);
}

test('AI Welcome & Disclosure — renders greeting, 5 starters, and disables starters until disclosure accepted', async () => {
  const { default: AiWelcomeScreen } = await loadModule('components/ai/AiWelcomeScreen.jsx');

  const lockedHtml = renderToStaticMarkup(
    React.createElement(AiWelcomeScreen, {
      disclosureAccepted: false,
      onAcceptDisclosure: () => {},
      onSelectStarter: () => {},
    })
  );
  assert.ok(lockedHtml.includes('MediLink AI'));
  assert.ok(lockedHtml.includes('Headache'));
  assert.ok(lockedHtml.includes('Stomach discomfort'));
  assert.ok(lockedHtml.includes('Skin concern'));
  assert.ok(lockedHtml.includes('Unusual tiredness'));
  assert.ok(lockedHtml.includes('Unsure which doctor'));
  assert.ok(lockedHtml.includes('disabled=""'));

  const unlockedHtml = renderToStaticMarkup(
    React.createElement(AiWelcomeScreen, {
      disclosureAccepted: true,
      onAcceptDisclosure: () => {},
      onSelectStarter: () => {},
    })
  );
  assert.ok(!unlockedHtml.includes('disabled=""'));
});

test('SanitizedMarkdown — renders headings, bullets, bold and escapes raw HTML/scripts', async () => {
  const { SanitizedMarkdown } = await loadModule('utils/markdownSanitizer.jsx');

  const html = renderToStaticMarkup(
    React.createElement(SanitizedMarkdown, {
      content: '## Summary\n\n- **Rest** and hydrate\n- <script>alert("xss")</script>',
    })
  );

  assert.ok(html.includes('<h4 class="ai-md-heading">Summary</h4>'));
  assert.ok(html.includes('<strong>Rest</strong>'));
  assert.ok(!html.includes('<script>alert'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('EmergencyAlert — renders 112 guidance without any doctor cards or booking links', async () => {
  const { default: EmergencyAlert } = await loadModule('components/ai/EmergencyAlert.jsx');

  const html = renderToStaticMarkup(
    React.createElement(EmergencyAlert, {
      warningSigns: ['Severe chest pain with breathlessness'],
      nextSteps: ['Call 112 immediately'],
    })
  );

  assert.ok(html.includes('112'));
  assert.ok(html.includes('Immediate Emergency Guidance'));
  assert.ok(html.includes('Severe chest pain with breathlessness'));
  assert.ok(!html.includes('Book Appointment'));
  assert.ok(!html.includes('ai-doc-card'));
});

test('DoctorRecommendationCard — renders card data fidelity, labels, and booking handoff URL', async () => {
  const { default: DoctorRecommendationCard } = await loadModule(
    'components/ai/DoctorRecommendationCard.jsx'
  );

  const html = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(DoctorRecommendationCard, {
        doctor: {
          doctorId: 'doc-1',
          hospitalId: 'hosp-1',
          categoryId: 'cat-derm',
          name: 'Dr. Priya Sharma',
          specialization: 'Dermatology',
          experienceYears: 9,
          hospitalName: 'MediLink Skin Care',
          rating: 4.8,
          reviewCount: 24,
          isSampleRating: false,
          distanceKm: 2.3,
          distanceMode: 'gps',
          fee: { amount: 50000, currency: 'INR' },
          nextAvailableSlot: { date: '2026-12-09', time: '10:30 AM' },
          recommendationReasons: ['Matches the suggested specialization', 'Nearby hospital'],
          isDemo: true,
        },
      })
    )
  );

  assert.ok(html.includes('Dr. Priya Sharma'));
  assert.ok(html.includes('Dermatology'));
  assert.ok(html.includes('9 yrs exp'));
  assert.ok(html.includes('MediLink Skin Care'));
  assert.ok(html.includes('4.8'));
  assert.ok(html.includes('24 reviews'));
  assert.ok(html.includes('2.3 km away'));
  assert.ok(html.includes('Demo Doctor'));
  assert.ok(html.includes('/doctors/doc-1'));
  assert.ok(html.includes('/book-appointment?hospitalId=hosp-1&amp;categoryId=cat-derm&amp;doctorId=doc-1'));

  // Unrated + city_centre wording
  const unratedHtml = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(DoctorRecommendationCard, {
        doctor: {
          doctorId: 'doc-2',
          hospitalId: 'hosp-2',
          name: 'Dr. Unrated',
          specialization: 'General Medicine',
          hospitalName: 'City Clinic',
          rating: null,
          reviewCount: 0,
          distanceKm: 4.0,
          distanceMode: 'city_centre',
        },
      })
    )
  );
  assert.ok(unratedHtml.includes('Not rated yet'));
  assert.ok(unratedHtml.includes('4.0 km from city centre'));
});

test('AiChatSidebar — renders New Chat, conversation list, and mobile drawer open state', async () => {
  const { default: AiChatSidebar } = await loadModule('components/ai/AiChatSidebar.jsx');

  const html = renderToStaticMarkup(
    React.createElement(AiChatSidebar, {
      conversations: [
        { _id: 'c1', title: 'Dermatology Guidance', updatedAt: '2026-12-09T00:00:00Z' },
      ],
      activeConversationId: 'c1',
      isOpen: true,
      onClose: () => {},
      onNewChat: () => {},
      onSelectConversation: () => {},
      onDeleteConversation: () => {},
    })
  );

  assert.ok(html.includes('New Chat'));
  assert.ok(html.includes('Dermatology Guidance'));
  assert.ok(html.includes('ai-sidebar-open'));
  assert.ok(html.includes('ai-drawer-backdrop'));
});

test('aiApi — buildLocationPayload, formatBookingHandoffUrl, and refreshRecommendations endpoint path', async () => {
  const api = await loadModule('utils/aiApi.js');

  assert.deepEqual(
    api.buildLocationPayload({ mode: 'CITY', cityId: 'chd', city: 'Chandigarh', stateCode: 'CH' }),
    { mode: 'city', cityId: 'chd', city: 'Chandigarh', stateCode: 'CH', state: undefined }
  );
  assert.equal(
    api.formatBookingHandoffUrl({ hospitalId: 'h1', categoryId: 'c1', doctorId: 'd1' }),
    '/book-appointment?hospitalId=h1&categoryId=c1&doctorId=d1'
  );

  // Verify refreshRecommendations calls /recommendations (zero LLM call)
  const origFetch = global.fetch;
  let calledUrl = '';
  global.fetch = async (url) => {
    calledUrl = url;
    return { ok: true, status: 200, json: async () => ({ status: 'OK', recommendations: [] }) };
  };
  try {
    await api.refreshRecommendations(
      'conv-1',
      { location: { mode: 'CITY', city: 'Jammu' }, offset: 3, limit: 3 },
      { accessToken: 'tok' }
    );
    assert.ok(calledUrl.endsWith('/api/ai/conversations/conv-1/recommendations'));
  } finally {
    global.fetch = origFetch;
  }
});
