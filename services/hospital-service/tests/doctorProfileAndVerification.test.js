const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_hospital_phase5';

const Hospital = require('../src/models/Hospital');
const DoctorProfile = require('../src/models/DoctorProfile');
const DoctorVerification = require('../src/models/DoctorVerification');
const DoctorRatingSummary = require('../src/models/DoctorRatingSummary');
const { requireRole } = require('../src/middleware/auth');
const { validateVerificationDocument } = require('../src/storage/verificationGridfsStorage');
const { updateMyDoctorProfile } = require('../src/controllers/doctorProfileController');
const {
  approveDoctorVerification,
  rejectDoctorVerification,
  revokeDoctorVerification,
} = require('../src/controllers/adminVerificationController');
const { getPublicDoctorProfile } = require('../src/controllers/doctorReviewController');

const makeRes = () => ({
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
});

test('Phase 5 Hospital — Verification document validation accepts PDF/PNG/JPEG and rejects SVG', () => {
  const pdfBuf = Buffer.from('%PDF-1.4 test medical license');
  assert.equal(
    validateVerificationDocument({ buffer: pdfBuf, mimetype: 'application/pdf' }),
    'application/pdf'
  );

  const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  assert.throws(
    () => validateVerificationDocument({ buffer: svgBuf, mimetype: 'image/png' }),
    /Invalid document format/i
  );
});

test('Phase 5 Hospital — Doctor cannot modify verificationStatus or rating/fee fields via PATCH /me/profile', async () => {
  for (const field of ['verificationStatus', 'verifiedBadgeText', 'ratingSummary', 'consultationFee', 'hospitals']) {
    const res = makeRes();
    await updateMyDoctorProfile(
      { user: { userId: 'doc-1', role: 'doctor' }, body: { [field]: 'tampered' } },
      res,
      (err) => {
        if (err) throw err;
      }
    );
    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /Cannot modify protected field/i);
  }
});

test('Phase 5 Hospital — Admin role is strictly required for verification decisions', () => {
  const mw = requireRole('admin');
  const doctorRes = makeRes();
  mw({ user: { userId: 'doc-1', role: 'doctor' } }, doctorRes, () => {});
  assert.equal(doctorRes.statusCode, 403);

  const patientRes = makeRes();
  mw({ user: { userId: 'pat-1', role: 'patient' } }, patientRes, () => {});
  assert.equal(patientRes.statusCode, 403);
});

test('Phase 5 Hospital — Admin approve, reject, and revoke update DoctorProfile verificationStatus & badge', async () => {
  const verifId = new mongoose.Types.ObjectId();
  const fakeVerification = {
    _id: verifId,
    doctorId: 'doc-101',
    status: 'PENDING',
    submittedSnapshot: { professionalName: 'Dr. Kavya Nair' },
    documents: [],
    auditTrail: [],
    async save() {
      return this;
    },
  };

  let latestProfileState = null;
  const origFindById = DoctorVerification.findById;
  const origFindOneAndUpdate = DoctorProfile.findOneAndUpdate;

  DoctorVerification.findById = async () => fakeVerification;
  DoctorProfile.findOneAndUpdate = async (_query, update) => {
    latestProfileState = {
      doctorId: 'doc-101',
      professionalName: 'Dr. Kavya Nair',
      ...update.$set,
    };
    return latestProfileState;
  };

  try {
    // Approve
    const approveRes = makeRes();
    await approveDoctorVerification(
      { params: { id: String(verifId) }, body: { reason: 'Verified with NMC' }, user: { userId: 'admin-1', role: 'admin' } },
      approveRes,
      (err) => {
        if (err) throw err;
      }
    );
    assert.equal(approveRes.statusCode, 200);
    assert.equal(fakeVerification.status, 'VERIFIED');
    assert.equal(latestProfileState.verificationStatus, 'VERIFIED');
    assert.equal(latestProfileState.verifiedBadgeText, 'Professional credentials reviewed by MediLink.');

    // Reject without reason -> 400
    const badRejectRes = makeRes();
    await rejectDoctorVerification(
      { params: { id: String(verifId) }, body: { reason: '' }, user: { userId: 'admin-1', role: 'admin' } },
      badRejectRes,
      (err) => {
        if (err) throw err;
      }
    );
    assert.equal(badRejectRes.statusCode, 400);

    // Revoke with reason -> clears verifiedBadgeText
    const revokeRes = makeRes();
    await revokeDoctorVerification(
      { params: { id: String(verifId) }, body: { reason: 'Expired registration' }, user: { userId: 'admin-1', role: 'admin' } },
      revokeRes,
      (err) => {
        if (err) throw err;
      }
    );
    assert.equal(revokeRes.statusCode, 200);
    assert.equal(fakeVerification.status, 'REVOKED');
    assert.equal(latestProfileState.verificationStatus, 'REVOKED');
    assert.equal(latestProfileState.verifiedBadgeText, '');
  } finally {
    DoctorVerification.findById = origFindById;
    DoctorProfile.findOneAndUpdate = origFindOneAndUpdate;
  }
});

test('Phase 5 Hospital — Public doctor profile enriches credentials & hides personal contact/verification docs', async () => {
  const origHospFind = Hospital.find;
  const origSummaryFindOne = DoctorRatingSummary.findOne;
  const origProfileFindOne = DoctorProfile.findOne;

  Hospital.find = () => ({
    select: () => ({
      lean: async () => [
        {
          _id: 'hosp-1',
          name: 'City Care Hospital',
          address: 'MG Road, Bengaluru',
          consultationFee: 50000,
          categories: [{ name: 'Cardiology', consultationFee: 75000 }],
          doctors: [{ doctorId: 'doc-202', name: 'Dr. Arjun Mehta', specialization: 'Cardiology', consultationFee: null }],
        },
      ],
    }),
  });
  DoctorRatingSummary.findOne = () => ({ lean: async () => null });
  DoctorProfile.findOne = () => ({
    lean: async () => ({
      doctorId: 'doc-202',
      professionalName: 'Dr. Arjun Mehta',
      photoUrl: '/api/users/public/doc-202/avatar',
      specialization: 'Cardiology',
      qualifications: ['MBBS', 'DM (Cardiology)'],
      experienceYears: 12,
      bio: 'Senior interventional cardiologist.',
      languages: ['English', 'Hindi'],
      verificationStatus: 'VERIFIED',
      registrationNumber: 'NMC-998877',
    }),
  });

  try {
    const res = makeRes();
    await getPublicDoctorProfile({ params: { doctorId: 'doc-202' } }, res, (err) => {
      if (err) throw err;
    });
    assert.equal(res.statusCode, 200);
    const data = res.body.data;
    assert.equal(data.isVerified, true);
    assert.equal(data.verifiedBadgeText, 'Professional credentials reviewed by MediLink.');
    assert.deepEqual(data.qualifications, ['MBBS', 'DM (Cardiology)']);
    assert.equal(data.experienceYears, 12);
    assert.deepEqual(data.languages, ['English', 'Hindi']);
    assert.equal(data.phoneNumber, undefined);
    assert.equal(data.email, undefined);
    assert.equal(data.documents, undefined);
  } finally {
    Hospital.find = origHospFind;
    DoctorRatingSummary.findOne = origSummaryFindOne;
    DoctorProfile.findOne = origProfileFindOne;
  }
});
