const express = require('express');
const { verifyToken, requireRole } = require('../middleware/auth');
const Hospital = require('../models/Hospital');
const Review = require('../models/DoctorReview');
const Dismissal = require('../models/ReviewDismissal');
const Report = require('../models/ReviewReport');
const { isId, reviewInput, publicReview, ratingSummaries } = require('../utils/reviewData');

const router = express.Router();
const patient = [requireConfiguredJwt, verifyToken, requireRole('patient')];
const sorts = new Map([
  ['recent', { publishedAt: -1, _id: -1 }],
  ['highest', { rating: -1, publishedAt: -1, _id: -1 }],
  ['lowest', { rating: 1, publishedAt: -1, _id: -1 }],
]);

function requireConfiguredJwt(req, res, next) {
  if (!process.env.JWT_SECRET) return res.status(503).json({ message: 'Review authentication is unavailable.' });
  return next();
}

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function endpoint(handler) {
  return async (req, res) => {
    try {
      for (const [name, value] of Object.entries(req.params)) {
        // Hospital rosters also store seeded doctor IDs as strings.
        if (name !== 'doctorId' && !isId(value)) fail(400, 'Invalid identifier.');
      }
      await handler(req, res);
    } catch (error) {
      return res.status(error.status || 503).json({
        message: error.status ? error.message : 'Reviews are temporarily unavailable. Please try again.',
      });
    }
  };
}

function rateLimit(maximum, byUser = false) {
  const requests = new Map();
  let resetAt = Date.now() + 60_000;
  return (req, res, next) => {
    if (Date.now() >= resetAt) {
      requests.clear();
      resetAt = Date.now() + 60_000;
    }
    const key = byUser ? req.user.userId : req.ip;
    const count = (requests.get(key) || 0) + 1;
    if (count > maximum || (!requests.has(key) && requests.size >= 10000)) {
      res.set('Retry-After', String(Math.ceil((resetAt - Date.now()) / 1000)));
      return res.status(429).json({ message: 'Too many review requests. Try again in a minute.' });
    }
    requests.set(key, count);
    return next();
  };
}

const writeLimit = rateLimit(12, true);
router.use(['/doctors', '/reviews'], rateLimit(180));

async function internal(serviceUrl, path) {
  const secret = process.env.INTERNAL_SERVICE_SECRET || process.env.INTERNAL_API_KEY;
  if (!secret) fail(503, 'Review verification is unavailable.');
  const response = await fetch(serviceUrl + path, {
    headers: { 'x-internal-secret': secret },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) fail(response.status === 404 ? 404 : 503, 'Could not verify the review request.');
  return response.json();
}

async function verifiedAppointments(patientId, appointmentId) {
  const base = process.env.APPOINTMENT_SERVICE_URL || 'http://localhost:5003';
  const scope = appointmentId ? '/' + appointmentId : '';
  const path = '/internal/appointments' + scope + '/review-eligibility?patientId=' + encodeURIComponent(patientId);
  const appointments = [];
  let cursor;
  do {
    const page = await internal(base, path + (cursor ? '&before=' + encodeURIComponent(cursor) : ''));
    appointments.push(...page.data);
    cursor = page.next;
  } while (cursor);
  return appointments;
}

async function findEligible(patientId, appointmentId) {
  if (!isId(appointmentId)) fail(400, 'Choose a valid appointment.');
  const [appointment] = await verifiedAppointments(patientId, appointmentId);
  if (!appointment || appointment.doctorId === patientId) fail(404, 'No eligible appointment found.');
  return appointment;
}

function describeDoctor(hospital, doctorId) {
  const doctor = hospital?.doctors.find((item) => item.doctorId === doctorId);
  return {
    doctorId, name: doctor?.name || 'Your doctor', specialization: doctor?.specialization || '',
    hospitalName: hospital?.name || '', avatarUrl: null,
  };
}

async function publicDoctor(doctorId) {
  const hospital = await Hospital.findOne({ 'doctors.doctorId': doctorId }).select('name doctors').lean();
  if (!hospital) fail(404, 'Doctor profile unavailable.');
  return describeDoctor(hospital, doctorId);
}

const ownerReview = (review) => ({
  ...publicReview(review), appointmentId: review.appointmentId, doctorId: review.doctorId, status: review.status,
});

router.get('/doctors/:doctorId', endpoint(async (req, res) => {
  res.json({ data: await publicDoctor(req.params.doctorId) });
}));

router.get('/doctors/:doctorId/rating-summary', endpoint(async (req, res) => {
  const { doctorId } = req.params;
  await publicDoctor(doctorId);
  res.json({ data: (await ratingSummaries([doctorId])).get(doctorId) });
}));

router.get('/doctors/:doctorId/reviews', endpoint(async (req, res) => {
  const { doctorId } = req.params;
  const { page = '1', limit = '10', rating = '', sort = 'recent' } = req.query;
  const positiveInteger = (value) => typeof value === 'string' && /^[1-9][0-9]*$/.test(value);
  if (!positiveInteger(page) || Number(page) > 10000 || !positiveInteger(limit) || Number(limit) > 50 ||
      (rating !== '' && (typeof rating !== 'string' || !/^[1-5]$/.test(rating))) || !sorts.has(sort)) {
    fail(400, 'Invalid review filters or pagination.');
  }
  await publicDoctor(doctorId);
  const filter = { doctorId, status: 'PUBLISHED' };
  if (rating) filter.rating = Number(rating);
  const reviews = await Review.find(filter).sort(sorts.get(sort)).skip((Number(page) - 1) * Number(limit))
    .limit(Number(limit) + 1).lean();
  res.json({ data: reviews.slice(0, Number(limit)).map(publicReview), hasMore: reviews.length > Number(limit) });
}));

router.get('/reviews/me', ...patient, endpoint(async (req, res) => {
  const reviews = await Review.find({ patientId: req.user.userId, status: { $ne: 'DELETED' } })
    .sort({ createdAt: -1 }).lean();
  res.json({ data: reviews.map(ownerReview) });
}));

router.get('/reviews/eligible', ...patient, endpoint(async (req, res) => {
  const patientId = req.user.userId;
  const [appointments, reviews, dismissals] = await Promise.all([
    verifiedAppointments(patientId),
    Review.find({ patientId }).select('appointmentId status').lean(),
    Dismissal.find({ patientId, dismissedUntil: { $gt: new Date() } }).lean(),
  ]);
  const existing = new Map(reviews.map((review) => [review.appointmentId, review.status]));
  const dismissed = new Set(dismissals.map((item) => item.appointmentId));
  const eligible = appointments.filter((item) => item.doctorId !== patientId &&
    !['PUBLISHED', 'HIDDEN'].includes(existing.get(item.appointmentId)));
  const hospitals = await Hospital.find({ _id: { $in: [...new Set(eligible.map((item) => item.hospitalId).filter(isId))] } })
    .select('name doctors').lean();
  const byId = new Map(hospitals.map((hospital) => [String(hospital._id), hospital]));
  res.json({ data: eligible.sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt)).map((item) => ({
    ...item,
    doctor: describeDoctor(byId.get(item.hospitalId), item.doctorId),
    canPrompt: !existing.has(item.appointmentId) && !dismissed.has(item.appointmentId),
  })) });
}));

