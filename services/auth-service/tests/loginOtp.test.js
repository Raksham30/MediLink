const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_login_otp';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test_jwt_refresh_secret_login_otp';
process.env.LOGIN_OTP_EXPIRY_MINUTES = '5';
process.env.LOGIN_OTP_MAX_ATTEMPTS = '5';
process.env.LOGIN_OTP_RESEND_COOLDOWN_SECONDS = '45';

const User = require('../src/models/User');
const VerificationChallenge = require('../src/models/VerificationChallenge');
const PendingRegistration = require('../src/models/PendingRegistration');
const verifyToken = require('../src/middleware/verifyToken');
const {
  register,
  verifyRegisterOtp,
  resendRegisterOtp,
  login,
  issueAndSendLoginOtp,
  verifyLoginOtp,
  resendLoginOtp,
  shouldBypassLoginOtp,
} = require('../src/controllers/authController');
const emailService = require('../src/services/emailService');
const {
  buildWelcomeEmailHtml,
  sendWelcomeEmail,
  buildLoginOtpEmailHtml,
  sendLoginOtpEmail,
  isSmtpConfigured,
} = emailService;
const { generateOtpSessionToken } = require('../src/utils/generateTokens');

const makeRes = () => {
  const cookies = {};
  return {
    statusCode: 200,
    body: null,
    cookies,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    cookie(name, val, opts) {
      cookies[name] = { val, opts };
      return this;
    },
  };
};

const { hashLoginOtp, verifyLoginOtpHash } = require('../src/utils/hashUtils');

test('Login OTP — hashLoginOtp salts hashes and verifyLoginOtpHash checks in constant time', () => {
  const hashA = hashLoginOtp('482913');
  const hashB = hashLoginOtp('482913');
  assert.notEqual(hashA, '482913');
  assert.notEqual(hashA, hashB);
  assert.equal(verifyLoginOtpHash('482913', hashA), true);
  assert.equal(verifyLoginOtpHash('482913', hashB), true);
  assert.equal(verifyLoginOtpHash('000000', hashA), false);
});

test('Login OTP — HTML email template includes required branding, greeting, OTP, 5-min notice, and escapes HTML', () => {
  const html = buildLoginOtpEmailHtml({
    otp: '654321',
    name: '<script>alert(1)</script>Alice',
    expiryMinutes: 5,
  });

  assert.match(html, /MediLink/);
  assert.match(html, /Hello!/);
  assert.match(html, /Your verification code is:/);
  assert.match(html, /654321/);
  assert.match(html, /This code will expire in 5 minutes\. Do not share it with anyone\./);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;Alice/);
});

