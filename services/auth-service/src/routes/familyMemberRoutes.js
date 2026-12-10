const express = require('express');
const verifyToken = require('../middleware/verifyToken');
const {
  listFamilyMembers,
  createFamilyMember,
  getFamilyMemberById,
  updateFamilyMember,
  archiveFamilyMember,
} = require('../controllers/familyMemberController');

const router = express.Router();

router.use(verifyToken);

router.get('/', listFamilyMembers);
router.post('/', createFamilyMember);
router.get('/:id', getFamilyMemberById);
router.patch('/:id', updateFamilyMember);
router.delete('/:id', archiveFamilyMember);

module.exports = router;
