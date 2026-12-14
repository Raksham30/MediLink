const dns = require('dns').promises;
const nodemailer = require('nodemailer');
const { getSmtpConfig, getDeliveryConfig, isSmtpConfigured } = require('../utils/runtimeConfig');
const { AppError } = require('../middleware/errorHandler');

const hasValidEmailMx = async (email) => {
  const str = String(email || '').trim();
  const atIndex = str.lastIndexOf('@');
  if (atIndex < 1) return false;
  const domain = str.slice(atIndex + 1).toLowerCase();
  if (!domain || !domain.includes('.')) return false;

  try {
    const records = await dns.resolveMx(domain);
    return Array.isArray(records) && records.length > 0;
  } catch (err) {
    // ENOTFOUND / ENODATA / EAI_AGAIN -> invalid or non-receiving domain
    if (['ENOTFOUND', 'ENODATA', 'ESERVFAIL', 'EREFUSED'].includes(err.code)) {
      return false;
    }
    // On transient DNS timeout, don't block valid registrations
    return true;
  }
};

const escapeHtml = (value) =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

let cachedTransporter = null;
let cachedKey = '';

const getTransporter = (cfg = getSmtpConfig()) => {
  if (!isSmtpConfigured(cfg)) {
    throw new AppError(
      'Email delivery service is not configured. Please set SMTP_HOST (or SMTP_SERVICE), SMTP_USER, and SMTP_PASS in environment variables.',
      503
    );
  }

  const key = JSON.stringify([cfg.service, cfg.host, cfg.port, cfg.secure, cfg.user, cfg.pass]);
  if (cachedTransporter && cachedKey === key) {
    return cachedTransporter;
  }

  const transportOptions = cfg.service
    ? {
        service: cfg.service,
        auth: { user: cfg.user, pass: cfg.pass },
      }
    : {
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        auth: { user: cfg.user, pass: cfg.pass },
      };

  cachedTransporter = nodemailer.createTransport(transportOptions);
  cachedKey = key;
  return cachedTransporter;
};

// Brevo can echo arbitrary request fields. Only emit fixed diagnostic phrases.
const brevoReasons = [
  [/unrecogni[sz]ed ip|unauthori[sz]ed ip|ip.{0,80}(?:not allowed|not authori[sz]ed|blocked|whitelist|allowlist)/i, 'IP address not authorized'],
  [/smtp.{0,40}(?:not yet activated|not activated|inactive|disabled|suspended)/i, 'SMTP account inactive or suspended'],
  [/transactional.{0,60}(?:not activated|disabled|suspended|blocked)/i, 'Transactional email disabled or suspended'],
  [/account.{0,40}(?:suspended|disabled|blocked|deactivated)/i, 'Account suspended or blocked'],
  [/account.{0,40}(?:not yet activated|not activated|not validated|pending)/i, 'Account activation or validation pending'],
  [/sender.{0,100}(?:unverified|not verified|not validated|not valid|not authori[sz]ed|not allowed|inactive)/i, 'Sender not verified or authorized'],
  [/domain.{0,80}(?:not authenticated|not verified|not validated)/i, 'Domain not authenticated or verified'],
  [/key not found|invalid api[ -]?key|api[ -]?key.{0,40}(?:invalid|expired|disabled)/i, 'API key invalid or inactive'],
  [/permission|scope|not allowed to access|not authori[sz]ed to access/i, 'Insufficient access permissions'],
  [/credits?|quota|daily limit/i, 'Email credit or quota restriction'],
  [/rate limit|too many requests/i, 'Rate limit exceeded'],
  [/access denied|forbidden/i, 'Access denied'],
];

