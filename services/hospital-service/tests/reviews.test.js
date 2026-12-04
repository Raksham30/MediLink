const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'review-test-jwt-fixture';
process.env.INTERNAL_SERVICE_SECRET = 'review-test-internal-fixture';
process.env.REVIEW_DISMISSAL_HOURS = '24';

const app = require('../src/app');
const Hospital = require('../src/models/Hospital');
const Review = require('../src/models/DoctorReview');
const Dismissal = require('../src/models/ReviewDismissal');
const Report = require('../src/models/ReviewReport');

const id = () => String(new mongoose.Types.ObjectId());
const patientId = id();
const otherPatientId = id();
const doctorId = id();
const seededDoctorId = 'demo-doc-general-medicine';
const adminId = id();
const hospitalId = id();
const first = id();
const second = id();
const appointments = [
  { appointmentId: first, doctorId, hospitalId, completedAt: '2026-01-01T10:00:00Z' },
  { appointmentId: second, doctorId, hospitalId, completedAt: '2026-01-02T10:00:00Z' },
];
const token = (userId, role = 'patient') => jwt.sign({ userId, role }, process.env.JWT_SECRET);
const patient = token(patientId);
let hospitalServer;
let upstream;

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return 'http://127.0.0.1:' + server.address().port;
}

before(async () => {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/medilink-review-tests');
  await Promise.all([Review.createIndexes(), Dismissal.createIndexes(), Report.createIndexes()]);
  await Hospital.create({ _id: hospitalId, adminId, name: 'Review Test Hospital',
    doctors: [
      { doctorId, name: 'Dr. Review', specialization: 'General Medicine' },
      { doctorId: seededDoctorId, name: 'Demo Doctor', specialization: 'General Medicine' },
    ] });

  upstream = createServer((req, res) => {
    assert.equal(req.headers['x-internal-secret'], process.env.INTERNAL_SERVICE_SECRET);
    const url = new URL(req.url, 'http://local.test');
    const [, , scope, scopedId] = url.pathname.split('/');
    res.setHeader('Content-Type', 'application/json');
    if (scope === 'users') {
      res.end(JSON.stringify({ data: { displayName: 'Fictional Patient', email: 'private@example.test' } }));
      return;
    }
    const own = url.searchParams.get('patientId') === patientId ? appointments : [];
    res.end(JSON.stringify({ data: scopedId === 'review-eligibility' ? own : own.filter((item) => item.appointmentId === scopedId) }));
  });
  process.env.APPOINTMENT_SERVICE_URL = await listen(upstream);
  process.env.AUTH_SERVICE_URL = process.env.APPOINTMENT_SERVICE_URL;
  hospitalServer = createServer(app);
  await listen(hospitalServer);
});

after(async () => {
  if (mongoose.connection.readyState === 1) {
    const reviews = await Review.find({ patientId }).select('_id').lean();
    await Report.deleteMany({ reviewId: { $in: reviews.map((review) => review._id) } });
    await Review.deleteMany({ patientId });
    await Dismissal.deleteMany({ patientId });
    await Hospital.deleteOne({ _id: hospitalId });
    await mongoose.disconnect();
  }
  for (const server of [upstream, hospitalServer]) {
    if (server) await new Promise((resolve) => server.close(resolve));
  }
});

function request(path, status, { method = 'GET', auth, body } = {}) {
  return fetch('http://127.0.0.1:' + hospitalServer.address().port + '/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(auth && { Authorization: 'Bearer ' + auth }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(async (response) => {
    const payload = response.status === 204 ? null : await response.json();
    assert.ok([status].flat().includes(response.status), JSON.stringify(payload));
    return payload;
  });
}

const publish = (appointmentId, rating, status = 201, auth = patient, extra = {}) => request('/reviews', status,
  { method: 'POST', auth, body: { appointmentId, rating, publicConsent: true, ...extra } });
const summary = () => request('/doctors/' + doctorId + '/rating-summary', 200);

test('serves review data for a seeded doctor ID', async () => {
  const path = '/doctors/' + seededDoctorId;
  assert.equal((await request(path, 200)).data.doctorId, seededDoctorId);
  assert.equal((await request(path + '/rating-summary', 200)).data.totalReviews, 0);
  assert.deepEqual((await request(path + '/reviews', 200)).data, []);
  await request('/doctors/unknown-doctor', 404);
});

