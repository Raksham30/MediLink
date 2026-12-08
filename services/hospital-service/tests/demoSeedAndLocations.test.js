const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_geo';

const Hospital = require('../src/models/Hospital');
const DoctorRatingSummary = require('../src/models/DoctorRatingSummary');
const { validateLocationsDataset } = require('../src/scripts/validateIndianLocations');
const { generateDemoDataset, summarizeDataset } = require('../src/scripts/demoSeedGenerator');
const {
  listStates,
  listCitiesByState,
  searchLocations,
  reverseGeocodeCoordinates,
} = require('../src/utils/locationReference');
const {
  discoverHospitals,
  updateHospitalLocation,
} = require('../src/controllers/discoveryController');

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

test('Geo Dataset — indianLocations.json passes all India bounds, UT mapping & uniqueness checks', () => {
  const filePath = path.join(__dirname, '../src/data/indianLocations.json');
  const dataset = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const result = validateLocationsDataset(dataset);
  assert.equal(result.valid, true, result.errors.join('; '));
  assert.equal(result.stats.states, 16);
  assert.equal(result.stats.totalTargetHospitals, 300);
});

test('Demo Generator — deterministic output, 300 hospitals, ~3000 doctors, valid fees & schedules', () => {
  const runA = generateDemoDataset({ seed: 'deterministic-test-seed' });
  const runB = generateDemoDataset({ seed: 'deterministic-test-seed' });

  assert.equal(runA.totalHospitals, 300);
  assert.ok(runA.totalDoctors >= 2800 && runA.totalDoctors <= 3200, `Got ${runA.totalDoctors} doctors`);
  assert.equal(runA.hospitals[0].name, runB.hospitals[0].name);
  assert.equal(runA.hospitals[0].demoHospitalCode, 'DEMO-HOSP-0001');
  assert.deepEqual(runA.hospitals[0].location.coordinates, runB.hospitals[0].location.coordinates);

  const summary = summarizeDataset(runA.hospitals);
  assert.equal(summary.hospitalsWithoutActiveDoctors, 0);

  const hospNames = new Set();
  const docIds = new Set();
  for (const h of runA.hospitals) {
    assert.equal(h.isDemo, true);
    assert.equal(h.dataSource, 'SYNTHETIC');
    assert.ok(!hospNames.has(h.name.toLowerCase()), `Duplicate hospital name: ${h.name}`);
    hospNames.add(h.name.toLowerCase());

    const [lng, lat] = h.location.coordinates;
    assert.ok(lat >= 6.5 && lat <= 37.5);
    assert.ok(lng >= 68 && lng <= 97.5);

    const catNames = h.categories.map((c) => c.name.toLowerCase());
    assert.equal(new Set(catNames).size, catNames.length);
    assert.ok(h.categories.length >= 3 && h.categories.length <= 8);

    for (const c of h.categories) {
      const hasDoc = h.doctors.some((d) => d.specialization.toLowerCase() === c.name.toLowerCase());
      assert.ok(hasDoc, `Category ${c.name} missing active doctor in ${h.demoHospitalCode}`);
    }

    for (const d of h.doctors) {
      assert.ok(!docIds.has(d.doctorId));
      docIds.add(d.doctorId);
      assert.match(d.registrationNumber, /^DEMO-MED-/);
      assert.ok([15, 20, 30].includes(d.slotDurationMinutes));
      assert.equal(d.isDemo, true);
    }
  }

  // Test DEMO_DEFAULT_CONSULTATION_FEE=2 -> 200 paise
  const testFeeRun = generateDemoDataset({ seed: 'deterministic-test-seed', defaultFeeRupees: '2' });
  assert.equal(testFeeRun.hospitals[0].defaultFee, 200);
  assert.equal(testFeeRun.hospitals[0].categories[0].defaultFee, 200);
});

test('Hospital Schema — rejects [0,0] and out-of-range coordinates, accepts missing location', () => {
  const badZero = new Hospital({
    name: 'Zero Coords Hospital',
    location: { type: 'Point', coordinates: [0, 0] },
  });
  const errZero = badZero.validateSync();
  assert.ok(errZero?.errors?.['location.coordinates']);

  const badLat = new Hospital({
    name: 'Invalid Lat Hospital',
    location: { type: 'Point', coordinates: [77.2, 95.0] },
  });
  const errLat = badLat.validateSync();
  assert.ok(errLat?.errors?.['location.coordinates']);

  const noLoc = new Hospital({ name: 'Legacy No Coords Hospital', address: 'MG Road' });
  assert.equal(noLoc.validateSync(), undefined);
});

test('Location Reference & Reverse Geocoding — aliases and local fallback', async () => {
  const states = listStates();
  assert.equal(states.states.length, 16);
  const ch = states.states.find((s) => s.stateCode === 'CH');
  assert.equal(ch.type, 'ut');

  const pbCities = listCitiesByState('PB');
  assert.ok(pbCities.cities.some((c) => c.cityId === 'mohali'));
  assert.ok(!pbCities.cities.some((c) => c.cityId === 'chandigarh'));

  // Alias search
  assert.ok(searchLocations('SAS Nagar').some((r) => r.cityId === 'mohali'));
  assert.ok(searchLocations('Bangalore').some((r) => r.cityId === 'bengaluru'));
  assert.ok(searchLocations('Bombay').some((r) => r.cityId === 'mumbai'));
  assert.ok(searchLocations('Muktsar').some((r) => r.cityId === 'muktsar'));

  // Reverse geocode near Chandigarh
  const revCh = await reverseGeocodeCoordinates(30.7333, 76.7794);
  assert.equal(revCh.cityId, 'chandigarh');
  assert.equal(revCh.stateCode, 'CH');

  // Reverse geocode far from any dataset city -> Current Location
  const revFar = await reverseGeocodeCoordinates(11.6234, 92.7265); // Port Blair
  assert.equal(revFar.displayName, 'Current Location');
});

