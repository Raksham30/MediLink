const mongoose = require('mongoose');

const prescriptionItemSchema = new mongoose.Schema(
  {
    medicineName: { type: String, required: true, trim: true, maxlength: 200 },
    strength: { type: String, trim: true, default: '', maxlength: 100 },
    dosage: { type: String, required: true, trim: true, maxlength: 100 },
    frequency: { type: String, required: true, trim: true, maxlength: 100 },
    route: { type: String, trim: true, default: 'Oral', maxlength: 100 },
    duration: { type: String, required: true, trim: true, maxlength: 100 },
    mealTiming: { type: String, trim: true, default: 'After food', maxlength: 100 },
    instructions: { type: String, trim: true, default: '', maxlength: 500 },
  },
  { _id: true }
);

const recommendedTestSchema = new mongoose.Schema(
  {
    testName: { type: String, required: true, trim: true, maxlength: 200 },
    instructions: { type: String, trim: true, default: '', maxlength: 500 },
    notes: { type: String, trim: true, default: '', maxlength: 500 },
  },
  { _id: true }
);

const amendmentSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    amendedBy: { type: String, required: true, trim: true },
    amendedAt: { type: Date, required: true, default: Date.now },
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    previousData: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  { _id: true }
);

const consultationSchema = new mongoose.Schema(
  {
    appointmentId: {
      type: String,
      required: [true, 'Appointment ID is required'],
      trim: true,
    },
    patientId: {
      type: String,
      required: [true, 'Patient ID is required'],
      trim: true,
    },
    doctorId: {
      type: String,
      required: [true, 'Doctor ID is required'],
      trim: true,
    },
    hospitalId: {
      type: String,
      required: [true, 'Hospital ID is required'],
      trim: true,
    },
    categoryId: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: ['DRAFT', 'FINALIZING', 'COMPLETED'],
      default: 'DRAFT',
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
    },
    symptoms: {
      type: String,
      trim: true,
      default: '',
      maxlength: 5000,
    },
    diagnosis: {
      type: String,
      trim: true,
      default: '',
      maxlength: 5000,
    },
    diagnosisStatus: {
      type: String,
      enum: ['PENDING', 'PROVISIONAL', 'CONFIRMED'],
      default: 'PENDING',
    },
    vitals: {
      temperature: { type: Number, default: null },
      temperatureUnit: { type: String, enum: ['C', 'F'], default: 'F' },
      bloodPressureSystolic: { type: Number, default: null },
      bloodPressureDiastolic: { type: Number, default: null },
      heartRate: { type: Number, default: null },
      oxygenSaturation: { type: Number, default: null },
      weight: { type: Number, default: null },
      height: { type: Number, default: null },
    },
    noMedicationPrescribed: {
      type: Boolean,
      default: false,
    },
    prescriptions: {
      type: [prescriptionItemSchema],
      default: [],
    },
    recommendedTests: {
      type: [recommendedTestSchema],
      default: [],
    },
    medicalAdvice: {
      type: String,
      trim: true,
      default: '',
      maxlength: 5000,
    },
    followUp: {
      required: { type: Boolean, default: false },
      revisitDate: { type: String, trim: true, default: null },
      timezone: { type: String, trim: true, default: 'Asia/Kolkata' },
      reason: { type: String, trim: true, default: '', maxlength: 1000 },
      instructions: { type: String, trim: true, default: '', maxlength: 2000 },
      reminderScheduledAt: { type: Date, default: null },
    },
    appointmentSnapshot: {
      doctorName: { type: String, trim: true, default: '' },
      doctorSpecialization: { type: String, trim: true, default: '' },
      doctorRegistrationNumber: { type: String, trim: true, default: '' },
      patientName: { type: String, trim: true, default: '' },
      hospitalName: { type: String, trim: true, default: '' },
      categoryName: { type: String, trim: true, default: '' },
      appointmentStartAt: { type: Date, default: null },
      appointmentEndAt: { type: Date, default: null },
    },
    amendments: {
      type: [amendmentSchema],
      default: [],
    },
    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },
    publishedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
  }
);

// Unique constraint on appointmentId prevents duplicate consultations on concurrent check-in
consultationSchema.index({ appointmentId: 1 }, { unique: true });
consultationSchema.index({ patientId: 1, completedAt: -1 });
consultationSchema.index({ doctorId: 1, status: 1 });
consultationSchema.index({ hospitalId: 1 });
consultationSchema.index({ status: 1, updatedAt: 1 });

const Consultation = mongoose.model('Consultation', consultationSchema);

module.exports = Consultation;