test('rejects unauthorized or malformed submissions and starts unrated', async () => {
  assert.equal((await summary()).data.averageRating, null);
  await request('/reviews', 401, { method: 'POST', body: {} });
  await publish(first, 5, 403, token(doctorId, 'doctor'));
  await publish(first, 5, 404, token(otherPatientId));
  await publish(id(), 5, 404);
  const validator = token(otherPatientId);
  for (const rating of [0, 6, 3.5, undefined, '5']) await publish(first, rating, 400, validator);
  await publish(first, 5, 400, validator, { feedback: 'x'.repeat(1001) });
  await publish(first, 5, 400, validator, { publicConsent: undefined });
  await publish(first, 5, 400, validator, { feedback: 'https://example.test/spam' });
});

test('persists dismissals, orders pending appointments, and recovers using a new token', async () => {
  const path = '/reviews/eligible';
  const original = await request(path, 200, { auth: patient });
  assert.deepEqual(original.data.map((row) => row.appointmentId), [second, first]);
  await request('/reviews/appointment/' + second + '/dismiss', 200, { auth: patient, method: 'POST' });
  const recovered = await request(path, 200, { auth: jwt.sign({ userId: patientId, role: 'patient', session: 2 }, process.env.JWT_SECRET) });
  assert.equal(recovered.data[0].canPrompt, false);
  assert.equal(recovered.data[1].canPrompt, true);
});

test('concurrent review submissions, edits, filters, moderation, and deletion use published records only', async () => {
  const [a, b, retry] = await Promise.all([
    publish(first, 1, [200, 201], patient, { feedback: '', displayName: 'Spoofed name', doctorId: id() }),
    publish(second, 5),
    publish(first, 1, [200, 201]),
  ]);
  assert.equal(a.data.id, retry.data.id);
  assert.equal(b.data.rating, 5);
  assert.equal(await Review.countDocuments({ appointmentId: first }), 1);
  assert.equal((await summary()).data.averageRating, 3);
  assert.equal((await request('/reviews/eligible', 200, { auth: patient })).data.length, 0);

  const reviewPath = '/reviews/' + a.data.id;
  await request(reviewPath, 404, { method: 'PATCH', auth: token(otherPatientId), body: { rating: 4 } });
  await request(reviewPath, 403, { method: 'DELETE', auth: token(doctorId, 'doctor') });
  await request(reviewPath, 200, { method: 'PATCH', auth: patient, body: { rating: 3, feedback: '<b>Plain text</b>' } });
  assert.equal((await summary()).data.averageRating, 4);

  const publicBase = '/doctors/' + doctorId + '/reviews';
  const page = await request(publicBase + '?rating=3&sort=lowest&limit=1', 200);
  assert.equal(page.data[0].feedback, '<b>Plain text</b>');
  assert.equal(page.data[0].reviewer.displayName, 'Fictional Patient');
  assert.ok(page.data[0].editedAt);
  assert.deepEqual(Object.keys(page.data[0]).sort(),
    ['editedAt', 'feedback', 'id', 'isVerifiedAppointment', 'publishedAt', 'rating', 'reviewer']);
  for (const value of [patientId, first, 'private@example.test']) assert.ok(!JSON.stringify(page).includes(value));
  const listings = await request('/hospitals/public', 200);
  assert.equal(listings.data.find((row) => row._id === hospitalId).doctors[0].ratingSummary.averageRating, 4);
  const highest = await request(publicBase + '?sort=highest&limit=1', 200);
  assert.equal(highest.data[0].rating, 5);
  assert.equal(highest.hasMore, true);
  assert.equal((await request(publicBase + '?sort=highest&limit=1&page=2', 200)).data[0].rating, 3);

  await request(reviewPath + '/report', 204, { method: 'POST', auth: token(otherPatientId), body: { reason: 'privacy' } });
  const moderation = { method: 'PATCH', auth: token(adminId, 'admin'), body: { action: 'hide' } };
  await request(reviewPath + '/moderation', 404, { ...moderation, auth: token(id(), 'admin') });
  await request(reviewPath + '/moderation', 204, moderation);
  assert.equal((await summary()).data.averageRating, 5);
  assert.equal((await request(publicBase + '?rating=3', 200)).data.length, 0);
  await request(reviewPath + '/moderation', 204, { ...moderation, body: { action: 'restore' } });

  await request('/reviews/' + b.data.id, 200, { method: 'DELETE', auth: patient });
  await request(reviewPath, 200, { method: 'DELETE', auth: patient });
  assert.equal((await summary()).data.averageRating, null);
  assert.equal((await request(publicBase, 200)).data.length, 0);
  assert.equal((await Review.findById(a.data.id).lean()).feedback, '');
  const restored = await publish(first, 1);
  assert.equal(restored.data.id, a.data.id);
  assert.equal(restored.ratingSummary.averageRating, 1);
  assert.equal((await request('/reviews/eligible', 200, { auth: patient })).data.find((item) =>
    item.appointmentId === second).canPrompt, false);
});
