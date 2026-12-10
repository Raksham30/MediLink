const express = require('express');
const multer = require('multer');
const verifyToken = require('../middleware/verifyToken');
const { AppError } = require('../middleware/errorHandler');
const { getMaxAvatarBytes } = require('../utils/avatarImage');
const {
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
} = require('../controllers/userProfileController');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: getMaxAvatarBytes() },
});

const handleAvatarUpload = (req, res, next) => {
  upload.single('avatar')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(
          new AppError(
            `Profile image exceeds maximum size of ${process.env.MAX_PROFILE_IMAGE_SIZE_MB || 5} MB.`,
            400
          )
        );
      }
      return next(new AppError(err.message, 400));
    }
    if (err) {
      return next(new AppError(err.message || 'File upload failed.', 400));
    }
    return next();
  });
};

// Public doctor avatar (strictly limited to doctor accounts; patient avatars remain private)
router.get('/public/:userId/avatar', getPublicDoctorAvatar);

// Authenticated user profile endpoints
router.get('/me', verifyToken, getMyProfile);
router.patch('/me', verifyToken, updateMyProfile);

router.post('/me/avatar', verifyToken, handleAvatarUpload, uploadMyAvatar);
router.delete('/me/avatar', verifyToken, deleteMyAvatar);
router.get('/me/avatar', verifyToken, getMyAvatar);

router.post('/me/phone/request-verification', verifyToken, requestPhoneVerification);
router.post('/me/phone/verify', verifyToken, verifyPhoneOtp);

router.post('/me/email/request-verification', verifyToken, requestEmailVerification);
router.post('/me/email/verify', verifyToken, verifyEmailCode);

module.exports = router;