router.get('/reviews/appointment/:appointmentId', ...patient, endpoint(async (req, res) => {
  const { appointmentId } = req.params;
  const patientId = req.user.userId;
  const review = await Review.findOne({ appointmentId, patientId, status: { $ne: 'DELETED' } }).lean();
  if (review) return res.json({ data: { review: ownerReview(review) } });
  const appointment = await findEligible(patientId, appointmentId);
  const hospital = isId(appointment.hospitalId) && await Hospital.findById(appointment.hospitalId).select('name doctors').lean();
  return res.json({ data: { ...appointment, doctor: describeDoctor(hospital, appointment.doctorId) } });
}));

router.post('/reviews/appointment/:appointmentId/dismiss', ...patient, writeLimit, endpoint(async (req, res) => {
  const appointment = await findEligible(req.user.userId, req.params.appointmentId);
  const hours = Number(process.env.REVIEW_DISMISSAL_HOURS);
  const dismissedUntil = new Date(Date.now() + (hours > 0 && hours <= 8760 ? hours : 24) * 3600000);
  await Dismissal.updateOne({ appointmentId: appointment.appointmentId, patientId: req.user.userId },
    { $max: { dismissedUntil } }, { upsert: true });
  res.json({ data: { dismissedUntil } });
}));

async function respondWithReview(res, review, status = 200) {
  const summaries = await ratingSummaries([review.doctorId]);
  return res.status(status).json({
    data: ownerReview(review), ratingSummary: summaries.get(review.doctorId),
  });
}

router.post('/reviews', ...patient, writeLimit, endpoint(async (req, res) => {
  const body = req.body || {};
  const input = reviewInput(body);
  if (body.publicConsent !== true) fail(400, 'Confirm that your review and display name will be public.');
  const patientId = req.user.userId;
  const { appointmentId, doctorId, hospitalId } = await findEligible(patientId, body.appointmentId);
  const filter = { appointmentId, patientId };
  const previous = await Review.findOne(filter).lean();
  if (previous?.status === 'PUBLISHED') return respondWithReview(res, previous);
  if (previous?.status === 'HIDDEN') fail(409, 'This appointment already has a review under moderation.');

  const auth = process.env.AUTH_SERVICE_URL || 'http://localhost:5001';
  const { data: identity } = await internal(auth, '/internal/users/' + patientId + '/review-identity');
  const now = new Date();
  const displayName = typeof identity.displayName === 'string' && !/@|\d{7,}/.test(identity.displayName)
    ? identity.displayName : 'MediLink patient';
  const fields = {
    ...input, doctorId, hospitalId, reviewerSnapshot: { displayName },
    status: 'PUBLISHED', publicConsentAt: now, publishedAt: now, editedAt: null, deletedAt: null,
  };
  try {
    const review = await Review.findOneAndUpdate({ ...filter, status: 'DELETED' },
      { $set: fields, $inc: { version: 1 } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: false }).lean();
    return respondWithReview(res, review, 201);
  } catch (error) {
    if (error.code !== 11000) throw error;
    const existing = await Review.findOne({ ...filter, status: 'PUBLISHED' }).lean();
    if (!existing) fail(409, 'This appointment already has a review.');
    return respondWithReview(res, existing);
  }
}));

