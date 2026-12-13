const emailService = require('../services/emailService');
const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const VerificationChallenge = require('../models/VerificationChallenge');
const { AppError } = require('../middleware/errorHandler');
const { normalizePhoneToE164, maskPhone } = require('../utils/phoneUtils');
const { processAvatarImage } = require('../utils/avatarImage');
const {
  uploadAvatarFile,
  getAvatarMetadata,
  getAvatarStream,
  deleteAvatarFile,
} = require('../storage/avatarGridfsStorage');
const { getOtpConfig, getEmailVerificationConfig, getPhoneVerificationMode } = require('../utils/runtimeConfig');
const { calculatePatientCompleteness } = require('../utils/profileCompleteness');

const hashChallengeCode = (userId, channel, target, code) => {
  const secret = process.env.JWT_SECRET || 'medilink_challenge_secret';
  return crypto
    .createHmac('sha256', secret)
    .update(`${String(userId)}:${channel}:${target}:${String(code)}`)
    .digest('hex');
};

const sanitizeUserProfile = (user) => {
  const isEmailVerified = Boolean(user.isEmailVerified || user.isVerified);
  const profile = {
    id: user._id.toString(),
    name: user.name,
    publicDisplayName: user.publicDisplayName || '',
    email: user.email,
    role: user.role,
    authProvider: user.authProvider,
    isEmailVerified,
    isVerified: isEmailVerified,
    emailVerifiedAt: user.emailVerifiedAt || null,
    phoneNumber: user.phoneNumber || null,
    phoneVerificationMode: getPhoneVerificationMode(),
    isPhoneVerified: Boolean(user.isPhoneVerified),
    phoneVerifiedAt: user.phoneVerifiedAt || null,
    dateOfBirth: user.dateOfBirth || null,
    gender: user.gender || null,
    timezone: user.timezone || process.env.DEFAULT_TIMEZONE || 'Asia/Kolkata',
    preferredLocation: {
      cityId: user.preferredLocation?.cityId || null,
      city: user.preferredLocation?.city || null,
      stateCode: user.preferredLocation?.stateCode || null,
      state: user.preferredLocation?.state || null,
    },
    avatarUrl: user.avatarUrl || '',
    hasAvatar: Boolean(user.avatar?.fileId || user.avatarUrl),
    completeness: calculatePatientCompleteness(user),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };

  if (user.role === 'patient') {
    profile.medicalProfile = {
      bloodGroup: user.medicalProfile?.bloodGroup || null,
      allergies: Array.isArray(user.medicalProfile?.allergies) ? user.medicalProfile.allergies : [],
      conditions: Array.isArray(user.medicalProfile?.conditions) ? user.medicalProfile.conditions : [],
      emergencyContact: {
        name: user.medicalProfile?.emergencyContact?.name || '',
        phoneNumber: user.medicalProfile?.emergencyContact?.phoneNumber || '',
      },
    };
  }

  return profile;
};

const safeDeleteUnusedAvatar = async (oldFileId, currentUserId) => {
  if (!oldFileId) return;
  const refCount = await User.countDocuments({
    'avatar.fileId': oldFileId,
    _id: { $ne: currentUserId },
  });
  if (refCount === 0) {
    await deleteAvatarFile(oldFileId);
  }
};

const getMyProfile = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.userId);
    if (!user) {
      return next(new AppError('User not found.', 404));
    }

    return res.status(200).json({
      success: true,
      data: { user: sanitizeUserProfile(user) },
    });
  } catch (error) {
    return next(error);
  }
};

const PROTECTED_FIELDS = [
  'role',
  'isVerified',
  'isEmailVerified',
  'isPhoneVerified',
  'emailVerifiedAt',
  'phoneVerifiedAt',
  'googleId',
  'authProvider',
  'refreshTokens',
  'avatar',
  'completeness',
];