test('Registration OTP — register sends OTP without creating user; verifyRegisterOtp creates user and sends welcome email', async () => {
  const html = buildWelcomeEmailHtml({ name: 'Alice' });
  assert.match(html, /MediLink/);
  assert.match(html, /Welcome Aboard, Alice!/);

  const origFindOne = User.findOne;
  const origPendingUpdateMany = PendingRegistration.updateMany;
  const origPendingCreate = PendingRegistration.create;
  const origPendingFindOne = PendingRegistration.findOne;
  const origPendingFindOneAndUpdate = PendingRegistration.findOneAndUpdate;
  const origUserSave = User.prototype.save;
  const origSendRegOtp = emailService.sendRegistrationOtpEmail;
  const origSendWelcome = emailService.sendWelcomeEmail;
  const origHasValidMx = emailService.hasValidEmailMx;

  const pendingStore = [];
  const otpEmails = [];
  const welcomeEmails = [];
  let savedUser = null;

  try {
    User.findOne = async () => null;
    emailService.hasValidEmailMx = async () => true;

    PendingRegistration.updateMany = async (filter, update) => {
      for (const p of pendingStore) {
        if (p.email === filter.email && p.consumedAt === null && p.invalidatedAt === null) {
          p.invalidatedAt = update.$set.invalidatedAt;
        }
      }
      return { modifiedCount: 1 };
    };

    PendingRegistration.create = async (doc) => {
      const rec = {
        _id: new mongoose.Types.ObjectId(),
        ...doc,
        attempts: 0,
        consumedAt: null,
        invalidatedAt: null,
        createdAt: new Date(),
        async save() {
          return this;
        },
      };
      pendingStore.push(rec);
      return rec;
    };

    PendingRegistration.findOne = (query) => {
      const findMatch = () => {
        const matches = pendingStore.filter((p) => {
          if (query._id && String(p._id) !== String(query._id)) return false;
          if (query.email && p.email !== query.email) return false;
          if (query.consumedAt === null && p.consumedAt !== null) return false;
          if (query.invalidatedAt === null && p.invalidatedAt !== null) return false;
          return true;
        });
        return matches[matches.length - 1] || null;
      };
      return {
        sort: async () => findMatch(),
        then: (resolve, reject) => Promise.resolve(findMatch()).then(resolve, reject),
      };
    };

    PendingRegistration.findOneAndUpdate = async (filter, update) => {
      const found = pendingStore.find(
        (p) =>
          String(p._id) === String(filter._id) &&
          p.consumedAt === null &&
          p.invalidatedAt === null &&
          p.expiresAt > filter.expiresAt.$gt
      );
      if (!found) return null;
      found.consumedAt = update.$set.consumedAt;
      return found;
    };

    User.prototype.save = async function () {
      savedUser = this;
      return this;
    };

    emailService.sendRegistrationOtpEmail = async (mail) => {
      otpEmails.push(mail);
      return { messageId: 'reg-otp-1' };
    };
    emailService.sendWelcomeEmail = async (mail) => {
      welcomeEmails.push(mail);
      return { messageId: 'welcome-1' };
    };

    // 1. Register -> sends OTP, does NOT create User or send welcome email yet
    const regReq = {
      body: {
        name: 'New Patient',
        email: 'newpatient@example.com',
        password: 'Password123',
        role: 'patient',
      },
    };
    const regRes = makeRes();
    await register(regReq, regRes, (err) => assert.fail(`Unexpected error: ${err?.message}`));

    assert.equal(regRes.statusCode, 200);
    assert.equal(regRes.body.data.otpRequired, true);
    assert.equal(regRes.body.data.flow, 'register');
    assert.ok(regRes.body.data.registrationToken);
    assert.equal(otpEmails.length, 1);
    assert.equal(welcomeEmails.length, 0);
    assert.equal(savedUser, null);

    // 2. Resend immediately triggers 429 cooldown
    const resendRes = makeRes();
    await resendRegisterOtp(
      { body: { registrationToken: regRes.body.data.registrationToken } },
      resendRes,
      (err) => assert.fail(`Unexpected error: ${err?.message}`)
    );
    assert.equal(resendRes.statusCode, 429);

    // 3. Verify registration OTP -> creates User & sends welcome email
    const verifyRes = makeRes();
    await verifyRegisterOtp(
      {
        body: {
          registrationToken: regRes.body.data.registrationToken,
          otp: otpEmails[0].otp,
        },
      },
      verifyRes,
      (err) => assert.fail(`Unexpected error: ${err?.message}`)
    );
    assert.equal(verifyRes.statusCode, 201);
    assert.ok(savedUser);
    assert.equal(savedUser.email, 'newpatient@example.com');
    assert.equal(savedUser.isEmailVerified, true);
    assert.equal(welcomeEmails.length, 1);
    assert.equal(welcomeEmails[0].to, 'newpatient@example.com');

    // 4. Invalid MX domain is rejected before sending OTP
    emailService.hasValidEmailMx = async () => false;
    let mxErr = null;
    await register(regReq, makeRes(), (err) => {
      mxErr = err;
    });
    assert.ok(mxErr);
    assert.equal(mxErr.statusCode, 400);
  } finally {
    User.findOne = origFindOne;
    PendingRegistration.updateMany = origPendingUpdateMany;
    PendingRegistration.create = origPendingCreate;
    PendingRegistration.findOne = origPendingFindOne;
    PendingRegistration.findOneAndUpdate = origPendingFindOneAndUpdate;
    User.prototype.save = origUserSave;
    emailService.sendRegistrationOtpEmail = origSendRegOtp;
    emailService.sendWelcomeEmail = origSendWelcome;
    emailService.hasValidEmailMx = origHasValidMx;
  }
});

