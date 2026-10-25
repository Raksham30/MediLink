const jwt = require('jsonwebtoken');
const { validationResult } = require('express-validator');
const User = require('../models/User');
const { generateAccessToken, generateRefreshToken } = require('../utils/generateTokens');
const { hashToken } = require('../utils/hashUtils');
const { AppError } = require('../middleware/errorHandler');

// ── Cookie options for the refresh token ────────────────────
const getRefreshCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',        // HTTPS only in prod
  sameSite: process.env.NODE_ENV === 'production' ? 'strict' : 'lax', // lax for localhost dev
  maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days in ms
  path: '/api/auth',               // Only sent to auth routes
});

/**
 * POST /api/auth/register
 * Register a new user account (patient or doctor only).
 * Admin accounts cannot be self-registered — use `npm run seed:admin`.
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

    // Create user (password is hashed by the pre-save hook)
    const user = await User.create({ name, email, password, role });

    res.status(201).json({
      success: true,
      message: 'Registration successful',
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
    next(error);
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

    // Generate tokens
    const accessToken = generateAccessToken(user._id, user.role);
    const refreshToken = generateRefreshToken(user._id, user.role);

    // Store hashed refresh token in the DB
    user.refreshTokens.push({ token: hashToken(refreshToken) });
    await user.save({ validateModifiedOnly: true });

    // Set refresh token as httpOnly cookie
    res.cookie('refreshToken', refreshToken, getRefreshCookieOptions());

    res.status(200).json({
      success: true,
      message: 'Login successful',
      data: {
        accessToken,
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
        },
      },
    });
  } catch (error) {
    next(error);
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

module.exports = { register, login, refresh, logout, getMe };