const updateMyProfile = async (req, res, next) => {
  try {
    const body = req.body || {};

    for (const field of PROTECTED_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(body, field)) {
        return next(new AppError(`Cannot modify protected field "${field}" directly.`, 400));
      }
    }

    const user = await User.findById(req.user.userId);
    if (!user) {
      return next(new AppError('User not found.', 404));
    }

    if (typeof body.name === 'string') {
      const trimmed = body.name.trim();
      if (!trimmed || trimmed.length > 100) {
        return next(new AppError('Name must be between 1 and 100 characters.', 400));
      }
      user.name = trimmed;
    }

    if (typeof body.publicDisplayName === 'string') {
      const trimmedDisplay = body.publicDisplayName.trim();
      if (trimmedDisplay.length > 100) {
        return next(new AppError('Public display name cannot exceed 100 characters.', 400));
      }
      user.publicDisplayName = trimmedDisplay;
    }

    if (typeof body.email === 'string') {
      const normalizedEmail = body.email.trim().toLowerCase();
      if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        return next(new AppError('Please provide a valid email address.', 400));
      }
      if (normalizedEmail !== user.email) {
        const duplicate = await User.findOne({ email: normalizedEmail, _id: { $ne: user._id } });
        if (duplicate) {
          return next(new AppError('An account with this email already exists.', 409));
        }
        user.email = normalizedEmail;
        user.isEmailVerified = false;
        user.isVerified = false;
        user.emailVerifiedAt = null;
      }
    }

    if (Object.prototype.hasOwnProperty.call(body, 'phoneNumber')) {
      if (body.phoneNumber === null || body.phoneNumber === '') {
        user.phoneNumber = null;
        user.isPhoneVerified = false;
        user.phoneVerifiedAt = null;
      } else {
        const normalizedPhone = normalizePhoneToE164(String(body.phoneNumber));
        if (!normalizedPhone) {
          return next(
            new AppError(
              'Invalid phone number. Provide a valid E.164 number (e.g. +919876543210).',
              400
            )
          );
        }
        if (normalizedPhone !== user.phoneNumber) {
          user.phoneNumber = normalizedPhone;
          user.isPhoneVerified = false;
          user.phoneVerifiedAt = null;
        }
      }
    }

    if (Object.prototype.hasOwnProperty.call(body, 'dateOfBirth')) {
      if (!body.dateOfBirth) {
        user.dateOfBirth = null;
      } else {
        const dob = new Date(body.dateOfBirth);
        if (Number.isNaN(dob.getTime()) || dob > new Date()) {
          return next(new AppError('Date of birth must be a valid date in the past.', 400));
        }
        user.dateOfBirth = dob;
      }
    }

    if (Object.prototype.hasOwnProperty.call(body, 'gender')) {
      const allowedGenders = ['male', 'female', 'other', 'prefer_not_to_say', null, ''];
      if (!allowedGenders.includes(body.gender)) {
        return next(new AppError('Invalid gender selection.', 400));
      }
      user.gender = body.gender || null;
    }

    if (typeof body.timezone === 'string' && body.timezone.trim()) {
      user.timezone = body.timezone.trim().slice(0, 64);
    }

    if (body.preferredLocation && typeof body.preferredLocation === 'object') {
      if (
        Object.prototype.hasOwnProperty.call(body.preferredLocation, 'lat') ||
        Object.prototype.hasOwnProperty.call(body.preferredLocation, 'lng') ||
        Object.prototype.hasOwnProperty.call(body.preferredLocation, 'coordinates')
      ) {
        return next(new AppError('Coordinates cannot be stored in user preferences.', 400));
      }
      user.preferredLocation = {
        cityId: body.preferredLocation.cityId ? String(body.preferredLocation.cityId).trim().slice(0, 64) : null,
        city: body.preferredLocation.city ? String(body.preferredLocation.city).trim().slice(0, 100) : null,
        stateCode: body.preferredLocation.stateCode ? String(body.preferredLocation.stateCode).trim().toUpperCase().slice(0, 10) : null,
        state: body.preferredLocation.state ? String(body.preferredLocation.state).trim().slice(0, 100) : null,
      };
    }

    if (body.medicalProfile && typeof body.medicalProfile === 'object') {
      if (user.role !== 'patient') {
        return next(new AppError('Medical profile is only available for patient accounts.', 403));
      }
      const mp = body.medicalProfile;
      const nextMedicalProfile = {
        bloodGroup: user.medicalProfile?.bloodGroup || null,
        allergies: Array.isArray(user.medicalProfile?.allergies) ? user.medicalProfile.allergies : [],
        conditions: Array.isArray(user.medicalProfile?.conditions) ? user.medicalProfile.conditions : [],
        emergencyContact: {
          name: user.medicalProfile?.emergencyContact?.name || '',
          phoneNumber: user.medicalProfile?.emergencyContact?.phoneNumber || '',
        },
      };

      if (Object.prototype.hasOwnProperty.call(mp, 'bloodGroup')) {
        const validBlood = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', '', null];
        if (!validBlood.includes(mp.bloodGroup)) {
          return next(new AppError('Invalid blood group.', 400));
        }
        nextMedicalProfile.bloodGroup = mp.bloodGroup || null;
      }

      if (Array.isArray(mp.allergies)) {
        nextMedicalProfile.allergies = mp.allergies
          .map((item) => String(item || '').trim())
          .filter(Boolean)
          .slice(0, 20);
      }

      if (Array.isArray(mp.conditions)) {
        nextMedicalProfile.conditions = mp.conditions
          .map((item) => String(item || '').trim())
          .filter(Boolean)
          .slice(0, 20);
      }

      if (mp.emergencyContact && typeof mp.emergencyContact === 'object') {
        if (typeof mp.emergencyContact.name === 'string') {
          nextMedicalProfile.emergencyContact.name = mp.emergencyContact.name.trim().slice(0, 100);
        }
        if (Object.prototype.hasOwnProperty.call(mp.emergencyContact, 'phoneNumber')) {
          const rawEcPhone = mp.emergencyContact.phoneNumber;
          if (!rawEcPhone) {
            nextMedicalProfile.emergencyContact.phoneNumber = '';
          } else {
            const normalizedEcPhone = normalizePhoneToE164(String(rawEcPhone));
            if (!normalizedEcPhone) {
              return next(new AppError('Emergency contact phone must be a valid E.164 phone number.', 400));
            }
            nextMedicalProfile.emergencyContact.phoneNumber = normalizedEcPhone;
          }
        }
      }

      user.medicalProfile = nextMedicalProfile;
    }

    await user.save();

    return res.status(200).json({
      success: true,
      message: 'Profile updated successfully.',
      data: { user: sanitizeUserProfile(user) },
    });
  } catch (error) {
    return next(error);
  }
};

