const crypto = require('crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { validationResult } = require('express-validator');
const User = require('../models/User');
const VerificationChallenge = require('../models/VerificationChallenge');
const PendingRegistration = require('../models/PendingRegistration');
const {
  generateAccessToken,
  generateRefreshToken,
  generateOtpSessionToken,
  verifyOtpSessionToken,
  generateRegistrationToken,
  verifyRegistrationToken,
} = require('../utils/generateTokens');
const { hashToken, hashLoginOtp, verifyLoginOtpHash } = require('../utils/hashUtils');
const { getLoginOtpConfig } = require('../utils/runtimeConfig');
const emailService = require('../services/emailService');
const { AppError } = require('../middleware/errorHandler');

const DEFAULT_DEMO_OTP_BYPASS_EMAILS = ['admin@gmail.com', 'doc@gmail.com', 'user@gmail.com'];

const shouldBypassLoginOtp = (email) => {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized) return false;
  const envList = (process.env.OTP_BYPASS_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const bypassSet = new Set(envList.length > 0 ? envList : DEFAULT_DEMO_OTP_BYPASS_EMAILS);
  return bypassSet.has(normalized);
};

const issueSessionTokens = async (user, res) => {
  const accessToken = generateAccessToken(user._id, user.role);
  const refreshToken = generateRefreshToken(user._id, user.role);

  user.refreshTokens.push({ token: hashToken(refreshToken) });
  await user.save({ validateModifiedOnly: true });

  res.cookie('refreshToken', refreshToken, getRefreshCookieOptions());

  return {
    accessToken,
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
    },
  };
};

const maskEmail = (email) => {
  const str = String(email || '');
  const atIndex = str.indexOf('@');
  if (atIndex <= 1) return str;
  const local = str.slice(0, atIndex);
  const domain = str.slice(atIndex);
  if (local.length <= 2) {
    return `${local[0]}***${domain}`;
  }
  return `${local[0]}${'*'.repeat(Math.min(4, local.length - 2))}${local[local.length - 1]}${domain}`;
};

const issueAndSendLoginOtp = async (user, { sendEmail = emailService.sendLoginOtpEmail } = {}) => {
  const cfg = getLoginOtpConfig();
  const now = new Date();

  // Invalidate any previously issued active login OTPs for this user
  await VerificationChallenge.updateMany(
    {
      userId: user._id,
      channel: 'login_email',
      consumedAt: null,
      invalidatedAt: null,
    },
    { $set: { invalidatedAt: now } }
  );

  const otp = String(crypto.randomInt(100000, 1000000));
  const expiresAt = new Date(now.getTime() + cfg.expiryMinutes * 60 * 1000);
  const resendAvailableAt = new Date(now.getTime() + cfg.resendCooldownSeconds * 1000);

  const challenge = await VerificationChallenge.create({
    userId: user._id,
    channel: 'login_email',
    target: user.email,
    codeHash: hashLoginOtp(otp),
    expiresAt,
    maxAttempts: cfg.maxAttempts,
    resendAvailableAt,
  });

  try {
    await sendEmail({
      to: user.email,
      name: user.name,
      otp,
      expiryMinutes: cfg.expiryMinutes,
    });
  } catch (err) {
    challenge.invalidatedAt = new Date();
    await challenge.save().catch(() => {});
    throw err;
  }

  const otpToken = generateOtpSessionToken(user._id, challenge._id);

  return {
    otpRequired: true,
    otpToken,
    maskedEmail: maskEmail(user.email),
    expiresInSeconds: cfg.expiryMinutes * 60,
    resendCooldownSeconds: cfg.resendCooldownSeconds,
  };
};

// ── Cookie options for the refresh token ────────────────────
const getRefreshCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',        // HTTPS only in prod
  sameSite: process.env.NODE_ENV === 'production' ? 'strict' : 'lax', // lax for localhost dev
  maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days in ms
  path: '/api/auth',               // Only sent to auth routes
});

/**
 * Issue and email a 6-digit OTP for a pending registration before creating the User.
 */