const brevoCodes = new Set([
  'unauthorized', 'forbidden', 'permission_denied', 'access_denied', 'not_enough_credits',
  'account_under_suspension', 'account_not_activated', 'invalid_parameter', 'missing_parameter',
  'invalid_request', 'method_not_allowed', 'out_of_range', 'duplicate_parameter',
  'duplicate_request', 'document_not_found', 'internal_error', 'too_many_requests',
  'rate_limit_exceeded', 'bad_request', 'not_acceptable', 'invalid_api_key', 'ip_not_authorized',
]);

const readBrevoError = async (response) => {
  const body = await response.json().catch(() => null);
  const message = typeof body?.message === 'string' ? body.message.slice(0, 2048) : '';
  const reason = brevoReasons.find(([pattern]) => pattern.test(message));
  return {
    brevoCode: brevoCodes.has(body?.code) ? body.code : 'unknown',
    brevoMessage: reason?.[1] || (message ? 'Unrecognized provider message withheld' : 'No JSON error message'),
  };
};

let gmailClient;
const sendGmail = async (cfg, message) => {
  // Reuse OAuth credentials across sends so Google can cache and refresh access tokens.
  if (!gmailClient) {
    const { google } = require('googleapis');
    const auth = new google.auth.OAuth2(cfg.clientId, cfg.clientSecret);
    auth.setCredentials({ refresh_token: cfg.refreshToken });
    gmailClient = google.gmail({ version: 'v1', auth });
  }
  const composer = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' });
  const { message: mime } = await composer.sendMail({ from: cfg.sender, ...message });
  const { data } = await gmailClient.users.messages.send({
    userId: 'me',
    requestBody: { raw: mime.toString('base64url') },
  }, { timeout: 15000 });
  if (!data?.id) throw new Error('Missing message ID');
  return { messageId: data.id };
};

// Google errors may contain the entire OAuth or MIME request. Log fixed categories only.
const gmailFailure = (error, status) => {
  const detail = error.response?.data?.error;
  const reason = detail?.errors?.[0]?.reason;
  if (status === 429 || detail?.status === 'RESOURCE_EXHAUSTED' ||
      ['rateLimitExceeded', 'userRateLimitExceeded', 'dailyLimitExceeded', 'quotaExceeded'].includes(reason)) {
    return 'rate_limit';
  }
  if (detail === 'invalid_grant') return 'refresh_token_rejected';
  if (status === 401 || detail === 'invalid_client') return 'authentication_failed';
  if (status === 403 || detail === 'invalid_scope') return 'permission_denied';
  if (!error.response && error.code) return 'network_failure';
  return 'submission_failed';
};

const deliver = async ({ to, subject, text, html }, transporterOverride) => {
  let cfg;
  try {
    cfg = getDeliveryConfig();
  } catch (error) {
    console.error('[emailService] Configuration error', error.message);
    throw new AppError('Email delivery is unavailable. Please try again later.', 503);
  }

  let status;
  let signal;
  let diagnostics;
  try {
    if (cfg.provider === 'smtp') {
      const transporter = transporterOverride || getTransporter(cfg.smtp);
      const info = await transporter.sendMail({ from: cfg.smtp.from, to, subject, text, html });
      return { messageId: info?.messageId || null };
    }

    if (cfg.provider === 'gmail_api') {
      return await sendGmail(cfg, { to, subject, text, html });
    }

    signal = AbortSignal.timeout(cfg.timeout);
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: { 'api-key': cfg.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sender: cfg.sender, to: [{ email: to }], subject, htmlContent: html, textContent: text,
      }),
    });
    status = response.status;
    if (!response.ok) {
      diagnostics = await readBrevoError(response);
      throw new Error('Submission rejected');
    }
    const { messageId } = await response.json();
    if (!messageId) throw new Error('Missing message ID');
    return { messageId };
  } catch (error) {
    // Provider messages can include addresses, credentials or message content.
    if (cfg.provider === 'gmail_api') {
      const code = error.response?.status;
      if (Number.isInteger(code) && code >= 400 && code <= 599) status = code;
      diagnostics = { reason: gmailFailure(error, status) };
    }
    const timeout = signal?.aborted || ['AbortError', 'TimeoutError'].includes(error.name)
      || error.code === 'ETIMEDOUT';
    console.error('[emailService] Delivery failed', {
      provider: cfg.provider, status, timeout, ...diagnostics,
    });
    if (status === 429 || diagnostics?.reason === 'rate_limit') {
      throw new AppError('Email delivery is busy. Please try again in a few minutes.', 503);
    }
    throw new AppError(timeout
      ? 'Email delivery timed out. Please try again later.'
      : 'Unable to send email right now. Please try again later.', 503);
  }
};