const uploadMyAvatar = async (req, res, next) => {
  try {
    if (!req.file) {
      return next(new AppError('Profile image file is required.', 400));
    }

    const user = await User.findById(req.user.userId);
    if (!user) {
      return next(new AppError('User not found.', 404));
    }

    let processed;
    try {
      processed = await processAvatarImage({
        buffer: req.file.buffer,
        mimetype: req.file.mimetype,
      });
    } catch (imgErr) {
      return next(new AppError(imgErr.message || 'Invalid profile image.', imgErr.statusCode || 400));
    }

    const oldFileId = user.avatar?.fileId || null;
    const filename = `avatar_${user._id.toString()}_${Date.now()}.webp`;

    const stored = await uploadAvatarFile({
      buffer: processed.buffer,
      filename,
      contentType: processed.mimeType,
      metadata: {
        userId: user._id.toString(),
        width: processed.width,
        height: processed.height,
      },
    });

    const versionTs = Date.now();
    user.avatar = {
      provider: 'gridfs',
      fileId: stored.fileId,
      mimeType: processed.mimeType,
      fileSize: processed.fileSize,
      updatedAt: new Date(),
    };
    user.avatarUrl =
      user.role === 'doctor'
        ? `/api/users/public/${user._id.toString()}/avatar?v=${versionTs}`
        : `/api/users/me/avatar?v=${versionTs}`;

    await user.save();

    if (oldFileId && oldFileId !== stored.fileId) {
      await safeDeleteUnusedAvatar(oldFileId, user._id);
    }

    return res.status(200).json({
      success: true,
      message: 'Profile photo updated successfully.',
      data: {
        avatarUrl: user.avatarUrl,
        user: sanitizeUserProfile(user),
      },
    });
  } catch (error) {
    return next(error);
  }
};

