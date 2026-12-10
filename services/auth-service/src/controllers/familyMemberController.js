const mongoose = require('mongoose');
const DependentPatient = require('../models/DependentPatient');
const { RELATIONSHIPS, GENDERS } = DependentPatient;

function serializeDependent(doc) {
  return {
    id: String(doc._id),
    dependentId: String(doc._id),
    ownerUserId: String(doc.ownerUserId),
    fullName: doc.fullName,
    relationship: doc.relationship,
    phoneNumber: doc.phoneNumber,
    dateOfBirth: doc.dateOfBirth || null,
    gender: doc.gender || '',
    emergencyContact: {
      name: doc.emergencyContact?.name || '',
      phoneNumber: doc.emergencyContact?.phoneNumber || '',
    },
    authorization: {
      confirmedAt: doc.authorization?.confirmedAt || null,
      authorizationType:
        doc.authorization?.authorizationType || 'OWNER_BOOKING_CONSENT',
      status: doc.authorization?.status || 'CONFIRMED',
    },
    status: doc.status,
    archivedAt: doc.archivedAt || null,
    createdAt: doc.createdAt || null,
    updatedAt: doc.updatedAt || null,
  };
}

function parseOptionalDob(rawDob) {
  if (rawDob === undefined || rawDob === null || rawDob === '') {
    return { valid: true, value: null };
  }
  const date = new Date(rawDob);
  if (Number.isNaN(date.getTime())) {
    return { valid: false, message: 'Invalid dateOfBirth format.' };
  }
  if (date.getTime() > Date.now()) {
    return { valid: false, message: 'dateOfBirth cannot be in the future.' };
  }
  return { valid: true, value: date };
}

/**
 * GET /api/family-members
 * Lists the logged-in user's saved Friends & Family profiles (ACTIVE by default, or ?status=ALL|ARCHIVED).
 */
const listFamilyMembers = async (req, res, next) => {
  try {
    const ownerUserId = req.user.userId;
    const rawStatus =
      typeof req.query.status === 'string'
        ? req.query.status.trim().toUpperCase()
        : 'ACTIVE';

    const filter = { ownerUserId };
    if (rawStatus === 'ACTIVE' || rawStatus === 'ARCHIVED') {
      filter.status = rawStatus;
    } else if (rawStatus !== 'ALL') {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid status filter. Must be ACTIVE, ARCHIVED, or ALL.',
      });
    }

    const members = await DependentPatient.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: members.length,
      data: {
        familyMembers: members.map(serializeDependent),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/family-members
 * Creates a new saved Friends & Family profile owned by req.user.userId.
 * Never auto-merges or links to existing User accounts.
 */
const createFamilyMember = async (req, res, next) => {
  try {
    const ownerUserId = req.user.userId;
    const {
      fullName,
      relationship,
      phoneNumber,
      dateOfBirth,
      gender,
      emergencyContact,
      authorizationConfirmed,
    } = req.body || {};

    const cleanName = typeof fullName === 'string' ? fullName.trim() : '';
    const cleanRel = typeof relationship === 'string' ? relationship.trim() : '';
    const cleanPhone = typeof phoneNumber === 'string' ? phoneNumber.trim() : '';

    if (!cleanName) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Full name is required.',
      });
    }

    if (!RELATIONSHIPS.includes(cleanRel)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: `Relationship is required and must be one of: ${RELATIONSHIPS.join(', ')}.`,
      });
    }

    if (!cleanPhone) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Contact phone number is required.',
      });
    }

    if (authorizationConfirmed !== true) {
      return res.status(400).json({
        success: false,
        code: 400,
        message:
          'Authorization confirmation is required ("I am authorized to book on this person\'s behalf").',
      });
    }

    const dobCheck = parseOptionalDob(dateOfBirth);
    if (!dobCheck.valid) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: dobCheck.message,
      });
    }

    const cleanGender = typeof gender === 'string' ? gender.trim() : '';
    if (!GENDERS.includes(cleanGender)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid gender value.',
      });
    }

    const created = await DependentPatient.create({
      ownerUserId,
      fullName: cleanName,
      relationship: cleanRel,
      phoneNumber: cleanPhone,
      dateOfBirth: dobCheck.value,
      gender: cleanGender,
      emergencyContact: {
        name:
          typeof emergencyContact?.name === 'string'
            ? emergencyContact.name.trim()
            : '',
        phoneNumber:
          typeof emergencyContact?.phoneNumber === 'string'
            ? emergencyContact.phoneNumber.trim()
            : '',
      },
      authorization: {
        confirmedAt: new Date(),
        authorizationType: 'OWNER_BOOKING_CONSENT',
        status: 'CONFIRMED',
      },
      status: 'ACTIVE',
    });

    return res.status(201).json({
      success: true,
      message: 'Family member profile created.',
      data: {
        familyMember: serializeDependent(created),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/family-members/:id
 * Returns a single family member profile if owned by req.user.userId.
 */
const getFamilyMemberById = async (req, res, next) => {
  try {
    const ownerUserId = req.user.userId;
    const { id } = req.params;

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Family member profile not found.',
      });
    }

    const member = await DependentPatient.findById(id).lean();
    if (!member) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Family member profile not found.',
      });
    }

    if (String(member.ownerUserId) !== String(ownerUserId)) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'You are not authorized to access this family member profile.',
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        familyMember: serializeDependent(member),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/family-members/:id
 * Updates a family member profile owned by req.user.userId.
 */