const issueAndSendRegistrationOtp = async (
  { name, email, passwordHash, role },
  { sendEmail = emailService.sendRegistrationOtpEmail } = {}
) => {
  const cfg = getLoginOtpConfig();
  const now = new Date();

  await PendingRegistration.updateMany(
    {
      email,
      consumedAt: null,
      invalidatedAt: null,
    },
    { $set: { invalidatedAt: now } }
  );

  const otp = String(crypto.randomInt(100000, 1000000));
  const expiresAt = new Date(now.getTime() + cfg.expiryMinutes * 60 * 1000);
  const resendAvailableAt = new Date(now.getTime() + cfg.resendCooldownSeconds * 1000);

  const pending = await PendingRegistration.create({
    name,
    email,
    passwordHash,
    role,
    codeHash: hashLoginOtp(otp),
    expiresAt,
    maxAttempts: cfg.maxAttempts,
    resendAvailableAt,
  });

  try {
    await sendEmail({
      to: email,
      name,
      otp,
      expiryMinutes: cfg.expiryMinutes,
    });
  } catch (err) {
    pending.invalidatedAt = new Date();
    await pending.save().catch(() => {});
    throw err;
  }

  const registrationToken = generateRegistrationToken(pending._id, email);

  return {
    otpRequired: true,
    flow: 'register',
    registrationToken,
    maskedEmail: maskEmail(email),
    expiresInSeconds: cfg.expiryMinutes * 60,
    resendCooldownSeconds: cfg.resendCooldownSeconds,
  };
};

/**
 * POST /api/auth/register
 * Step 1: Validate registration fields, check domain MX, hash password,
 * and email a 6-digit verification OTP before creating the account.
 */
