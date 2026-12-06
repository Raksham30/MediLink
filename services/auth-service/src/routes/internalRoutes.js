const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const { verifyInternalService } = require('../middleware/verifyInternalService');

const router = express.Router();

router.use(verifyInternalService);

function formatPublicFallbackName(fullName) {
  if (typeof fullName !== 'string') return 'Verified Patient';
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Verified Patient';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1].charAt(0).toUpperCase()}.`;
}

/**
 * GET /internal/users/:userId/public-reviewer
 * Protected by verifyInternalService.
 * Returns ONLY approved public reviewer display name and avatar URL.
 */
router.get('/:userId/public-reviewer', async (req, res, next) => {
  try {
    const { userId } = req.params;
    if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'User not found.',
      });
    }

    const user = await User.findById(userId)
      .select('name publicDisplayName avatarUrl')
      .lean();

    if (!user) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'User not found.',
      });
    }

    const displayName =
      (user.publicDisplayName && user.publicDisplayName.trim()) ||
      formatPublicFallbackName(user.name);

    return res.status(200).json({
      success: true,
      data: {
        displayName,
        avatarUrl: typeof user.avatarUrl === 'string' ? user.avatarUrl.trim() : '',
      },
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
module.exports.formatPublicFallbackName = formatPublicFallbackName;
