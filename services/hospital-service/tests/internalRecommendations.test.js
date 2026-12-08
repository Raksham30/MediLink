const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const mongoose = require('mongoose');

const app = require('../src/app');
const Hospital = require('../src/models/Hospital');
const DoctorRatingSummary = require('../src/models/DoctorRatingSummary');
const DoctorProfile = require('../src/models/DoctorProfile');

const INTERNAL_SECRET =
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

describe('Hospital Service — Internal Recommendation Endpoints & Auth', () => {
  let server;
  let baseUrl;

  const origHospFind = Hospital.find;
  const origRatingFind = DoctorRatingSummary.find;
  const origRatingAgg = DoctorRatingSummary.aggregate;
  const origProfileFind = DoctorProfile.find;

  before(async () => {
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  afterEach(() => {
    Hospital.find = origHospFind;
    DoctorRatingSummary.find = origRatingFind;
    DoctorRatingSummary.aggregate = origRatingAgg;
    DoctorProfile.find = origProfileFind;
  });

  it('rejects internal calls without x-internal-secret (401) or with wrong secret (403)', async () => {
    const noSecret = await fetch(`${baseUrl}/internal/doctors/categories`);
    assert.equal(noSecret.status, 401);

    const wrongSecret = await fetch(`${baseUrl}/internal/doctors/recommendation-candidates`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': 'wrong-secret',
      },
      body: JSON.stringify({ specializations: ['Cardiology'] }),
    });
    assert.equal(wrongSecret.status, 403);
  });

  it('filters inactive doctors and never exposes contact details or auth info', async () => {
    const hospId = new mongoose.Types.ObjectId();
    const catId = new mongoose.Types.ObjectId();

    Hospital.find = () => ({
      limit: () => ({
        lean: async () => [
          {
            _id: hospId,
            name: 'MediLink Test Hospital',
            isActive: true,
            isArchived: false,
            isDemo: false,
            defaultFee: 200,
            categories: [{ _id: catId, name: 'Cardiology', defaultFee: 50000 }],
            doctors: [
              {
                doctorId: 'doc-active',
                name: 'Dr. Active',
                specialization: 'Cardiology',
                isActive: true,
                experienceYears: 8,
                email: 'private@example.com',
                phone: '+919999999999',
              },
              {
                doctorId: 'doc-inactive',
                name: 'Dr. Inactive',
                specialization: 'Cardiology',
                isActive: false,
              },
            ],
          },
        ],
      }),
    });

    DoctorRatingSummary.find = () => ({
      select: () => ({ lean: async () => [] }),
    });
    DoctorRatingSummary.aggregate = async () => [];
    DoctorProfile.find = () => ({
      select: () => ({ lean: async () => [] }),
    });

    const res = await fetch(`${baseUrl}/internal/doctors/recommendation-candidates`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': INTERNAL_SECRET,
      },
      body: JSON.stringify({
        specializations: ['Cardiology'],
        location: { mode: 'state', stateCode: 'MH' },
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.candidates.length, 1);
    assert.equal(body.candidates[0].doctorId, 'doc-active');
    assert.equal(body.candidates[0].email, undefined);
    assert.equal(body.candidates[0].phone, undefined);
  });
});
