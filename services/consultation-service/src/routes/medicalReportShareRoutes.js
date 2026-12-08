const express = require('express');
const { verifyToken, requireRole } = require('../middleware/auth');
const {
  getMyShares,
  revokeShare,
} = require('../controllers/medicalReportShareController');

const router = express.Router();

router.use(verifyToken, requireRole('patient'));

router.get('/me', getMyShares);
router.post('/:id/revoke', revokeShare);

module.exports = router;
