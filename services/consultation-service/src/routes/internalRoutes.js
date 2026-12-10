const express = require('express');
const { verifyInternalService } = require('../middleware/auth');
const {
  validateOwnershipInternal,
  createPendingSharesInternal,
  activateSharesInternal,
  revokeAppointmentSharesInternal,
} = require('../controllers/medicalReportShareController');

const router = express.Router();

router.use(verifyInternalService);

router.post('/validate-ownership', validateOwnershipInternal);
router.post('/shares/pending', createPendingSharesInternal);
router.post('/shares/activate', activateSharesInternal);
router.post('/shares/revoke-appointment', revokeAppointmentSharesInternal);

module.exports = router;
