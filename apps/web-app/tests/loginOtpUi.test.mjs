import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL as __toFileUrl } from 'node:url';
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
  tmpDir = await fs.mkdtemp(path.join(cacheRoot, 'login-otp-ui-'));
});

test.after(async () => {
  if (tmpDir) {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

async function loadBundle() {
  const outfile = path.join(tmpDir, 'otp_ui_bundle.mjs');
  await build({
    stdin: {
      contents: `
        export { AuthProvider } from './src/context/AuthContext.jsx';
        export { default as OtpVerificationPage } from './src/pages/OtpVerificationPage.jsx';
      `,
      resolveDir: WEB_APP_ROOT,
      loader: 'js',
    },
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

test('Login OTP UI — OtpVerificationPage renders 6 digit boxes, email message, Verify OTP button, and resend countdown', async () => {
  globalThis.sessionStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  };

  const { AuthProvider, OtpVerificationPage } = await loadBundle();

  const futureExpiry = Date.now() + 5 * 60 * 1000;
  const futureResend = Date.now() + 45 * 1000;

  const html = renderToStaticMarkup(
    React.createElement(
      AuthProvider,
      null,
      React.createElement(
        MemoryRouter,
        {
          initialEntries: [
            {
              pathname: '/verify-otp',
              state: {
                otpToken: 'signed.otp.token',
                maskedEmail: 'u***r@gmail.com',
                expiresAtMs: futureExpiry,
                resendAvailableAtMs: futureResend,
              },
            },
          ],
        },
        React.createElement(OtpVerificationPage)
      )
    )
  );

  assert.match(html, /We&#x27;ve sent a 6-digit verification code to your email\./);
  assert.match(html, /u\*\*\*r@gmail\.com/);
  assert.match(html, /Verify OTP/);
  assert.match(html, /Resend OTP in \d+s/);

  const digitInputMatches = html.match(/Verification digit \d of 6/g) || [];
  assert.equal(digitInputMatches.length, 6);
});

test('Registration OTP UI — OtpVerificationPage renders Verify Registration heading for register flow', async () => {
  globalThis.sessionStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  };

  const { AuthProvider, OtpVerificationPage } = await loadBundle();

  const html = renderToStaticMarkup(
    React.createElement(
      AuthProvider,
      null,
      React.createElement(
        MemoryRouter,
        {
          initialEntries: [
            {
              pathname: '/verify-otp',
              state: {
                flow: 'register',
                registrationToken: 'signed.reg.token',
                maskedEmail: 'n***t@gmail.com',
                expiresAtMs: Date.now() + 5 * 60 * 1000,
                resendAvailableAtMs: Date.now() + 45 * 1000,
              },
            },
          ],
        },
        React.createElement(OtpVerificationPage)
      )
    )
  );

  assert.match(html, /Verify Registration/);
  assert.match(html, /n\*\*\*t@gmail\.com/);
});