const deleteMyAvatar = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.userId);
    if (!user) {
      return next(new AppError('User not found.', 404));
    }

    const oldFileId = user.avatar?.fileId || null;
    user.avatar = {
      provider: null,
      fileId: null,
      mimeType: null,
      fileSize: null,
      updatedAt: null,
    };
    user.avatarUrl = '';
    await user.save();

    if (oldFileId) {
      await safeDeleteUnusedAvatar(oldFileId, user._id);
    }

    return res.status(200).json({
      success: true,
      message: 'Profile photo removed.',
      data: { user: sanitizeUserProfile(user) },
    });
  } catch (error) {
    return next(error);
  }
};

const streamAvatarForUser = async (user, res, next) => {
  if (!user || !user.avatar?.fileId) {
    return next(new AppError('Profile photo not found.', 404));
  }

  const meta = await getAvatarMetadata(user.avatar.fileId);
  if (!meta) {
    return next(new AppError('Profile photo file missing.', 404));
  }

  res.setHeader('Content-Type', user.avatar.mimeType || meta.contentType || 'image/webp');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=300');
  const stream = getAvatarStream(user.avatar.fileId);
  stream.on('error', (err) => next(err));
  return stream.pipe(res);
};

const getMyAvatar = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.userId);
    return await streamAvatarForUser(user, res, next);
  } catch (error) {
    return next(error);
  }
};

const getPublicDoctorAvatar = async (req, res, next) => {
  try {
    const { userId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return next(new AppError('Doctor not found.', 404));
    }

    const user = await User.findById(userId);
    if (!user || user.role !== 'doctor') {
      return next(new AppError('Doctor profile photo not found.', 404));
    }

    return await streamAvatarForUser(user, res, next);
  } catch (error) {
    return next(error);
  }
};

const requestPhoneVerification = async (req, res, next) => {
  try {
    const mode = getPhoneVerificationMode();
    if (mode === 'disabled') return next(new AppError('Phone verification is disabled in demo mode.', 403));
    const user = await User.findById(req.user.userId);
    if (!user) {
      return next(new AppError('User not found.', 404));
    }

    let targetPhone = user.phoneNumber;
    if (req.body && Object.prototype.hasOwnProperty.call(req.body, 'phoneNumber') && req.body.phoneNumber) {
      const normalized = normalizePhoneToE164(String(req.body.phoneNumber));
      if (!normalized) {
        return next(
          new AppError('Invalid phone number. Provide a valid E.164 phone number (e.g. +919876543210).', 400)
        );
      }
      if (normalized !== user.phoneNumber) {
        user.phoneNumber = normalized;
        user.isPhoneVerified = false;
        user.phoneVerifiedAt = null;
        await user.save();
      }
      targetPhone = normalized;
    }

    if (!targetPhone) {
      return next(new AppError('Add a phone number before requesting OTP verification.', 400));
    }

    const cfg = getOtpConfig();
    const now = new Date();

    const latest = await VerificationChallenge.findOne({
      userId: user._id,
      channel: 'phone',
      target: targetPhone,
      consumedAt: null,
    }).sort({ createdAt: -1 });

    if (latest && latest.resendAvailableAt > now) {
      const retryAfterSeconds = Math.ceil((latest.resendAvailableAt.getTime() - now.getTime()) / 1000);
      return res.status(429).json({
        success: false,
        code: 429,
        message: `Please wait ${retryAfterSeconds}s before requesting another OTP.`,
        data: { retryAfterSeconds },
      });
    }

    const otpCode = String(crypto.randomInt(100000, 1000000));
    const expiresAt = new Date(now.getTime() + cfg.expiryMinutes * 60 * 1000);
    const resendAvailableAt = new Date(now.getTime() + cfg.resendCooldownSeconds * 1000);

    await VerificationChallenge.create({
      userId: user._id,
      channel: 'phone',
      target: targetPhone,
      // Separate mock and live hashes, including legacy codes with unknown provenance.
      codeHash: hashChallengeCode(user._id, `phone:${mode}`, targetPhone, otpCode),
      expiresAt,
      maxAttempts: cfg.maxAttempts,
      resendAvailableAt,
    });

    const isMockDev = mode === 'simulated';

    return res.status(200).json({
      success: true,
      message: isMockDev ? 'Simulated code only. No SMS sent.' : `OTP sent to ${maskPhone(targetPhone)}.`,
      data: {
        phoneNumber: targetPhone,
        maskedPhone: maskPhone(targetPhone),
        expiresAt,
        resendCooldownSeconds: cfg.resendCooldownSeconds,
        ...(isMockDev ? { devOtp: otpCode } : {}),
      },
    });
  } catch (error) {
    return next(error);
  }
};

