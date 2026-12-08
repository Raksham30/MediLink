const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const DependentPatient = require('../models/DependentPatient');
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

/**
 * GET /internal/users/:ownerUserId/family-members/:dependentId
 * Protected by verifyInternalService.
 * Validates dependent ownership and ACTIVE status for Appointment Service booking.
 */
router.get(
  '/:ownerUserId/family-members/:dependentId',
  async (req, res, next) => {
    try {
      const { ownerUserId, dependentId } = req.params;
      if (
        !ownerUserId ||
        !mongoose.Types.ObjectId.isValid(ownerUserId) ||
        !dependentId ||
        !mongoose.Types.ObjectId.isValid(dependentId)
      ) {
        return res.status(404).json({
          success: false,
          code: 'DEPENDENT_NOT_FOUND',
          message: 'Dependent patient profile not found.',
        });
      }

      const member = await DependentPatient.findById(dependentId).lean();
      if (!member) {
        return res.status(404).json({
          success: false,
          code: 'DEPENDENT_NOT_FOUND',
          message: 'Dependent patient profile not found.',
        });
      }

      if (String(member.ownerUserId) !== String(ownerUserId)) {
        return res.status(403).json({
          success: false,
          code: 'DEPENDENT_FORBIDDEN',
          message: 'Dependent profile does not belong to this account.',
        });
      }

      if (member.status !== 'ACTIVE') {
        return res.status(409).json({
          success: false,
          code: 'DEPENDENT_ARCHIVED',
          message: 'Archived family member profiles cannot be used for new bookings.',
        });
      }

      return res.status(200).json({
        success: true,
        data: {
          dependentId: String(member._id),
          ownerUserId: String(member.ownerUserId),
          fullName: member.fullName,
          phoneNumber: member.phoneNumber,
          dateOfBirth: member.dateOfBirth || null,
          gender: member.gender || '',
          relationship: member.relationship,
          status: member.status,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

// GET /internal/users/:userId/doctor-account
// Returns non-sensitive verification flags and avatar URL for doctor profile sync
router.get('/:userId/doctor-account', verifyInternalService, async (req, res, next) => {
  try {
    const { userId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(404).json({ success: false, message: 'Doctor account not found.' });
    }

    const user = await User.findById(userId)
      .select('name avatarUrl role isVerified isEmailVerified isPhoneVerified')
      .lean();

    if (!user || user.role !== 'doctor') {
      return res.status(404).json({ success: false, message: 'Doctor account not found.' });
    }

    return res.status(200).json({
      success: true,
      data: {
        userId: String(user._id),
        name: user.name,
        avatarUrl: user.avatarUrl || '',
        isEmailVerified: Boolean(user.isEmailVerified || user.isVerified),
        isPhoneVerified: Boolean(user.isPhoneVerified),
      },
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
module.exports.formatPublicFallbackName = formatPublicFallbackName;
