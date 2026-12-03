/**
 * Automated Test Suite for Prescription PDF Generation & Authorization
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const jwt = require('jsonwebtoken');

dotenv.config({ path: path.resolve(__dirname, '../.env') });
process.env.NODE_ENV = 'test';

const app = require('../src/app');
const Consultation = require('../src/models/Consultation');
const ConsultationAuditLog = require('../src/models/ConsultationAuditLog');

let server;
let baseUrl;

const JWT_SECRET =
  process.env.JWT_SECRET ||
  '2f1333fc37d33ff51cf59babf1288816e66eb0a85dba6fdf70ff50e5dfb31cd7ade5ebe89440b17dc7bf2bb40c63a1e1e40d155a898edeb7cb3ad9339e77220f';

const createToken = (userId, role) =>
  jwt.sign({ userId, role }, JWT_SECRET, { expiresIn: '1h' });

const PREFIX = 'pdftest-' + Date.now();
const DOC_1 = `${PREFIX}-doc-1`;
const PAT_1 = `${PREFIX}-pat-1`;
const PAT_2 = `${PREFIX}-pat-2`;
const HOSP_1 = `${PREFIX}-hosp-1`;

const doc1Token = createToken(DOC_1, 'doctor');
const pat1Token = createToken(PAT_1, 'patient');
const pat2Token = createToken(PAT_2, 'patient');

before(async () => {
  const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/consultation-db';
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(mongoUri);
  }
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  try {
    await Consultation.deleteMany({ doctorId: DOC_1 });
    await ConsultationAuditLog.deleteMany({ actorId: { $in: [DOC_1, PAT_1, PAT_2] } });
  } catch (err) {
    console.error('Cleanup error:', err.message);
  }
  if (server) await new Promise((resolve) => server.close(resolve));
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

describe('Prescription PDF Export & Authorization', () => {
  test('1. Draft PDF download rejected; authorized completed multi-medicine PDF succeeds', async () => {
    const draftDoc = await Consultation.create({
      appointmentId: new mongoose.Types.ObjectId().toString(),
      patientId: PAT_1,
      doctorId: DOC_1,
      hospitalId: HOSP_1,
      status: 'DRAFT',
      symptoms: 'Draft symptoms',
    });

    const draftRes = await fetch(`${baseUrl}/api/consultations/${draftDoc._id}/prescription/pdf`, {
      headers: { Authorization: `Bearer ${pat1Token}` },
    });
    assert.equal(draftRes.status, 403);

    // Create completed consultation with 18 medicines (tests multi-page PDF handling)
    const manyMeds = Array.from({ length: 18 }, (_, i) => ({
      medicineName: `Medication Item ${i + 1}`,
      strength: '500 mg',
      dosage: '1 tablet',
      frequency: 'Twice daily',
      route: 'Oral',
      duration: '7 days',
      mealTiming: 'After food',
      instructions: 'Take with a full glass of water and monitor response.',
    }));

    const completedDoc = await Consultation.create({
      appointmentId: new mongoose.Types.ObjectId().toString(),
      patientId: PAT_1,
      doctorId: DOC_1,
      hospitalId: HOSP_1,
      categoryId: 'General Medicine',
      status: 'COMPLETED',
      version: 1,
      symptoms: 'Fever and fatigue',
      diagnosis: 'Viral syndrome',
      diagnosisStatus: 'PROVISIONAL',
      prescriptions: manyMeds,
      medicalAdvice: 'Stay hydrated and rest.',
      followUp: {
        required: true,
        revisitDate: '2026-12-25',
        timezone: 'Asia/Kolkata',
      },
      appointmentSnapshot: {
        doctorName: 'Dr. Jane Test',
        doctorSpecialization: 'General Medicine',
        patientName: 'Pat One',
        hospitalName: 'MediLink General Hospital',
        categoryName: 'General Medicine',
      },
      completedAt: new Date(),
      publishedAt: new Date(),
    });

    // Unauthorized patient rejected
    const wrongPat = await fetch(
      `${baseUrl}/api/consultations/${completedDoc._id}/prescription/pdf`,
      { headers: { Authorization: `Bearer ${pat2Token}` } }
    );
    assert.equal(wrongPat.status, 403);

    // Owning patient downloads valid PDF
    const okRes = await fetch(
      `${baseUrl}/api/consultations/${completedDoc._id}/prescription/pdf`,
      { headers: { Authorization: `Bearer ${pat1Token}` } }
    );
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('content-type'), 'application/pdf');
    assert.match(okRes.headers.get('cache-control') || '', /no-store/);
    const buf = Buffer.from(await okRes.arrayBuffer());
    assert.ok(buf.length > 1000, 'PDF buffer should be non-trivial');
    assert.equal(buf.subarray(0, 4).toString('utf8'), '%PDF', 'Must start with %PDF magic header');

    // Assigned doctor can also download
    const docRes = await fetch(
      `${baseUrl}/api/consultations/${completedDoc._id}/prescription/pdf`,
      { headers: { Authorization: `Bearer ${doc1Token}` } }
    );
    assert.equal(docRes.status, 200);
  });
});
