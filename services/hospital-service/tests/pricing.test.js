/**
 * Automated Test Suite for MediLink Hierarchical Consultation Pricing
 *
 * Tests:
 * 1. Hospital default is 200 paise (₹2.00)
 * 2. Category inherits hospital fee
 * 3. Doctor inherits category fee
 * 4. Doctor override takes precedence
 * 5. Dynamic inheritance when hospital default changes
 * 6. Resetting an override (null) restores inheritance
 * 7. Zero fee (0 paise) remains a valid explicit override
 * 8. Negative, non-integer, and sub-minimum (1..99 paise) fees are rejected
 * 9. Existing hospitals without pricing fields receive 200 paise via idempotent migration
 * 10. Non-admin / unauthenticated requests are rejected (401 / 403)
 * 11. Mismatched hospital-category-doctor relationships are rejected
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const jwt = require('jsonwebtoken');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = require('../src/app');
const Hospital = require('../src/models/Hospital');
const migrateHospitalPricing = require('../src/scripts/migratePricing');
const { resolveConsultationFee } = require('../src/utils/pricing');

let server;
let baseUrl;

const JWT_SECRET =
  process.env.JWT_SECRET ||
  '2f1333fc37d33ff51cf59babf1288816e66eb0a85dba6fdf70ff50e5dfb31cd7ade5ebe89440b17dc7bf2bb40c63a1e1e40d155a898edeb7cb3ad9339e77220f';

const TEST_ADMIN_ID = 'test-pricing-admin-' + Date.now();
const TEST_OTHER_ADMIN_ID = 'test-pricing-other-admin-' + Date.now();
const TEST_PATIENT_ID = 'test-pricing-patient-' + Date.now();
const TEST_DOCTOR_A = 'test-doc-a-' + Date.now();
const TEST_DOCTOR_B = 'test-doc-b-' + Date.now();
const TEST_DOCTOR_C = 'test-doc-c-' + Date.now();

const createToken = (userId, role) => jwt.sign({ userId, role }, JWT_SECRET, { expiresIn: '1h' });

const createdHospitalIds = [];

before(async () => {
  const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/hospital-db';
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
    if (createdHospitalIds.length > 0) {
      await Hospital.deleteMany({ _id: { $in: createdHospitalIds } });
    }
  } catch (err) {
    console.error('Cleanup error:', err.message);
  }

  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
});

describe('Hierarchical Consultation Pricing Module', () => {
  let hospitalId;
  const adminToken = createToken(TEST_ADMIN_ID, 'admin');
  const patientToken = createToken(TEST_PATIENT_ID, 'patient');
  const doctorToken = createToken(TEST_DOCTOR_A, 'doctor');

  test('1. Pure resolver: respects strict priority Doctor > Category > Hospital and allows 0', () => {
    const hospital = { defaultFee: 200 };
    const category = { defaultFee: 10000 };
    const docOverride = { consultationFee: 20000 };
    const docZero = { consultationFee: 0 };
    const docInherit = { consultationFee: null };
    const catInherit = { defaultFee: null };

    assert.deepEqual(resolveConsultationFee(hospital, category, docOverride), {
      amount: 20000,
      currency: 'INR',
      feeSource: 'doctor',
    });
    assert.deepEqual(resolveConsultationFee(hospital, category, docZero), {
      amount: 0,
      currency: 'INR',
      feeSource: 'doctor',
    });
    assert.deepEqual(resolveConsultationFee(hospital, category, docInherit), {
      amount: 10000,
      currency: 'INR',
      feeSource: 'category',
    });
    assert.deepEqual(resolveConsultationFee(hospital, catInherit, docInherit), {
      amount: 200,
      currency: 'INR',
      feeSource: 'hospital',
    });
  });

  test('2. New hospital defaults to 200 paise (₹2) and doctors/categories inherit it', async () => {
    const createRes = await fetch(`${baseUrl}/api/hospitals`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'Pricing Test Hospital ' + Date.now(),
        address: '100 Test Way',
        adminId: TEST_ADMIN_ID,
        departments: ['Cardiology', 'General Medicine'],
      }),
    });
    const createData = await createRes.json();
    assert.equal(createRes.status, 201);
    hospitalId = createData.data._id;
    createdHospitalIds.push(hospitalId);

    assert.equal(createData.data.defaultFee, 200);

    // Add 3 doctors: A & B in Cardiology, C in General Medicine
    for (const doc of [
      { doctorId: TEST_DOCTOR_A, name: 'Dr. Alpha', specialization: 'Cardiology' },
      { doctorId: TEST_DOCTOR_B, name: 'Dr. Beta', specialization: 'Cardiology' },
      { doctorId: TEST_DOCTOR_C, name: 'Dr. Gamma', specialization: 'General Medicine' },
    ]) {
      const addRes = await fetch(`${baseUrl}/api/hospitals/${hospitalId}/doctors`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(doc),
      });
      assert.equal(addRes.status, 201);
    }

    // All doctors initially inherit 200 paise from hospital
    const resC = await fetch(
      `${baseUrl}/api/hospitals/${hospitalId}/categories/General%20Medicine/doctors/${TEST_DOCTOR_C}/pricing`
    );
    const dataC = await resC.json();
    assert.equal(resC.status, 200);
    assert.deepEqual(
      { amount: dataC.data.amount, currency: dataC.data.currency, feeSource: dataC.data.feeSource },
      { amount: 200, currency: 'INR', feeSource: 'hospital' }
    );
  });

  test('3. Category override and Doctor override hierarchy + dynamic hospital default update', async () => {
    // Set Cardiology override to ₹100 (10000 paise)
    const catRes = await fetch(`${baseUrl}/api/hospitals/${hospitalId}/categories/Cardiology/pricing`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ defaultFee: 10000 }),
    });
    assert.equal(catRes.status, 200);

    // Set Doctor A override to ₹200 (20000 paise)
    const docARes = await fetch(
      `${baseUrl}/api/hospitals/${hospitalId}/categories/Cardiology/doctors/${TEST_DOCTOR_A}/pricing`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ consultationFee: 20000 }),
      }
    );
    assert.equal(docARes.status, 200);

    // Verify A=20000 (doctor), B=10000 (category), C=200 (hospital)
    const [aPricing, bPricing, cPricing] = await Promise.all([
      fetch(`${baseUrl}/api/hospitals/${hospitalId}/categories/Cardiology/doctors/${TEST_DOCTOR_A}/pricing`).then((r) => r.json()),
      fetch(`${baseUrl}/api/hospitals/${hospitalId}/categories/Cardiology/doctors/${TEST_DOCTOR_B}/pricing`).then((r) => r.json()),
      fetch(`${baseUrl}/api/hospitals/${hospitalId}/categories/General%20Medicine/doctors/${TEST_DOCTOR_C}/pricing`).then((r) => r.json()),
    ]);

    assert.equal(aPricing.data.amount, 20000);
    assert.equal(aPricing.data.feeSource, 'doctor');
    assert.equal(bPricing.data.amount, 10000);
    assert.equal(bPricing.data.feeSource, 'category');
    assert.equal(cPricing.data.amount, 200);
    assert.equal(cPricing.data.feeSource, 'hospital');

    // Change hospital default to ₹50 (5000 paise) -> only Doctor C should change
    const hospRes = await fetch(`${baseUrl}/api/hospitals/${hospitalId}/pricing`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ defaultFee: 5000 }),
    });
    assert.equal(hospRes.status, 200);

    const [aAfter, bAfter, cAfter] = await Promise.all([
      fetch(`${baseUrl}/api/hospitals/${hospitalId}/categories/Cardiology/doctors/${TEST_DOCTOR_A}/pricing`).then((r) => r.json()),
      fetch(`${baseUrl}/api/hospitals/${hospitalId}/categories/Cardiology/doctors/${TEST_DOCTOR_B}/pricing`).then((r) => r.json()),
      fetch(`${baseUrl}/api/hospitals/${hospitalId}/categories/General%20Medicine/doctors/${TEST_DOCTOR_C}/pricing`).then((r) => r.json()),
    ]);

    assert.equal(aAfter.data.amount, 20000);
    assert.equal(bAfter.data.amount, 10000);
    assert.equal(cAfter.data.amount, 5000);
    assert.equal(cAfter.data.feeSource, 'hospital');
  });

  test('4. Resetting overrides restores inheritance & 0 paise is a valid explicit override', async () => {
    // Set Doctor B to explicit 0 (free consultation)
    const zeroRes = await fetch(
      `${baseUrl}/api/hospitals/${hospitalId}/categories/Cardiology/doctors/${TEST_DOCTOR_B}/pricing`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ consultationFee: 0 }),
      }
    );
    assert.equal(zeroRes.status, 200);

    const bZero = await fetch(
      `${baseUrl}/api/hospitals/${hospitalId}/categories/Cardiology/doctors/${TEST_DOCTOR_B}/pricing`
    ).then((r) => r.json());
    assert.equal(bZero.data.amount, 0);
    assert.equal(bZero.data.feeSource, 'doctor');

    // Reset Doctor A to null -> inherits Cardiology (10000)
    const resetDocA = await fetch(
      `${baseUrl}/api/hospitals/${hospitalId}/categories/Cardiology/doctors/${TEST_DOCTOR_A}/pricing`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ consultationFee: null }),
      }
    );
    assert.equal(resetDocA.status, 200);

    const aRestored = await fetch(
      `${baseUrl}/api/hospitals/${hospitalId}/categories/Cardiology/doctors/${TEST_DOCTOR_A}/pricing`
    ).then((r) => r.json());
    assert.equal(aRestored.data.amount, 10000);
    assert.equal(aRestored.data.feeSource, 'category');

    // Reset Cardiology category to null -> Doctor A inherits hospital (5000)
    const resetCat = await fetch(`${baseUrl}/api/hospitals/${hospitalId}/categories/Cardiology/pricing`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ defaultFee: null }),
    });
    assert.equal(resetCat.status, 200);

    const aHospitalInherited = await fetch(
      `${baseUrl}/api/hospitals/${hospitalId}/categories/Cardiology/doctors/${TEST_DOCTOR_A}/pricing`
    ).then((r) => r.json());
    assert.equal(aHospitalInherited.data.amount, 5000);
    assert.equal(aHospitalInherited.data.feeSource, 'hospital');
  });

  test('5. Validation: negative, float, string, and sub-minimum positive fees are rejected', async () => {
    for (const invalidFee of [-100, 199.5, '200', 50, null]) {
      const res = await fetch(`${baseUrl}/api/hospitals/${hospitalId}/pricing`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ defaultFee: invalidFee }),
      });
      assert.equal(res.status, 400, `Expected 400 for hospital defaultFee=${JSON.stringify(invalidFee)}`);
    }

    // Mismatched category/doctor relationship rejected
    const mismatchRes = await fetch(
      `${baseUrl}/api/hospitals/${hospitalId}/categories/General%20Medicine/doctors/${TEST_DOCTOR_A}/pricing`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ consultationFee: 500 }),
      }
    );
    assert.equal(mismatchRes.status, 400);
  });

  test('6. Authorization: unauthenticated, patient, doctor, and non-owning admin are rejected', async () => {
    const noAuth = await fetch(`${baseUrl}/api/hospitals/${hospitalId}/pricing`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ defaultFee: 300 }),
    });
    assert.equal(noAuth.status, 401);

    const asPatient = await fetch(`${baseUrl}/api/hospitals/${hospitalId}/pricing`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${patientToken}`,
      },
      body: JSON.stringify({ defaultFee: 300 }),
    });
    assert.equal(asPatient.status, 403);

    const asDoctor = await fetch(`${baseUrl}/api/hospitals/${hospitalId}/pricing`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${doctorToken}`,
      },
      body: JSON.stringify({ defaultFee: 300 }),
    });
    assert.equal(asDoctor.status, 403);

    const otherAdminToken = createToken(TEST_OTHER_ADMIN_ID, 'admin');
    const asOtherAdmin = await fetch(`${baseUrl}/api/hospitals/${hospitalId}/pricing`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${otherAdminToken}`,
      },
      body: JSON.stringify({ defaultFee: 300 }),
    });
    assert.equal(asOtherAdmin.status, 403);
  });

  test('7. Migration: existing hospitals missing pricing fields receive 200 paise idempotently', async () => {
    // Insert raw legacy hospital document bypassing Mongoose defaults
    const rawInsert = await Hospital.collection.insertOne({
      name: 'Legacy Hospital ' + Date.now(),
      address: 'Legacy Rd',
      adminId: TEST_ADMIN_ID,
      departments: ['General Medicine', 'Cardiology'],
      doctors: [
        {
          doctorId: 'legacy-doc-' + Date.now(),
          name: 'Dr. Legacy',
          specialization: 'Cardiology',
        },
      ],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    createdHospitalIds.push(rawInsert.insertedId.toString());

    await migrateHospitalPricing();

    const migrated = await Hospital.findById(rawInsert.insertedId);
    assert.equal(migrated.defaultFee, 200);
    assert.equal(migrated.categories.length, 2);
    assert.equal(migrated.categories[0].defaultFee, null);
    assert.equal(migrated.doctors[0].consultationFee, null);

    // Running migration a second time preserves explicit values and is idempotent
    migrated.defaultFee = 500;
    await migrated.save();
    await migrateHospitalPricing();

    const afterSecondRun = await Hospital.findById(rawInsert.insertedId);
    assert.equal(afterSecondRun.defaultFee, 500);
  });
});