const verifyPhoneOtp = async (req, res, next) => {
  try {
    const mode = getPhoneVerificationMode();
    if (mode === 'disabled') return next(new AppError('Phone verification is disabled in demo mode.', 403));
    const rawCode = req.body?.code ?? req.body?.otp;
    const code = typeof rawCode === 'string' || typeof rawCode === 'number' ? String(rawCode).trim() : '';

    if (!/^\d{6}$/.test(code)) {
      return next(new AppError('Please enter the 6-digit verification code.', 400));
    }

    const user = await User.findById(req.user.userId);
    if (!user) {
      return next(new AppError('User not found.', 404));
    }

    if (!user.phoneNumber) {
      return next(new AppError('No phone number on file to verify.', 400));
    }

    const challenge = await VerificationChallenge.findOne({
      userId: user._id,
      channel: 'phone',
      target: user.phoneNumber,
    }).sort({ createdAt: -1 });

    if (!challenge) {
      return next(new AppError('No OTP request found. Please request a new code.', 400));
    }

    if (challenge.consumedAt) {
      return next(new AppError('This verification code has already been used. Request a new code.', 400));
    }

    if (challenge.expiresAt <= new Date()) {
      return next(new AppError('Verification code has expired. Please request a new code.', 400));
    }

    if (challenge.attempts >= challenge.maxAttempts) {
      return next(new AppError('Maximum OTP attempts exceeded. Please request a new code.', 429));
    }

    const providedHash = hashChallengeCode(user._id, `phone:${mode}`, user.phoneNumber, code);
    const bufA = Buffer.from(providedHash, 'hex');
    const bufB = Buffer.from(challenge.codeHash, 'hex');

    if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
      challenge.attempts += 1;
      await challenge.save();
      const remaining = Math.max(0, challenge.maxAttempts - challenge.attempts);
      return next(
        new AppError(
          remaining > 0
            ? `Invalid OTP code. ${remaining} attempt(s) remaining.`
            : 'Invalid OTP code. Maximum attempts exceeded; request a new code.',
          400
        )
      );
    }

    challenge.consumedAt = new Date();
    await challenge.save();

    if (mode === 'simulated') {
      return res.status(200).json({
        success: true,
        message: 'Simulation complete. Phone ownership was not verified.',
        data: { simulated: true, user: sanitizeUserProfile(user) },
      });
    }

    user.isPhoneVerified = true;
    user.phoneVerifiedAt = new Date();
    await user.save();

    return res.status(200).json({
      success: true,
      message: 'Phone number verified successfully.',
      data: { user: sanitizeUserProfile(user) },
    });
  } catch (error) {
    return next(error);
  }
};

