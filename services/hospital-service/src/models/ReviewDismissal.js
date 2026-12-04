const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  appointmentId: { type: String, required: true, unique: true },
  patientId: { type: String, required: true, index: true },
  dismissedUntil: { type: Date, required: true, expires: 0 },
});

module.exports = mongoose.model('ReviewDismissal', schema);
