const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  reviewId: { type: mongoose.Schema.Types.ObjectId, required: true },
  reporterId: { type: String, required: true },
  reviewPublishedAt: { type: Date, required: true },
  reason: { type: String, enum: ['privacy', 'harassment', 'spam', 'other'], required: true },
}, { timestamps: true });

schema.index({ reviewId: 1, reviewPublishedAt: 1, reporterId: 1 }, { unique: true });

module.exports = mongoose.model('ReviewReport', schema);
