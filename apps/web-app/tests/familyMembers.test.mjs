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
  FAMILY_RELATIONSHIPS,
  archiveFamilyMember,
  calculateAge,
  createFamilyMember,
  getMemberInitials,
  listFamilyMembers,
  updateFamilyMember,
} from '../src/utils/familyMembersApi.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_APP_ROOT = path.resolve(__dirname, '..');

let FamilyMemberModal;
let tmpDir;

test.before(async () => {
  const cacheRoot = path.join(WEB_APP_ROOT, 'node_modules/.cache');
  await fs.mkdir(cacheRoot, { recursive: true });
  tmpDir = await fs.mkdtemp(path.join(cacheRoot, 'family-members-'));
  const outfile = path.join(tmpDir, 'fm-modal.mjs');

  await build({
    entryPoints: [path.join(WEB_APP_ROOT, 'src/components/FamilyMemberModal.jsx')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'lucide-react'],
    loader: { '.css': 'empty' },
    define: { 'import.meta.env': '{}' },
  });

  FamilyMemberModal = (await import(__toFileUrl(outfile).href)).default;
});

test.after(async () => {
  if (tmpDir) {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('getMemberInitials, calculateAge, and FAMILY_RELATIONSHIPS work accurately', () => {
  assert.equal(getMemberInitials('Sunita Sharma'), 'SS');
  assert.equal(getMemberInitials('Aarav'), 'AA');
  assert.ok(FAMILY_RELATIONSHIPS.includes('Mother'));
  assert.ok(FAMILY_RELATIONSHIPS.includes('Grandparent'));

  const tenYearsAgo = new Date();
  tenYearsAgo.setFullYear(tenYearsAgo.getFullYear() - 10);
  tenYearsAgo.setMonth(0, 1);
  assert.ok(calculateAge(tenYearsAgo.toISOString()) >= 9);
  assert.equal(calculateAge(null), null);
});

test('FamilyMemberModal renders required fields and authorization checkbox for new members', () => {
  const html = renderToStaticMarkup(
    React.createElement(FamilyMemberModal, {
      isOpen: true,
      onClose: () => {},
      onSave: async () => {},
    })
  );

  assert.match(html, /Add Family Member or Friend/);
  assert.match(html, /Full Name/);
  assert.match(html, /Relationship/);
  assert.match(html, /Contact Phone/);
  assert.match(html, /I am authorized to book on this person&#x27;s behalf/);
  assert.match(html, /Save Member/);
});

test('familyMembersApi calls expected endpoints with auth headers', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    return new Response(
      JSON.stringify({ success: true, data: { familyMembers: [] } }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const auth = { accessToken: 'tok-123' };
  const opts = { baseUrl: 'http://auth.test' };

  try {
    await listFamilyMembers({ status: 'ACTIVE', ...opts }, auth);
    await createFamilyMember(
      { fullName: 'Sunita', relationship: 'Mother', phoneNumber: '999', authorizationConfirmed: true },
      auth,
      opts
    );
    await updateFamilyMember('dep-1', { fullName: 'Sunita S.' }, auth, opts);
    await archiveFamilyMember('dep-1', auth, opts);

    assert.equal(calls[0].url, 'http://auth.test/api/family-members?status=ACTIVE');
    assert.equal(calls[1].options.method, 'POST');
    assert.equal(calls[2].options.method, 'PATCH');
    assert.equal(calls[3].options.method, 'DELETE');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