test('Demo Accounts — admin@gmail.com, doc@gmail.com, user@gmail.com bypass OTP on login', async () => {
  assert.equal(shouldBypassLoginOtp('admin@gmail.com'), true);
  assert.equal(shouldBypassLoginOtp('doc@gmail.com'), true);
  assert.equal(shouldBypassLoginOtp('user@gmail.com'), true);
  assert.equal(shouldBypassLoginOtp('realpatient@gmail.com'), false);

  const origFindOne = User.findOne;
  const origSendOtp = emailService.sendLoginOtpEmail;
  let otpEmailsSent = 0;

  try {
    emailService.sendLoginOtpEmail = async () => {
      otpEmailsSent += 1;
    };

    const demoUser = {
      _id: new mongoose.Types.ObjectId(),
      name: 'Demo Patient',
      email: 'user@gmail.com',
      role: 'patient',
      refreshTokens: [],
      async comparePassword(pw) {
        return pw === 'user@123';
      },
      async save() {
        return this;
      },
    };

    User.findOne = () => ({
      select: async () => demoUser,
    });

    const res = makeRes();
    await login(
      { body: { email: 'user@gmail.com', password: 'user@123' } },
      res,
      (err) => assert.fail(`Unexpected error: ${err?.message}`)
    );

    assert.equal(res.statusCode, 200);
    assert.ok(res.body.data.accessToken);
    assert.equal(res.body.data.otpRequired, undefined);
    assert.equal(otpEmailsSent, 0);
  } finally {
    User.findOne = origFindOne;
    emailService.sendLoginOtpEmail = origSendOtp;
  }
});

test('Login OTP — sendLoginOtpEmail throws 503 when SMTP env vars are missing and sends via transporter when configured', async () => {
  const prevHost = process.env.SMTP_HOST;
  const prevService = process.env.SMTP_SERVICE;
  const prevUser = process.env.SMTP_USER;
  const prevPass = process.env.SMTP_PASS;

  try {
    process.env.SMTP_HOST = '';
    process.env.SMTP_SERVICE = '';
    process.env.SMTP_USER = '';
    process.env.SMTP_PASS = '';

    assert.equal(isSmtpConfigured(), false);
    await assert.rejects(
      () => sendLoginOtpEmail({ to: 'user@example.com', name: 'Alice', otp: '123456' }),
      (err) => err.statusCode === 503 && /not configured/i.test(err.message)
    );

    process.env.SMTP_HOST = 'smtp.example.com';
    process.env.SMTP_USER = 'noreply@example.com';
    process.env.SMTP_PASS = 'app-password';

    const sentPayloads = [];
    const fakeTransporter = {
      async sendMail(mail) {
        sentPayloads.push(mail);
        return { messageId: 'msg-123' };
      },
    };

    const result = await sendLoginOtpEmail({
      to: 'alice@example.com',
      name: 'Alice',
      otp: '918273',
      transporterOverride: fakeTransporter,
    });

    assert.equal(result.messageId, 'msg-123');
    assert.equal(sentPayloads.length, 1);
    assert.equal(sentPayloads[0].to, 'alice@example.com');
    assert.match(sentPayloads[0].html, /918273/);
    assert.match(sentPayloads[0].text, /918273/);
  } finally {
    process.env.SMTP_HOST = prevHost;
    process.env.SMTP_SERVICE = prevService;
    process.env.SMTP_USER = prevUser;
    process.env.SMTP_PASS = prevPass;
  }
});

test('Login OTP — otpToken cannot bypass verifyToken middleware on protected routes', () => {
  const userId = new mongoose.Types.ObjectId();
  const challengeId = new mongoose.Types.ObjectId();
  const otpToken = generateOtpSessionToken(userId, challengeId);

  let nextErr = null;
  const req = { headers: { authorization: `Bearer ${otpToken}` } };
  verifyToken(req, makeRes(), (err) => {
    nextErr = err;
  });

  assert.ok(nextErr);
  assert.equal(nextErr.name, 'JsonWebTokenError');
  assert.equal(req.user, undefined);
});

