const mongoose = require('mongoose');
const bcrypt = require('bcrypt');

const SALT_ROUNDS = 12;

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },
    publicDisplayName: {
      type: String,
      trim: true,
      maxlength: [100, 'Public display name cannot exceed 100 characters'],
      default: '',
    },
    avatarUrl: {
      type: String,
      trim: true,
      default: '',
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [8, 'Password must be at least 8 characters'],
      select: false, 
    },
    googleId: {
      type: String,
    },
    role: {
      type: String,
      enum: {
        values: ['patient', 'doctor', 'admin'],
        message: 'Role must be patient, doctor, or admin',
      },
      required: [true, 'Role is required'],
    },
    authProvider: {
      type: String,
      enum: {
        values: ['local', 'google', 'both'],
        message: 'Auth provider must be local, google, or both',
      },
      default: 'local',
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    isEmailVerified: {
      type: Boolean,
      default: false,
    },
    emailVerifiedAt: {
      type: Date,
      default: null,
    },
    phoneNumber: {
      type: String,
      trim: true,
      default: null,
    },
    isPhoneVerified: {
      type: Boolean,
      default: false,
    },
    phoneVerifiedAt: {
      type: Date,
      default: null,
    },
    dateOfBirth: {
      type: Date,
      default: null,
    },
    gender: {
      type: String,
      enum: ['male', 'female', 'other', 'prefer_not_to_say', null],
      default: null,
    },
    timezone: {
      type: String,
      trim: true,
      default: () => process.env.DEFAULT_TIMEZONE || 'Asia/Kolkata',
    },
    preferredLocation: {
      cityId: { type: String, trim: true, default: null },
      city: { type: String, trim: true, default: null },
      stateCode: { type: String, trim: true, uppercase: true, default: null },
      state: { type: String, trim: true, default: null },
    },
    medicalProfile: {
      bloodGroup: {
        type: String,
        enum: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', '', null],
        default: null,
      },
      allergies: {
        type: [String],
        default: [],
      },
      conditions: {
        type: [String],
        default: [],
      },
      emergencyContact: {
        name: { type: String, trim: true, maxlength: 100, default: '' },
        phoneNumber: { type: String, trim: true, maxlength: 20, default: '' },
      },
    },
    avatar: {
      provider: {
        type: String,
        enum: ['gridfs', 'external', null],
        default: null,
      },
      fileId: {
        type: String,
        default: null,
      },
      mimeType: {
        type: String,
        default: null,
      },
      fileSize: {
        type: Number,
        default: null,
      },
      updatedAt: {
        type: Date,
        default: null,
      },
    },
    refreshTokens: [
      {
        token: { type: String, required: true },
        createdAt: { type: Date, default: Date.now },
      },
    ],
  },
  {
    timestamps: true,
  }
);

// ── Indexes ────────────────────────────────────────────────
userSchema.index(
  { googleId: 1 },
  { unique: true, partialFilterExpression: { googleId: { $type: 'string' } } }
);

// ── Pre-save hook: hash password when modified ─────────────
userSchema.pre('save', async function (next) {
  if (!this.isModified('password') || this.$locals?.passwordAlreadyHashed) return next();

  try {
    const salt = await bcrypt.genSalt(SALT_ROUNDS);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error) {
    next(error);
  }
});

// ── Instance method: compare candidate password ────────────
userSchema.methods.comparePassword = async function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

const User = mongoose.model('User', userSchema);

module.exports = User;