const updateFamilyMember = async (req, res, next) => {
  try {
    const ownerUserId = req.user.userId;
    const { id } = req.params;

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Family member profile not found.',
      });
    }

    const member = await DependentPatient.findById(id);
    if (!member) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Family member profile not found.',
      });
    }

    if (String(member.ownerUserId) !== String(ownerUserId)) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'You are not authorized to modify this family member profile.',
      });
    }

    const {
      fullName,
      relationship,
      phoneNumber,
      dateOfBirth,
      gender,
      emergencyContact,
    } = req.body || {};

    if (fullName !== undefined) {
      const cleanName = typeof fullName === 'string' ? fullName.trim() : '';
      if (!cleanName) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: 'Full name cannot be empty.',
        });
      }
      member.fullName = cleanName;
    }

    if (relationship !== undefined) {
      const cleanRel = typeof relationship === 'string' ? relationship.trim() : '';
      if (!RELATIONSHIPS.includes(cleanRel)) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: `Relationship must be one of: ${RELATIONSHIPS.join(', ')}.`,
        });
      }
      member.relationship = cleanRel;
    }

    if (phoneNumber !== undefined) {
      const cleanPhone = typeof phoneNumber === 'string' ? phoneNumber.trim() : '';
      if (!cleanPhone) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: 'Contact phone number cannot be empty.',
        });
      }
      member.phoneNumber = cleanPhone;
    }

    if (dateOfBirth !== undefined) {
      const dobCheck = parseOptionalDob(dateOfBirth);
      if (!dobCheck.valid) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: dobCheck.message,
        });
      }
      member.dateOfBirth = dobCheck.value;
    }

    if (gender !== undefined) {
      const cleanGender = typeof gender === 'string' ? gender.trim() : '';
      if (!GENDERS.includes(cleanGender)) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: 'Invalid gender value.',
        });
      }
      member.gender = cleanGender;
    }

    if (emergencyContact !== undefined) {
      member.emergencyContact = {
        name:
          typeof emergencyContact?.name === 'string'
            ? emergencyContact.name.trim()
            : '',
        phoneNumber:
          typeof emergencyContact?.phoneNumber === 'string'
            ? emergencyContact.phoneNumber.trim()
            : '',
      };
    }

    await member.save();

    return res.status(200).json({
      success: true,
      message: 'Family member profile updated.',
      data: {
        familyMember: serializeDependent(member),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/family-members/:id
 * Archives (soft-deletes) a family member profile; never removes historical records.
 */
const archiveFamilyMember = async (req, res, next) => {
  try {
    const ownerUserId = req.user.userId;
    const { id } = req.params;

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Family member profile not found.',
      });
    }

    const member = await DependentPatient.findById(id);
    if (!member) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Family member profile not found.',
      });
    }

    if (String(member.ownerUserId) !== String(ownerUserId)) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'You are not authorized to archive this family member profile.',
      });
    }

    if (member.status !== 'ARCHIVED') {
      member.status = 'ARCHIVED';
      member.archivedAt = new Date();
      await member.save();
    }

    return res.status(200).json({
      success: true,
      message: 'Family member profile archived.',
      data: {
        familyMember: serializeDependent(member),
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  listFamilyMembers,
  createFamilyMember,
  getFamilyMemberById,
  updateFamilyMember,
  archiveFamilyMember,
  serializeDependent,
};
