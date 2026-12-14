const { test } = require('node:test');
const assert = require('node:assert/strict');
const { google } = require('googleapis');
const { getDeliveryConfig } = require('../src/utils/runtimeConfig');
const { sendRegistrationOtpEmail, sendLoginOtpEmail, sendWelcomeEmail } = require('../src/services/emailService');

const gmailEnv = {
  EMAIL_PROVIDER: 'gmail_api',
  GMAIL_CLIENT_ID: 'mock-client',
  GMAIL_CLIENT_SECRET: 'mock-secret',
  GMAIL_REFRESH_TOKEN: 'mock-refresh',
  GMAIL_SENDER_EMAIL: 'sender@example.org',
};
const input = { to: 'recipient@example.org', name: 'Patient', otp: '123456' };

test('Gmail validates only its own settings', t => {
  const original = process.env;
  t.after(() => { process.env = original; });
  process.env = { ...gmailEnv };
  assert.equal(getDeliveryConfig().sender.name, 'MediLink');
  for (const key of Object.keys(gmailEnv).slice(1)) {
    process.env = { ...gmailEnv, [key]: ' ' };
    assert.throws(getDeliveryConfig, new RegExp(key));
  }
  process.env = { ...gmailEnv, GMAIL_SENDER_EMAIL: 'bad' };
  assert.throws(getDeliveryConfig, /GMAIL_SENDER_EMAIL/);
  process.env = { ...gmailEnv, GMAIL_SENDER_NAME: 'Name\r\nBcc: other@example.org' };
  assert.throws(getDeliveryConfig, /GMAIL_SENDER_NAME/);
});

test('Gmail sends multipart mail via OAuth, refreshes expired access and sanitizes failures', async t => {
  const original = process.env;
  t.after(() => { process.env = original; });
  process.env = { ...original, ...gmailEnv, GMAIL_SENDER_NAME: 'Example Clinic' };
  const logs = [];
  t.mock.method(console, 'error', (...args) => logs.push(args));
  let auth, failure, raw;
  let tokens = 0;
  const gmail = google.gmail.bind(google);
  t.mock.method(google, 'gmail', options => {
    auth = options.auth;
    t.mock.method(auth.transporter, 'request', async opts => {
      if (failure) throw failure;
      if (String(opts.url).includes('oauth2.googleapis.com/token')) {
        tokens++;
        return { data: { access_token: 'mock-access', expires_in: 3600 } };
      }
      assert.match(String(opts.url), /^https:\/\/gmail.googleapis.com\/gmail\/v1\/users\/me\/messages\/send/);
      raw = opts.data.raw;
      return { data: { id: 'sent' } };
    });
    return gmail(options);
  });
  for (const [send, subject] of [
    [sendRegistrationOtpEmail, 'Verify Your MediLink Registration'],
    [sendLoginOtpEmail, 'Your MediLink Login Verification Code'],
    [sendWelcomeEmail, 'Welcome to MediLink!'],
    [args => sendLoginOtpEmail({ ...args, subject: 'Verify Your MediLink Email Address' }), 'Verify Your MediLink Email Address'],
  ]) {
    raw = null;
    assert.deepEqual(await send(input), { messageId: 'sent' });
    assert.ok(/^[\w-]+$/.test(raw));
    const mime = Buffer.from(raw, 'base64url').toString();
    for (const part of ['From: Example Clinic <sender@example.org>', 'To: ' + input.to,
      'Subject: ' + subject, 'multipart/alternative', 'text/plain', 'text/html']) {
      assert.ok(mime.includes(part), 'Missing ' + part);
    }
    if (send !== sendWelcomeEmail) assert.ok(mime.split(input.otp).length >= 3);
  }
  assert.equal(tokens, 1);
  auth.credentials.expiry_date = Date.now() - 1000;
  await sendWelcomeEmail(input);
  assert.equal(tokens, 2);

  for (const [status, error, reason] of [
    [403, { errors: [{ reason: 'insufficientPermissions' }] }, 'permission_denied'],
    [403, { errors: [{ reason: 'userRateLimitExceeded' }] }, 'rate_limit'],
    [429, {}, 'rate_limit'],
    [undefined, null, 'network_failure'],
    [400, 'invalid_grant', 'refresh_token_rejected'],
  ]) {
    if (status === 400) auth.credentials.expiry_date = Date.now() - 1000;
    failure = Object.assign(new Error('mock-access mock-secret mock-refresh ' + input.otp + raw), {
      response: status ? { status, config: {}, data: { error } } : undefined,
      code: status ? status : 'ECONNRESET',
    });
    await assert.rejects(sendLoginOtpEmail(input), {
      statusCode: 503, message: reason === 'rate_limit'
        ? 'Email delivery is busy. Please try again in a few minutes.'
        : 'Unable to send email right now. Please try again later.',
    });
    assert.deepEqual(logs.splice(0), [['[emailService] Delivery failed', {
      provider: 'gmail_api', status, timeout: false, reason,
    }]]);
  }
});

test('SMTP and Brevo still deliver without Gmail settings', async t => {
  const original = process.env;
  t.after(() => { process.env = original; });
  process.env = { SMTP_HOST: 'smtp.example.org', SMTP_USER: 'sender@example.org', SMTP_PASS: 'mock' };
  const transporterOverride = { sendMail: async () => ({ messageId: 'smtp' }) };
  assert.deepEqual(await sendWelcomeEmail({ ...input, transporterOverride }), { messageId: 'smtp' });
  process.env = { EMAIL_PROVIDER: 'brevo', BREVO_API_KEY: 'mock', BREVO_SENDER_EMAIL: 'sender@example.org' };
  t.mock.method(global, 'fetch', async () => Response.json({ messageId: 'brevo' }));
  assert.deepEqual(await sendRegistrationOtpEmail(input), { messageId: 'brevo' });
});