const buildLoginOtpEmailHtml = ({ otp, name, expiryMinutes = 5, introLine, securityLine }) => {
  const safeName = escapeHtml(name);
  const safeOtp = escapeHtml(otp);
  const year = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>MediLink Verification Code</title>
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background-color:#f8fafc;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;box-shadow:0 10px 25px rgba(15,23,42,0.06);">
          <!-- Header -->
          <tr>
            <td style="background:linear-gradient(135deg,#059669 0%,#047857 100%);padding:28px 32px;text-align:center;">
              <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto;">
                <tr>
                  <td style="width:36px;height:36px;background-color:rgba(255,255,255,0.18);border-radius:10px;text-align:center;vertical-align:middle;color:#ffffff;font-size:20px;font-weight:800;">
                    +
                  </td>
                  <td style="padding-left:10px;color:#ffffff;font-size:24px;font-weight:800;letter-spacing:-0.02em;">
                    MediLink
                  </td>
                </tr>
              </table>
              <p style="margin:8px 0 0;color:#d1fae5;font-size:13px;font-weight:500;">
                Healthcare &amp; Hospital Management Platform
              </p>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:32px 32px 24px;">
              <h1 style="margin:0 0 12px;font-size:22px;font-weight:700;color:#0f172a;">
                Hello!
              </h1>
              ${
                safeName
                  ? `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#475569;">
                      Hi ${safeName}, ${escapeHtml(introLine || 'we received a sign-in request for your MediLink account.')}
                    </p>`
                  : ''
              }
              <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#475569;">
                Your verification code is:
              </p>

              <!-- OTP Box -->
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 24px;">
                <tr>
                  <td align="center" style="background-color:#ecfdf5;border:1.5px dashed #10b981;border-radius:12px;padding:20px 16px;">
                    <span style="display:inline-block;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:34px;font-weight:800;letter-spacing:10px;color:#065f46;line-height:1.2;">
                      ${safeOtp}
                    </span>
                  </td>
                </tr>
              </table>

              <!-- Security Notice -->
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 12px;">
                <tr>
                  <td style="background-color:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:14px 16px;">
                    <p style="margin:0;font-size:13px;line-height:1.5;color:#92400e;font-weight:600;">
                      This code will expire in ${expiryMinutes} minutes. Do not share it with anyone.
                    </p>
                  </td>
                </tr>
              </table>

              <p style="margin:16px 0 0;font-size:13px;line-height:1.5;color:#64748b;">
                ${escapeHtml(securityLine || 'If you did not try to sign in to MediLink, you can safely ignore this email and consider updating your password.')}
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:20px 32px;text-align:center;">
              <p style="margin:0 0 4px;font-size:12px;font-weight:600;color:#475569;">
                MediLink Security Team
              </p>
              <p style="margin:0;font-size:12px;color:#94a3b8;">
                This is an automated security message. Please do not reply to this email.
              </p>
              <p style="margin:8px 0 0;font-size:11px;color:#94a3b8;">
                &copy; ${year} MediLink. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

const buildWelcomeEmailHtml = ({ name }) => {
  const safeName = escapeHtml(name);
  const year = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Welcome to MediLink</title>
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background-color:#f8fafc;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;box-shadow:0 10px 25px rgba(15,23,42,0.06);">
          <tr>
            <td style="background:linear-gradient(135deg,#059669 0%,#047857 100%);padding:28px 32px;text-align:center;">
              <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto;">
                <tr>
                  <td style="width:36px;height:36px;background-color:rgba(255,255,255,0.18);border-radius:10px;text-align:center;vertical-align:middle;color:#ffffff;font-size:20px;font-weight:800;">
                    +
                  </td>
                  <td style="padding-left:10px;color:#ffffff;font-size:24px;font-weight:800;letter-spacing:-0.02em;">
                    MediLink
                  </td>
                </tr>
              </table>
              <p style="margin:8px 0 0;color:#d1fae5;font-size:13px;font-weight:500;">
                Healthcare &amp; Hospital Management Platform
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 32px 24px;">
              <h1 style="margin:0 0 12px;font-size:22px;font-weight:800;color:#0f172a;">
                Welcome Aboard${safeName ? `, ${safeName}` : ''}!
              </h1>
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#475569;">
                We&apos;re glad to have you here. Your MediLink account has been successfully created, and you&apos;re all set to explore everything we have to offer.
              </p>
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#475569;">
                For your security, each time you sign in we&apos;ll send a 6-digit verification code to this email address.
              </p>
              <p style="margin:0;font-size:15px;font-weight:700;color:#047857;">
                Enjoy your experience!
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:20px 32px;text-align:center;">
              <p style="margin:0 0 4px;font-size:12px;font-weight:600;color:#475569;">
                MediLink Team
              </p>
              <p style="margin:0;font-size:12px;color:#94a3b8;">
                This is an automated message. Please do not reply to this email.
              </p>
              <p style="margin:8px 0 0;font-size:11px;color:#94a3b8;">
                &copy; ${year} MediLink. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

const sendWelcomeEmail = async ({ to, name, transporterOverride = null }) => {
  const greetingName = name ? `, ${name}` : '';
  const html = buildWelcomeEmailHtml({ name });
  const text = [
    `Welcome Aboard${greetingName}!`,
    '',
    "We're glad to have you here. Your MediLink account has been successfully created, and you're all set to explore everything we have to offer.",
    '',
    'Enjoy your experience!',
    '',
    '— MediLink Team',
  ].join('\n');

  return deliver({ to, subject: 'Welcome to MediLink!', text, html }, transporterOverride);
};

const sendLoginOtpEmail = async ({
  to,
  name,
  otp,
  expiryMinutes = 5,
  subject = 'Your MediLink Login Verification Code',
  securityLine,
  introLine = 'we received a sign-in request for your MediLink account.',
  transporterOverride = null,
}) => {
  const html = buildLoginOtpEmailHtml({ otp, name, expiryMinutes, introLine, securityLine });
  const text = [
    'Hello!',
    '',
    name ? `Hi ${name}, ${introLine}` : introLine,
    'Your verification code is:',
    `${otp}`,
    '',
    `This code will expire in ${expiryMinutes} minutes. Do not share it with anyone.`,
    '',
    '— MediLink Security Team',
  ].join('\n');

  return deliver({ to, subject, text, html }, transporterOverride);
};

const sendRegistrationOtpEmail = async ({ to, name, otp, expiryMinutes = 5, transporterOverride = null }) =>
  sendLoginOtpEmail({
    to,
    name,
    otp,
    expiryMinutes,
    securityLine: 'If you did not request this code, you can ignore this email.',
    subject: 'Verify Your MediLink Registration',
    introLine: 'please use this code to verify your email and complete your MediLink registration.',
    transporterOverride,
  });

module.exports = {
  isSmtpConfigured,
  hasValidEmailMx,
  getTransporter,
  buildWelcomeEmailHtml,
  sendWelcomeEmail,
  buildLoginOtpEmailHtml,
  sendLoginOtpEmail,
  sendRegistrationOtpEmail,
};
