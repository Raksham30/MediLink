const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_phase5';
process.env.NODE_ENV = 'test';
delete process.env.DEMO_MODE;
process.env.PHONE_VERIFICATION_PROVIDER = 'mock';

const User = require('../src/models/User');
const VerificationChallenge = require('../src/models/VerificationChallenge');
const { normalizePhoneToE164, maskPhone } = require('../src/utils/phoneUtils');
const { processAvatarImage } = require('../src/utils/avatarImage');
const { validateRuntimeConfig } = require('../src/utils/runtimeConfig');
const { calculatePatientCompleteness } = require('../src/utils/profileCompleteness');
const {
  updateMyProfile,
  requestPhoneVerification,
  verifyPhoneOtp,
  getPublicDoctorAvatar,
} = require('../src/controllers/userProfileController');

test('Production demo permits startup but rejects both phone operations before user lookup', async () => {
  process.env.NODE_ENV = 'production';
  process.env.DEMO_MODE = 'true';
  try {
    assert.doesNotThrow(validateRuntimeConfig);
    for (const handler of [requestPhoneVerification, verifyPhoneOtp]) {
      let error;
      await handler({ body: { code: '123456' } }, makeRes(), err => { error = err; });
      assert.equal(error.statusCode, 403);
    }
  } finally {
    delete process.env.DEMO_MODE;
    process.env.NODE_ENV = 'test';
  }
});

const makeRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
};

test('Phase 5 Auth — Runtime config blocks mock OTP provider in production', () => {
  const prevEnv = process.env.NODE_ENV;
  const prevProv = process.env.PHONE_VERIFICATION_PROVIDER;
  try {
    process.env.NODE_ENV = 'production';
    process.env.PHONE_VERIFICATION_PROVIDER = 'mock';
    assert.throws(() => validateRuntimeConfig(), /PHONE_VERIFICATION_PROVIDER=mock is strictly forbidden/i);

    process.env.DEMO_MODE = '1';
    assert.throws(() => validateRuntimeConfig(), /strictly forbidden/);
    delete process.env.DEMO_MODE;
    process.env.PHONE_VERIFICATION_PROVIDER = 'twilio';
    assert.doesNotThrow(() => validateRuntimeConfig());
  } finally {
    process.env.NODE_ENV = prevEnv;
    process.env.PHONE_VERIFICATION_PROVIDER = prevProv;
  }
});

test('Phase 5 Auth — E.164 phone normalization and masking', () => {
  assert.equal(normalizePhoneToE164('+919876543210'), '+919876543210');
  assert.equal(normalizePhoneToE164('98765 43210'), '+919876543210');
  assert.equal(normalizePhoneToE164('09876543210'), '+919876543210');
  assert.equal(normalizePhoneToE164('+14155552671'), '+14155552671');
  assert.equal(normalizePhoneToE164('12345'), null);
  assert.equal(normalizePhoneToE164('not-a-phone'), null);
  assert.equal(maskPhone('+919876543210'), '+91******3210');
});

test('Phase 5 Auth — Avatar processing resizes to 512x512 WebP, strips EXIF, and rejects SVG', async () => {
  // Create a 800x600 PNG with sharp + fake EXIF tag via JPEG
  const rawJpegWithExif = await sharp({
    create: { width: 800, height: 600, channels: 3, background: { r: 13, g: 148, b: 136 } },
  })
    .jpeg()
    .withMetadata({ exif: { IFD0: { Copyright: 'SecretCameraOwner' } } })
    .toBuffer();

  const processed = await processAvatarImage({ buffer: rawJpegWithExif, mimetype: 'image/jpeg' });
  assert.equal(processed.mimeType, 'image/webp');
  assert.equal(processed.width, 512);
  assert.equal(processed.height, 512);

  const meta = await sharp(processed.buffer).metadata();
  assert.equal(meta.width, 512);
  assert.equal(meta.height, 512);
  assert.equal(meta.exif, undefined);

  // Reject SVG even if labeled image/png
  const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  await assert.rejects(
    () => processAvatarImage({ buffer: svgBuf, mimetype: 'image/png' }),
    /Invalid image format/i
  );

  // Reject explicit SVG mime
  await assert.rejects(
    () => processAvatarImage({ buffer: svgBuf, mimetype: 'image/svg+xml' }),
    /SVG images are not allowed/i
  );
});