test('Discovery API — validation, GPS $geoNear stage, city distance, and privacy', async () => {
  // 1. Missing paired coord -> 400
  const halfCoordRes = makeRes();
  await discoverHospitals({ query: { lat: '30.7' } }, halfCoordRes, (err) => {
    if (err) throw err;
  });
  assert.equal(halfCoordRes.statusCode, 400);

  // 2. Invalid coordinates -> 400
  const badCoordRes = makeRes();
  await discoverHospitals({ query: { lat: '99', lng: '77' } }, badCoordRes, (err) => {
    if (err) throw err;
  });
  assert.equal(badCoordRes.statusCode, 400);

  // 3. State-city mismatch -> 400
  const mismatchRes = makeRes();
  await discoverHospitals({ query: { state: 'PB', city: 'chandigarh' } }, mismatchRes, (err) => {
    if (err) throw err;
  });
  assert.equal(mismatchRes.statusCode, 400);

  // 4. GPS mode verifies $geoNear is first stage and cross-border results work
  let capturedPipeline = null;
  const origAgg = Hospital.aggregate;
  const origSummaryFind = DoctorRatingSummary.find;

  Hospital.aggregate = async (pipeline) => {
    capturedPipeline = pipeline;
    return [
      {
        metadata: [{ total: 2 }],
        items: [
          {
            _id: 'h1',
            name: 'Aarogya Care Hospital',
            type: 'General Hospital',
            address: { locality: 'Sector 17', city: 'Chandigarh', state: 'Chandigarh' },
            stateCode: 'CH',
            cityId: 'chandigarh',
            isDemo: true,
            distanceMeters: 1250,
            doctors: [{ doctorId: 'DEMO-DOC-000001', specialization: 'Cardiology', isActive: true }],
          },
          {
            _id: 'h2',
            name: 'Satluj Medical Centre',
            type: 'Multispecialty Hospital',
            address: { locality: 'Phase 7', city: 'Mohali', state: 'Punjab' },
            stateCode: 'PB',
            cityId: 'mohali',
            isDemo: true,
            distanceMeters: 4820,
            doctors: [{ doctorId: 'DEMO-DOC-000002', specialization: 'General Medicine', isActive: true }],
          },
        ],
      },
    ];
  };
  DoctorRatingSummary.find = () => ({ select: () => ({ lean: async () => [] }) });

  try {
    const gpsRes = makeRes();
    await discoverHospitals({ query: { lat: '30.7333', lng: '76.7794' } }, gpsRes, (err) => {
      if (err) throw err;
    });
    assert.equal(gpsRes.statusCode, 200);
    assert.ok(capturedPipeline[0].$geoNear, '$geoNear must be the first aggregation stage');
    assert.deepEqual(capturedPipeline[0].$geoNear.near.coordinates, [76.7794, 30.7333]);
    assert.equal(gpsRes.body.data.location.mode, 'gps');
    assert.equal(gpsRes.body.data.hospitals.length, 2);
    assert.equal(gpsRes.body.data.hospitals[0].distanceKm, 1.25);
    assert.equal(gpsRes.body.data.hospitals[1].stateCode, 'PB'); // Cross-border Mohali included
    assert.equal(gpsRes.body.data.hospitals[0].ratingLabel, 'not rated');
    assert.equal(gpsRes.body.data.hospitals[0].adminId, undefined);
  } finally {
    Hospital.aggregate = origAgg;
    DoctorRatingSummary.find = origSummaryFind;
  }
});

test('Admin Location Editing — restricts to own hospital and blocks demo flag tampering', async () => {
  const hospId = new mongoose.Types.ObjectId();
  const origFindById = Hospital.findById;

  Hospital.findById = async () => ({
    _id: hospId,
    adminId: 'admin-owner-1',
    isDemo: true,
    address: { locality: 'Sector 17', city: 'Chandigarh', state: 'Chandigarh', pincode: '', country: 'India' },
    markModified() {},
    async save() {
      return this;
    },
  });

  try {
    // Non-owner admin -> 403
    const otherRes = makeRes();
    await updateHospitalLocation(
      { params: { hospitalId: String(hospId) }, user: { userId: 'admin-other', role: 'admin' }, body: { locality: 'Sector 22' } },
      otherRes,
      (err) => {
        if (err) throw err;
      }
    );
    assert.equal(otherRes.statusCode, 403);

    // Tamper isDemo -> 400
    const tamperRes = makeRes();
    await updateHospitalLocation(
      { params: { hospitalId: String(hospId) }, user: { userId: 'admin-owner-1', role: 'admin' }, body: { isDemo: false } },
      tamperRes,
      (err) => {
        if (err) throw err;
      }
    );
    assert.equal(tamperRes.statusCode, 400);

    // Valid owner update -> 200
    const okRes = makeRes();
    await updateHospitalLocation(
      {
        params: { hospitalId: String(hospId) },
        user: { userId: 'admin-owner-1', role: 'admin' },
        body: { locality: 'Sector 22', pincode: '160022', lat: 30.732, lng: 76.774 },
      },
      okRes,
      (err) => {
        if (err) throw err;
      }
    );
    assert.equal(okRes.statusCode, 200);
    assert.equal(okRes.body.data.isDemo, true);
    assert.deepEqual(okRes.body.data.location.coordinates, [76.774, 30.732]);
  } finally {
    Hospital.findById = origFindById;
  }
});