const register = async (req, res, next) => {
  try {
    // Check express-validator results
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        code: 400,
        errors: errors.array().map((e) => ({ field: e.path, message: e.msg })),
      });
    }

    const { name, email, password, role } = req.body;

    // Prevent admin self-registration
    if (role === 'admin') {
      return next(
        new AppError('Admin accounts cannot be created via registration.', 403)
      );
    }

    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return next(
        new AppError('An account with this email already exists.', 409)
      );
    }

    // Verify email domain can receive mail (MX records)
    const validDomain = await emailService.hasValidEmailMx(email);
    if (!validDomain) {
      return next(
        new AppError('Please provide a valid email address whose domain can receive emails.', 400)
      );
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const otpPayload = await issueAndSendRegistrationOtp({
      name,
      email,
      passwordHash,
      role,
    });

    res.status(200).json({
      success: true,
      message: 'Verification code sent to your email.',
      data: otpPayload,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/verify-register-otp
 * Step 2: Verify the 6-digit registration OTP, create the verified User,
 * and send the welcome email.
 */
const verifyRegisterOtp = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        code: 400,
        errors: errors.array().map((e) => ({ field: e.path, message: e.msg })),
      });
    }

    const { registrationToken, otp } = req.body;

    let decoded;
    try {
      decoded = verifyRegistrationToken(registrationToken);
    } catch (_err) {
      return next(new AppError('Registration session expired or invalid. Please register again.', 401));
    }

    const pending = await PendingRegistration.findOne({
      _id: decoded.pendingId,
      email: decoded.email,
    });

    if (!pending) {
      return next(new AppError('Registration session not found. Please register again.', 400));
    }

    if (pending.invalidatedAt) {
      return next(
        new AppError('This verification code is no longer valid. Please use the latest code sent to your email.', 400)
      );
    }

    if (pending.consumedAt) {
      return next(new AppError('This registration has already been verified. Please sign in.', 400));
    }

    const now = new Date();
    if (pending.expiresAt <= now) {
      return next(new AppError('Verification code has expired. Please request a new code.', 400));
    }

    if (pending.attempts >= pending.maxAttempts) {
      return next(new AppError('Maximum verification attempts exceeded. Please request a new code.', 429));
    }

    const isMatch = verifyLoginOtpHash(otp, pending.codeHash);
    if (!isMatch) {
      pending.attempts += 1;
      await pending.save();
      const remainingAttempts = Math.max(0, pending.maxAttempts - pending.attempts);
      const statusCode = remainingAttempts === 0 ? 429 : 400;
      const message =
        remainingAttempts > 0
          ? `Incorrect verification code. ${remainingAttempts} attempt(s) remaining.`
          : 'Incorrect verification code. Maximum attempts exceeded; please request a new code.';

      return res.status(statusCode).json({
        success: false,
        code: statusCode,
        message,
        data: { remainingAttempts },
      });
    }

    const consumed = await PendingRegistration.findOneAndUpdate(
      {
        _id: pending._id,
        consumedAt: null,
        invalidatedAt: null,
        expiresAt: { $gt: now },
      },
      { $set: { consumedAt: now } },
      { new: true }
    );

    if (!consumed) {
      return next(
        new AppError('This verification code has already been used or expired. Please request a new code.', 400)
      );
    }

    const existingUser = await User.findOne({ email: pending.email });
    if (existingUser) {
      return next(new AppError('An account with this email already exists. Please sign in.', 409));
    }

    const user = new User({
      name: pending.name,
      email: pending.email,
      password: pending.passwordHash,
      role: pending.role,
      isEmailVerified: true,
      emailVerifiedAt: now,
    });
    user.$locals.passwordAlreadyHashed = true;
    await user.save();

    // Send welcome email ONLY after successful registration verification
    await emailService.sendWelcomeEmail({ to: user.email, name: user.name }).catch((err) => {
      console.error('[register] Welcome email failed after registration:', err.message);
    });

    return res.status(201).json({
      success: true,
      message: 'Registration successful! Please sign in with your credentials.',
      data: {
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/auth/resend-register-otp
 * Resend a fresh 6-digit registration OTP with cooldown enforcement.
 */
const resendRegisterOtp = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        code: 400,
        errors: errors.array().map((e) => ({ field: e.path, message: e.msg })),
      });
    }

    const { registrationToken } = req.body;

    let decoded;
    try {
      decoded = verifyRegistrationToken(registrationToken);
    } catch (_err) {
      return next(new AppError('Registration session expired or invalid. Please register again.', 401));
    }

    const existingUser = await User.findOne({ email: decoded.email });
    if (existingUser) {
      return next(new AppError('An account with this email already exists. Please sign in.', 409));
    }

    const now = new Date();
    const latestActive = await PendingRegistration.findOne({
      email: decoded.email,
      consumedAt: null,
      invalidatedAt: null,
    }).sort({ createdAt: -1 });

    if (!latestActive) {
      return next(new AppError('Registration session not found. Please register again.', 400));
    }

    if (latestActive.resendAvailableAt > now) {
      const retryAfterSeconds = Math.ceil((latestActive.resendAvailableAt.getTime() - now.getTime()) / 1000);
      return res.status(429).json({
        success: false,
        code: 429,
        message: `Please wait ${retryAfterSeconds}s before requesting another verification code.`,
        data: { retryAfterSeconds },
      });
    }

    const otpPayload = await issueAndSendRegistrationOtp({
      name: latestActive.name,
      email: latestActive.email,
      passwordHash: latestActive.passwordHash,
      role: latestActive.role,
    });

    return res.status(200).json({
      success: true,
      message: 'A new verification code has been sent to your email.',
      data: otpPayload,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/auth/login
 * Authenticate with email and password.
 * Returns an access token in the response body and a refresh token as an httpOnly cookie.
 */
const login = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        code: 400,
        errors: errors.array().map((e) => ({ field: e.path, message: e.msg })),
      });
    }

    const { email, password } = req.body;

    // Find user and explicitly select the password field
    const user = await User.findOne({ email }).select('+password');

    // Generic error — don't leak whether the email exists or the password is wrong
    if (!user || !(await user.comparePassword(password))) {
      return next(new AppError('Invalid email or password.', 401));
    }

    // Demo accounts bypass email OTP and sign in directly
    if (shouldBypassLoginOtp(user.email)) {
      const sessionPayload = await issueSessionTokens(user, res);
      return res.status(200).json({
        success: true,
        message: 'Login successful',
        data: sessionPayload,
      });
    }

    // Credentials are valid: issue and email a 6-digit OTP before granting dashboard access
    const otpPayload = await issueAndSendLoginOtp(user);

    res.status(200).json({
      success: true,
      message: 'Verification code sent to your email.',
      data: otpPayload,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/verify-login-otp
 * Verify the 6-digit email OTP and issue access + refresh tokens.
 */
const verifyLoginOtp = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        code: 400,
        errors: errors.array().map((e) => ({ field: e.path, message: e.msg })),
      });
    }

    const { otpToken, otp } = req.body;

    let decoded;
    try {
      decoded = verifyOtpSessionToken(otpToken);
    } catch (_err) {
      return next(new AppError('Verification session expired or invalid. Please sign in again.', 401));
    }

    const challenge = await VerificationChallenge.findOne({
      _id: decoded.challengeId,
      userId: decoded.userId,
      channel: 'login_email',
    });

    if (!challenge) {
      return next(new AppError('Verification session not found. Please sign in again.', 400));
    }

    if (challenge.invalidatedAt) {
      return next(
        new AppError('This verification code is no longer valid. Please use the latest code sent to your email.', 400)
      );
    }

    if (challenge.consumedAt) {
      return next(new AppError('This verification code has already been used. Please sign in again.', 400));
    }

    const now = new Date();
    if (challenge.expiresAt <= now) {
      return next(new AppError('Verification code has expired. Please request a new code.', 400));
    }

    if (challenge.attempts >= challenge.maxAttempts) {
      return next(new AppError('Maximum verification attempts exceeded. Please request a new code.', 429));
    }

    const isMatch = verifyLoginOtpHash(otp, challenge.codeHash);
    if (!isMatch) {
      challenge.attempts += 1;
      await challenge.save();
      const remainingAttempts = Math.max(0, challenge.maxAttempts - challenge.attempts);
      const statusCode = remainingAttempts === 0 ? 429 : 400;
      const message =
        remainingAttempts > 0
          ? `Incorrect verification code. ${remainingAttempts} attempt(s) remaining.`
          : 'Incorrect verification code. Maximum attempts exceeded; please request a new code.';

      return res.status(statusCode).json({
        success: false,
        code: statusCode,
        message,
        data: { remainingAttempts },
      });
    }

    // Atomically consume the challenge so an OTP can never be reused concurrently
    const consumed = await VerificationChallenge.findOneAndUpdate(
      {
        _id: challenge._id,
        consumedAt: null,
        invalidatedAt: null,
        expiresAt: { $gt: now },
      },
      { $set: { consumedAt: now } },
      { new: true }
    );

    if (!consumed) {
      return next(
        new AppError('This verification code has already been used or expired. Please request a new code.', 400)
      );
    }

    const user = await User.findById(decoded.userId);
    if (!user) {
      return next(new AppError('User not found.', 404));
    }

    if (!user.isEmailVerified) {
      user.isEmailVerified = true;
      user.emailVerifiedAt = user.emailVerifiedAt || now;
    }

    const sessionPayload = await issueSessionTokens(user, res);

    return res.status(200).json({
      success: true,
      message: 'Login verification successful',
      data: sessionPayload,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/auth/resend-login-otp
 * Invalidate prior OTPs, enforce cooldown, and email a fresh 6-digit OTP.
 */
const resendLoginOtp = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        code: 400,
        errors: errors.array().map((e) => ({ field: e.path, message: e.msg })),
      });
    }

    const { otpToken } = req.body;

    let decoded;
    try {
      decoded = verifyOtpSessionToken(otpToken);
    } catch (_err) {
      return next(new AppError('Verification session expired or invalid. Please sign in again.', 401));
    }

    const user = await User.findById(decoded.userId);
    if (!user) {
      return next(new AppError('User not found.', 404));
    }

    const now = new Date();
    const latestActive = await VerificationChallenge.findOne({
      userId: user._id,
      channel: 'login_email',
      consumedAt: null,
      invalidatedAt: null,
    }).sort({ createdAt: -1 });

    if (latestActive && latestActive.resendAvailableAt > now) {
      const retryAfterSeconds = Math.ceil((latestActive.resendAvailableAt.getTime() - now.getTime()) / 1000);
      return res.status(429).json({
        success: false,
        code: 429,
        message: `Please wait ${retryAfterSeconds}s before requesting another verification code.`,
        data: { retryAfterSeconds },
      });
    }

    const otpPayload = await issueAndSendLoginOtp(user);

    return res.status(200).json({
      success: true,
      message: 'A new verification code has been sent to your email.',
      data: otpPayload,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/auth/refresh
 * Exchange a valid refresh token (from httpOnly cookie) for a new access token.
 *
 * Implements rotate-and-invalidate:
 *   1. The old refresh token is removed from the DB.
 *   2. A new refresh token is generated, hashed, and stored.
 *   3. The new refresh token is set as a cookie.
 *
 * Replay detection: if the presented token is not found in the DB (i.e. it was
 * already used), ALL refresh tokens for that user are revoked.
 */
const refresh = async (req, res, next) => {
  try {
    const { refreshToken } = req.cookies;

    if (!refreshToken) {
      return next(new AppError('Refresh token not provided.', 401));
    }

    // Verify the refresh token JWT signature and expiry
    let decoded;
    try {
      decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
    } catch (err) {
      return next(new AppError('Invalid or expired refresh token.', 401));
    }

    const user = await User.findById(decoded.userId);
    if (!user) {
      return next(new AppError('User not found.', 401));
    }

    // Look for the hashed version of the presented token
    const hashedToken = hashToken(refreshToken);
    const tokenIndex = user.refreshTokens.findIndex(
      (rt) => rt.token === hashedToken
    );

    if (tokenIndex === -1) {
      // ── Replay attack detected ─────────────────────────
      // The token was valid (signature OK) but not in the DB,
      // meaning it was already consumed. Revoke ALL sessions.
      user.refreshTokens = [];
      await user.save({ validateModifiedOnly: true });
      return next(
        new AppError(
          'Refresh token reuse detected. All sessions have been revoked for security.',
          401
        )
      );
    }

    // ── Rotate: remove old token, issue new one ──────────
    user.refreshTokens.splice(tokenIndex, 1);

    const newAccessToken = generateAccessToken(user._id, user.role);
    const newRefreshToken = generateRefreshToken(user._id, user.role);

    user.refreshTokens.push({ token: hashToken(newRefreshToken) });
    await user.save({ validateModifiedOnly: true });

    // Set the new refresh token cookie
    res.cookie('refreshToken', newRefreshToken, getRefreshCookieOptions());

    res.status(200).json({
      success: true,
      message: 'Token refreshed successfully',
      data: {
        accessToken: newAccessToken,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/logout
 * Revoke the current device's refresh token and clear the cookie.
 */
const logout = async (req, res, next) => {
  try {
    const { refreshToken } = req.cookies;

    if (refreshToken) {
      const hashedToken = hashToken(refreshToken);

      // Attempt to verify and remove the token from the DB
      try {
        const decoded = jwt.verify(
          refreshToken,
          process.env.JWT_REFRESH_SECRET
        );
        await User.findByIdAndUpdate(decoded.userId, {
          $pull: { refreshTokens: { token: hashedToken } },
        });
      } catch (_err) {
        // Token may be expired or invalid — that's fine, still clear the cookie
      }
    }

    // Clear the cookie regardless
    res.clearCookie('refreshToken', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'strict' : 'lax',
      path: '/api/auth',
    });

    res.status(200).json({
      success: true,
      message: 'Logged out successfully',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/auth/me
 * Return the current authenticated user's profile.
 * Protected by verifyToken middleware.
 */
const getMe = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.userId);

    if (!user) {
      return next(new AppError('User not found.', 404));
    }

    res.status(200).json({
      success: true,
      data: {
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
          isVerified: user.isVerified,
          authProvider: user.authProvider,
          createdAt: user.createdAt,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  register,
  verifyRegisterOtp,
  resendRegisterOtp,
  login,
  verifyLoginOtp,
  resendLoginOtp,
  refresh,
  logout,
  getMe,
  issueAndSendLoginOtp,
  issueAndSendRegistrationOtp,
  shouldBypassLoginOtp,
};
