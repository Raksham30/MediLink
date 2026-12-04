const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  appointmentId: { type: String, required: true, unique: true },
  doctorId: { type: String, required: true },
  hospitalId: { type: String, required: true },
  patientId: { type: String, required: true },
  rating: { type: Number, required: true, min: 1, max: 5, validate: Number.isInteger },
  feedback: { type: String, default: '', maxlength: 1000 },
  reviewerSnapshot: { displayName: String, avatarUrl: String },
  status: { type: String, enum: ['PUBLISHED', 'HIDDEN', 'DELETED'], required: true },
  version: { type: Number, default: 1 },
  publicConsentAt: Date,
  publishedAt: Date,
  editedAt: Date,
  deletedAt: Date,
  moderation: [{ actorId: String, action: String, at: Date }],
}, { timestamps: true });

schema.index({ doctorId: 1, status: 1, createdAt: -1 });
schema.index({ doctorId: 1, status: 1, publishedAt: -1, _id: -1 });
schema.index({ doctorId: 1, status: 1, rating: 1 });
schema.index({ patientId: 1, createdAt: -1 });

module.exports = mongoose.model('DoctorReview', schema);
