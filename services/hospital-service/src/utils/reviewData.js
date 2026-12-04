const DoctorReview = require('../models/DoctorReview');

const isId = (value) => typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);

function reviewInput({ rating, feedback = '' } = {}) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw Object.assign(new Error('Choose a whole-star rating from 1 to 5.'), { status: 400 });
  }
  if (typeof feedback !== 'string' || feedback.length > 1000) {
    throw Object.assign(new Error('Feedback must be 1000 characters or fewer.'), { status: 400 });
  }
  if (/(?:https?:\/\/|www\.|\b[^\s@]+@[^\s@]+\.[a-z]{2,}\b|(?:\d[\s().+-]*){10,})/i.test(feedback)) {
    throw Object.assign(new Error('Remove links and personal contact information before publishing.'), { status: 400 });
  }
  return { rating, feedback: feedback.trim() };
}

function publicReview(review) {
  return {
    id: String(review._id), rating: review.rating, feedback: review.feedback,
    reviewer: {
      displayName: review.reviewerSnapshot.displayName,
      avatarUrl: review.reviewerSnapshot.avatarUrl || null,
    },
    publishedAt: review.publishedAt, editedAt: review.editedAt || null, isVerifiedAppointment: true,
  };
}

function emptyRatingSummary() {
  return {
    averageRating: null, totalReviews: 0, ratingSum: 0,
    ratingDistribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  };
}

// Published reviews are the source of truth. Running this again reconciles every summary.
async function ratingSummaries(doctorIds) {
  if (!doctorIds.length) return new Map();
  const counts = await DoctorReview.aggregate([
    { $match: { doctorId: { $in: doctorIds }, status: 'PUBLISHED' } },
    { $group: { _id: { doctorId: '$doctorId', rating: '$rating' }, count: { $sum: 1 } } },
  ]);
  const summaries = new Map(doctorIds.map((id) => [id, emptyRatingSummary()]));
  for (const { _id: { doctorId, rating }, count } of counts) {
    const summary = summaries.get(doctorId);
    summary.ratingDistribution[rating] = count;
    summary.totalReviews += count;
    summary.ratingSum += rating * count;
    summary.averageRating = summary.ratingSum / summary.totalReviews;
  }
  return summaries;
}

async function addHospitalRatings(hospitals) {
  const ids = [...new Set(hospitals.flatMap((hospital) => hospital.doctors.map((doctor) => doctor.doctorId)))];
  const summaries = await ratingSummaries(ids);
  for (const hospital of hospitals) {
    for (const doctor of hospital.doctors) doctor.ratingSummary = summaries.get(doctor.doctorId);
  }
  return hospitals;
}

module.exports = { isId, reviewInput, publicReview, ratingSummaries, addHospitalRatings };