router.patch('/reviews/:reviewId', ...patient, writeLimit, endpoint(async (req, res) => {
  const input = reviewInput(req.body || {});
  const review = await Review.findOneAndUpdate({
    _id: req.params.reviewId, patientId: req.user.userId, status: 'PUBLISHED',
  }, { $set: { ...input, editedAt: new Date() }, $inc: { version: 1 } },
  { new: true, runValidators: true }).lean();
  if (!review) fail(404, 'Published review unavailable.');
  await respondWithReview(res, review);
}));

router.delete('/reviews/:reviewId', ...patient, writeLimit, endpoint(async (req, res) => {
  const filter = { _id: req.params.reviewId, patientId: req.user.userId };
  const review = await Review.findOneAndUpdate({ ...filter, status: { $ne: 'DELETED' } }, {
    $set: { status: 'DELETED', deletedAt: new Date(), feedback: '' },
    $unset: { reviewerSnapshot: 1 },
    $inc: { version: 1 },
  }, { new: true }).lean() || await Review.findOne({ ...filter, status: 'DELETED' }).lean();
  if (!review) fail(404, 'Review unavailable.');
  res.json({ ratingSummary: (await ratingSummaries([review.doctorId])).get(review.doctorId) });
}));

router.post('/reviews/:reviewId/report', requireConfiguredJwt, verifyToken, writeLimit, endpoint(async (req, res) => {
  const reason = req.body?.reason;
  if (!['privacy', 'harassment', 'spam', 'other'].includes(reason)) fail(400, 'Choose a report reason.');
  const reviewId = req.params.reviewId;
  const review = await Review.findOne({ _id: reviewId, status: 'PUBLISHED' }).select('publishedAt').lean();
  if (!review) fail(404, 'Published review unavailable.');
  try {
    await Report.updateOne({ reviewId, reporterId: req.user.userId, reviewPublishedAt: review.publishedAt }, { $setOnInsert: { reason } }, {
      upsert: true, runValidators: true,
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
  res.sendStatus(204);
}));

const moderator = [requireConfiguredJwt, verifyToken, requireRole('admin')];
router.get('/reviews/moderation', ...moderator, endpoint(async (req, res) => {
  const hospitals = await Hospital.find({ adminId: req.user.userId }).select('_id').lean();
  const data = await Report.aggregate([
    { $sort: { createdAt: -1 } },
    { $lookup: { from: Review.collection.name, localField: 'reviewId', foreignField: '_id', as: 'review' } },
    { $unwind: '$review' },
    { $match: { 'review.hospitalId': { $in: hospitals.map((hospital) => String(hospital._id)) },
      'review.status': { $ne: 'DELETED' }, $expr: { $eq: ['$reviewPublishedAt', '$review.publishedAt'] } } },
    { $limit: 100 },
    { $project: { _id: 0, reviewId: 1, reason: 1, createdAt: 1, status: '$review.status', feedback: '$review.feedback' } },
  ]);
  res.json({ data });
}));

router.patch('/reviews/:reviewId/moderation', ...moderator, writeLimit, endpoint(async (req, res) => {
  const action = req.body?.action;
  if (!['hide', 'restore'].includes(action)) fail(400, 'Choose hide or restore.');
  const reviewId = req.params.reviewId;
  const review = await Review.findById(reviewId).select('hospitalId publishedAt').lean();
  const actorId = req.user.userId;
  if (!isId(review?.hospitalId) || !await Hospital.exists({ _id: review.hospitalId, adminId: actorId })) {
    fail(404, 'Review unavailable.');
  }
  if (!await Report.exists({ reviewId, reviewPublishedAt: review.publishedAt })) fail(409, 'Only reported reviews can be moderated.');
  const hide = action === 'hide';
  const updated = await Review.findOneAndUpdate({ _id: reviewId, publishedAt: review.publishedAt, status: hide ? 'PUBLISHED' : 'HIDDEN' }, {
    $set: { status: hide ? 'HIDDEN' : 'PUBLISHED' },
    $inc: { version: 1 },
    $push: { moderation: { actorId, action, at: new Date() } },
  });
  if (!updated) fail(409, 'Review status has changed. Refresh and try again.');
  res.sendStatus(204);
}));

module.exports = router;
