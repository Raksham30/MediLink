const express = require('express');
const { initializeConsultationInternal } = require('../controllers/internalController');
const { verifyInternalService } = require('../middleware/auth');

const router = express.Router();

router.use(verifyInternalService);
router.post('/initialize', initializeConsultationInternal);

module.exports = router;