test('Phase 5 Auth — Profile completeness & protected field tampering', async () => {
  const userId = new mongoose.Types.ObjectId();
  const fakeUser = {
    _id: userId,
    name: 'Asha Rao',
    email: 'asha@example.com',
    role: 'patient',
    isEmailVerified: true,
    isVerified: true,
    phoneNumber: '+919876543210',
    isPhoneVerified: true,
    dateOfBirth: new Date('1994-05-12'),
    gender: 'female',
    avatar: { fileId: '507f1f77bcf86cd799439011' },
    medicalProfile: {
      emergencyContact: { name: 'Ravi Rao', phoneNumber: '+919876500000' },
    },
    async save() {
      return this;
    },
  };

  const full = calculatePatientCompleteness(fakeUser);
  assert.equal(full.percentage, 100);
  assert.equal(full.missingFields.length, 0);

  // Protected field tampering rejected
  const origFindById = User.findById;
  User.findById = async () => fakeUser;
  try {
    let passedErr = null;
    await updateMyProfile(
      { user: { userId: String(userId) }, body: { isPhoneVerified: true } },
      makeRes(),
      (err) => {
        passedErr = err;
      }
    );
    assert.ok(passedErr);
    assert.equal(passedErr.statusCode, 400);

    // Changing phone resets isPhoneVerified
    const res = makeRes();
    await updateMyProfile(
      { user: { userId: String(userId) }, body: { phoneNumber: '9876511111' } },
      res,
      (err) => {
        if (err) throw err;
      }
    );
    assert.equal(res.statusCode, 200);
    assert.equal(fakeUser.phoneNumber, '+919876511111');
    assert.equal(fakeUser.isPhoneVerified, false);
  } finally {
    User.findById = origFindById;
  }
});

test('Phase 5 Auth — Phone OTP lifecycle (request, cooldown, single-use replay protection)', async () => {
  const userId = new mongoose.Types.ObjectId();
  const fakeUser = {
    _id: userId,
    name: 'Test Patient',
    email: 'patient@example.com',
    role: 'patient',
    phoneNumber: '+919876543210',
    isPhoneVerified: false,
    phoneVerifiedAt: null,
    async save() {
      return this;
    },
  };

  let storedChallenge = null;
  const origFindById = User.findById;
  const origFindOne = VerificationChallenge.findOne;
  const origCreate = VerificationChallenge.create;

  User.findById = async () => fakeUser;
  VerificationChallenge.findOne = () => ({
    sort: async () => storedChallenge,
  });
  VerificationChallenge.create = async (doc) => {
    storedChallenge = {
      ...doc,
      attempts: 0,
      consumedAt: null,
      async save() {
        return this;
      },
    };
    return storedChallenge;
  };

  try {
    // 1. Request OTP
    const reqRes = makeRes();
    await requestPhoneVerification(
      { user: { userId: String(userId) }, body: {} },
      reqRes,
      (err) => {
        if (err) throw err;
      }
    );
    assert.equal(reqRes.statusCode, 200);
    const devOtp = reqRes.body.data.devOtp;
    assert.match(devOtp, /^\d{6}$/);

    // 2. Resend immediately triggers 429 cooldown
    const cooldownRes = makeRes();
    await requestPhoneVerification(
      { user: { userId: String(userId) }, body: {} },
      cooldownRes,
      (err) => {
        if (err) throw err;
      }
    );
    assert.equal(cooldownRes.statusCode, 429);

    // 3. Verify with valid OTP
    const verifyRes = makeRes();
    await verifyPhoneOtp(
      { user: { userId: String(userId) }, body: { code: devOtp } },
      verifyRes,
      (err) => {
        if (err) throw err;
      }
    );
    assert.equal(verifyRes.statusCode, 200);
    assert.equal(verifyRes.body.data.simulated, true);
    assert.equal(fakeUser.isPhoneVerified, false);
    assert.equal(fakeUser.phoneVerifiedAt, null);

    // 4. Replay with same OTP is rejected
    let replayErr = null;
    await verifyPhoneOtp(
      { user: { userId: String(userId) }, body: { code: devOtp } },
      makeRes(),
      (err) => {
        replayErr = err;
      }
    );
    assert.ok(replayErr);
    assert.match(replayErr.message, /already been used/i);
  } finally {
    User.findById = origFindById;
    VerificationChallenge.findOne = origFindOne;
    VerificationChallenge.create = origCreate;
  }
});

test('Phase 5 Auth — Public doctor avatar endpoint denies non-doctor accounts', async () => {
  const patientId = new mongoose.Types.ObjectId();
  const origFindById = User.findById;
  User.findById = async () => ({ _id: patientId, role: 'patient', avatar: { fileId: 'abc' } });

  try {
    let errObj = null;
    await getPublicDoctorAvatar({ params: { userId: String(patientId) } }, makeRes(), (err) => {
      errObj = err;
    });
    assert.ok(errObj);
    assert.equal(errObj.statusCode, 404);
  } finally {
    User.findById = origFindById;
  }
});
