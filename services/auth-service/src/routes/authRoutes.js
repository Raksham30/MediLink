const express = require('express');
const { body } = require('express-validator');
const {
  register,
  verifyRegisterOtp,
  resendRegisterOtp,
  login,
  verifyLoginOtp,
  resendLoginOtp,
  refresh,
  logout,
  getMe,
} = require('../controllers/authController');
const verifyToken = require('../middleware/verifyToken');
const { authLimiter, otpVerifyLimiter, otpResendLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

// ── Validation rules ────────────────────────────────────────

const registerValidation = [
  body('name')
    .trim()
    .notEmpty()
    .withMessage('Name is required')
    .isLength({ max: 100 })
    .withMessage('Name cannot exceed 100 characters'),
  body('email')
    .trim()
    .notEmpty()
    .withMessage('Email is required')
    .isEmail()
    .withMessage('Please provide a valid email address')
    .normalizeEmail(),
  body('password')
    .notEmpty()
    .withMessage('Password is required')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
    .withMessage(
      'Password must contain at least one uppercase letter, one lowercase letter, and one number'
    ),
  body('role')
    .notEmpty()
    .withMessage('Role is required')
    .isIn(['patient', 'doctor'])
    .withMessage('Role must be either patient or doctor'),
];

const loginValidation = [
  body('email')
    .trim()
    .notEmpty()
    .withMessage('Email is required')
    .isEmail()
    .withMessage('Please provide a valid email address')
    .normalizeEmail(),
  body('password').notEmpty().withMessage('Password is required'),
];

const verifyLoginOtpValidation = [
  body('otpToken').trim().notEmpty().withMessage('Verification session token is required'),
  body('otp')
    .trim()
    .matches(/^\d{6}$/)
    .withMessage('Please enter a valid 6-digit verification code'),
];

const resendLoginOtpValidation = [
  body('otpToken').trim().notEmpty().withMessage('Verification session token is required'),
];

const verifyRegisterOtpValidation = [
  body('registrationToken').trim().notEmpty().withMessage('Registration session token is required'),
  body('otp')
    .trim()
    .matches(/^\d{6}$/)
    .withMessage('Please enter a valid 6-digit verification code'),
];

const resendRegisterOtpValidation = [
  body('registrationToken').trim().notEmpty().withMessage('Registration session token is required'),
];

// ── Routes ──────────────────────────────────────────────────

router.post('/register', authLimiter, registerValidation, register);
router.post('/verify-register-otp', otpVerifyLimiter, verifyRegisterOtpValidation, verifyRegisterOtp);
router.post('/resend-register-otp', otpResendLimiter, resendRegisterOtpValidation, resendRegisterOtp);
router.post('/login', authLimiter, loginValidation, login);
router.post('/verify-login-otp', otpVerifyLimiter, verifyLoginOtpValidation, verifyLoginOtp);
router.post('/resend-login-otp', otpResendLimiter, resendLoginOtpValidation, resendLoginOtp);
router.post('/refresh', refresh);
router.post('/logout', logout);
router.get('/me', verifyToken, getMe);

module.exports = router;