test('Login OTP — full lifecycle: issue, invalidate prior, wrong attempts, expiry, verify, and block reuse', async () => {
  const origUpdateMany = VerificationChallenge.updateMany;
  const origCreate = VerificationChallenge.create;
  const origFindOne = VerificationChallenge.findOne;
  const origFindOneAndUpdate = VerificationChallenge.findOneAndUpdate;
  const origUserFindById = User.findById;

  const userId = new mongoose.Types.ObjectId();
  const userRecord = {
    _id: userId,
    name: 'Dr. Jane Doe',
    email: 'jane@medilink.test',
    role: 'doctor',
    isEmailVerified: false,
    emailVerifiedAt: null,
    refreshTokens: [],
    async save() {
      return this;
    },
  };

  const challenges = [];
  const sentEmails = [];

  try {
    VerificationChallenge.updateMany = async (filter, update) => {
      for (const ch of challenges) {
        if (
          String(ch.userId) === String(filter.userId) &&
          ch.channel === filter.channel &&
          ch.consumedAt === null &&
          ch.invalidatedAt === null
        ) {
          ch.invalidatedAt = update.$set.invalidatedAt;
        }
      }
      return { modifiedCount: 1 };
    };

    VerificationChallenge.create = async (doc) => {
      const created = {
        _id: new mongoose.Types.ObjectId(),
        ...doc,
        attempts: 0,
        consumedAt: null,
        invalidatedAt: null,
        createdAt: new Date(),
        async save() {
          return this;
        },
      };
      challenges.push(created);
      return created;
    };

    VerificationChallenge.findOne = (query) => {
      const findMatch = () => {
        const matches = challenges.filter((ch) => {
          if (query._id && String(ch._id) !== String(query._id)) return false;
          if (query.userId && String(ch.userId) !== String(query.userId)) return false;
          if (query.channel && ch.channel !== query.channel) return false;
          if (query.consumedAt === null && ch.consumedAt !== null) return false;
          if (query.invalidatedAt === null && ch.invalidatedAt !== null) return false;
          return true;
        });
        return matches[matches.length - 1] || null;
      };
      return {
        sort: async () => findMatch(),
        then: (resolve, reject) => Promise.resolve(findMatch()).then(resolve, reject),
      };
    };

    VerificationChallenge.findOneAndUpdate = async (filter, update) => {
      const found = challenges.find(
        (ch) =>
          String(ch._id) === String(filter._id) &&
          ch.consumedAt === null &&
          ch.invalidatedAt === null &&
          ch.expiresAt > filter.expiresAt.$gt
      );
      if (!found) return null;
      found.consumedAt = update.$set.consumedAt;
      return found;
    };

    User.findById = async (id) => (String(id) === String(userId) ? userRecord : null);

    // 1. Issue first OTP
    const firstPayload = await issueAndSendLoginOtp(userRecord, {
      sendEmail: async (mail) => {
        sentEmails.push(mail);
      },
    });
    assert.equal(firstPayload.otpRequired, true);
    assert.equal(firstPayload.expiresInSeconds, 300);
    assert.equal(firstPayload.resendCooldownSeconds, 45);
    assert.equal('otp' in firstPayload, false);
    assert.equal('devOtp' in firstPayload, false);
    assert.equal(sentEmails.length, 1);

    const firstOtp = sentEmails[0].otp;
    assert.match(firstOtp, /^\d{6}$/);

    // 2. Issue second OTP -> invalidates first OTP
    const secondPayload = await issueAndSendLoginOtp(userRecord, {
      sendEmail: async (mail) => {
        sentEmails.push(mail);
      },
    });
    const secondOtp = sentEmails[1].otp;
    assert.ok(challenges[0].invalidatedAt instanceof Date);

    // Submitting invalidated first otpToken is rejected
    let errInv = null;
    await verifyLoginOtp(
      { body: { otpToken: firstPayload.otpToken, otp: firstOtp } },
      makeRes(),
      (err) => {
        errInv = err;
      }
    );
    assert.ok(errInv);
    assert.equal(errInv.statusCode, 400);

    // 3. Incorrect OTP decrements attempts
    const wrongRes = makeRes();
    await verifyLoginOtp(
      { body: { otpToken: secondPayload.otpToken, otp: '000000' === secondOtp ? '111111' : '000000' } },
      wrongRes,
      (err) => {
        assert.fail(`Unexpected next error: ${err?.message}`);
      }
    );
    assert.equal(wrongRes.statusCode, 400);
    assert.equal(wrongRes.body.data.remainingAttempts, 4);

    // 4. Correct OTP succeeds, issues access token + refresh cookie, sets isEmailVerified
    const okRes = makeRes();
    await verifyLoginOtp(
      { body: { otpToken: secondPayload.otpToken, otp: secondOtp } },
      okRes,
      (err) => {
        assert.fail(`Unexpected next error: ${err?.message}`);
      }
    );
    assert.equal(okRes.statusCode, 200);
    assert.ok(okRes.body.data.accessToken);
    assert.equal(okRes.body.data.user.email, 'jane@medilink.test');
    assert.ok(okRes.cookies.refreshToken?.val);
    assert.equal(userRecord.isEmailVerified, true);

    const verifiedJwt = jwt.verify(okRes.body.data.accessToken, process.env.JWT_SECRET);
    assert.equal(verifiedJwt.userId, String(userId));

    // 5. Reusing the same OTP fails
    let reuseErr = null;
    await verifyLoginOtp(
      { body: { otpToken: secondPayload.otpToken, otp: secondOtp } },
      makeRes(),
      (err) => {
        reuseErr = err;
      }
    );
    assert.ok(reuseErr);
    assert.equal(reuseErr.statusCode, 400);
    assert.match(reuseErr.message, /already been used/i);

    // 6. Expired OTP is rejected
    const expiredPayload = await issueAndSendLoginOtp(userRecord, {
      sendEmail: async (mail) => {
        sentEmails.push(mail);
      },
    });
    const expiredChallenge = challenges[challenges.length - 1];
    expiredChallenge.expiresAt = new Date(Date.now() - 1000);
    let expErr = null;
    await verifyLoginOtp(
      { body: { otpToken: expiredPayload.otpToken, otp: sentEmails[2].otp } },
      makeRes(),
      (err) => {
        expErr = err;
      }
    );
    assert.ok(expErr);
    assert.equal(expErr.statusCode, 400);
    assert.match(expErr.message, /expired/i);

    // 7. Resend cooldown returns 429 before cooldown elapses
    const activePayload = await issueAndSendLoginOtp(userRecord, {
      sendEmail: async (mail) => {
        sentEmails.push(mail);
      },
    });
    const cooldownRes = makeRes();
    await resendLoginOtp(
      { body: { otpToken: activePayload.otpToken } },
      cooldownRes,
      (err) => {
        assert.fail(`Unexpected next error: ${err?.message}`);
      }
    );
    assert.equal(cooldownRes.statusCode, 429);
    assert.ok(cooldownRes.body.data.retryAfterSeconds > 0);

    // 8. Exhausting max attempts locks out with 429
    const lockChallenge = challenges[challenges.length - 1];
    lockChallenge.attempts = 4;
    const lockRes = makeRes();
    await verifyLoginOtp(
      { body: { otpToken: activePayload.otpToken, otp: '999999' === sentEmails[3].otp ? '888888' : '999999' } },
      lockRes,
      (err) => {
        assert.fail(`Unexpected next error: ${err?.message}`);
      }
    );
    assert.equal(lockRes.statusCode, 429);
    assert.equal(lockRes.body.data.remainingAttempts, 0);
  } finally {
    VerificationChallenge.updateMany = origUpdateMany;
    VerificationChallenge.create = origCreate;
    VerificationChallenge.findOne = origFindOne;
    VerificationChallenge.findOneAndUpdate = origFindOneAndUpdate;
    User.findById = origUserFindById;
  }
});