const requestEmailVerification = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.userId);
    if (!user) {
      return next(new AppError('User not found.', 404));
    }

    if (user.isEmailVerified || user.isVerified) {
      return res.status(200).json({
        success: true,
        message: 'Email is already verified.',
        data: { user: sanitizeUserProfile(user) },
      });
    }

    const cfg = getEmailVerificationConfig();
    const now = new Date();

    const latest = await VerificationChallenge.findOne({
      userId: user._id,
      channel: 'email',
      target: user.email,
      invalidatedAt: null,
      consumedAt: null,
    }).sort({ createdAt: -1 });

    if (latest && latest.resendAvailableAt > now) {
      const retryAfterSeconds = Math.ceil((latest.resendAvailableAt.getTime() - now.getTime()) / 1000);
      return res.status(429).json({
        success: false,
        code: 429,
        message: `Please wait ${retryAfterSeconds}s before requesting another verification email.`,
        data: { retryAfterSeconds },
      });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const expiresAt = new Date(now.getTime() + cfg.expiryMinutes * 60 * 1000);
    const resendAvailableAt = new Date(now.getTime() + cfg.resendCooldownSeconds * 1000);

    const challenge = await VerificationChallenge.create({
      userId: user._id,
      channel: 'email',
      target: user.email,
      codeHash: hashChallengeCode(user._id, 'email', user.email, code),
      expiresAt,
      maxAttempts: 5,
      resendAvailableAt,
    });

    try {
      await emailService.sendLoginOtpEmail({
        to: user.email,
        name: user.name,
        otp: code,
        expiryMinutes: cfg.expiryMinutes,
        subject: 'Verify Your MediLink Email Address',
        introLine: 'please use this code to verify your MediLink email address.',
        securityLine: 'If you did not request this code, you can ignore this email.',
      });
    } catch (error) {
      challenge.invalidatedAt = new Date();
      await challenge.save();
      throw error;
    }

    return res.status(200).json({
      success: true,
      message: `Verification code sent to ${user.email}.`,
      data: {
        email: user.email,
        expiresAt,
        resendCooldownSeconds: cfg.resendCooldownSeconds,
      },
    });
  } catch (error) {
    return next(error);
  }
};

const verifyEmailCode = async (req, res, next) => {
  try {
    const rawCode = req.body?.code ?? req.body?.token;
    const code = typeof rawCode === 'string' || typeof rawCode === 'number' ? String(rawCode).trim() : '';

    if (!/^\d{6}$/.test(code)) {
      return next(new AppError('Please enter the 6-digit email verification code.', 400));
    }

    const user = await User.findById(req.user.userId);
    if (!user) {
      return next(new AppError('User not found.', 404));
    }

    const challenge = await VerificationChallenge.findOne({
      userId: user._id,
      channel: 'email',
      target: user.email,
    }).sort({ createdAt: -1 });

    if (!challenge || challenge.invalidatedAt) {
      return next(new AppError('No email verification request found. Please request a new code.', 400));
    }

    if (challenge.consumedAt) {
      return next(new AppError('This email verification code has already been used.', 400));
    }

    if (challenge.expiresAt <= new Date()) {
      return next(new AppError('Email verification code has expired. Please request a new code.', 400));
    }

    if (challenge.attempts >= challenge.maxAttempts) {
      return next(new AppError('Maximum attempts exceeded. Please request a new code.', 429));
    }

    const providedHash = hashChallengeCode(user._id, 'email', user.email, code);
    const bufA = Buffer.from(providedHash, 'hex');
    const bufB = Buffer.from(challenge.codeHash, 'hex');

    if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
      challenge.attempts += 1;
      await challenge.save();
      return next(new AppError('Invalid email verification code.', 400));
    }

    challenge.consumedAt = new Date();
    await challenge.save();

    user.isEmailVerified = true;
    user.isVerified = true;
    user.emailVerifiedAt = new Date();
    await user.save();

    return res.status(200).json({
      success: true,
      message: 'Email verified successfully.',
      data: { user: sanitizeUserProfile(user) },
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  sanitizeUserProfile,
  getMyProfile,
  updateMyProfile,
  uploadMyAvatar,
  deleteMyAvatar,
  getMyAvatar,
  getPublicDoctorAvatar,
  requestPhoneVerification,
  verifyPhoneOtp,
  requestEmailVerification,
  verifyEmailCode,
};
