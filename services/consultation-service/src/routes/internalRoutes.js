const express = require('express');
const { initializeConsultationInternal } = require('../controllers/internalController');
const { verifyInternalService } = require('../middleware/auth');

const router = express.Router();

router.use(verifyInternalService);
router.post('/initialize', initializeConsultationInternal);

router.post('/review-verification', async (req, res, next) => {
  const { patientId, appointmentIds } = req.body || {};
  const id = (value) => typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);
  if (!process.env.INTERNAL_SERVICE_SECRET && !process.env.INTERNAL_API_KEY) return res.sendStatus(503);
  if (!id(patientId) || !Array.isArray(appointmentIds) || appointmentIds.length > 100 || !appointmentIds.every(id)) {
    return res.sendStatus(400);
  }
  try {
    const Consultation = require('../models/Consultation');
    const consultations = await Consultation.find({
      patientId, appointmentId: { $in: appointmentIds }, status: 'COMPLETED', publishedAt: { $type: 'date' },
    }).select('appointmentId doctorId').lean();
    return res.json({ data: consultations.map((item) => ({
      appointmentId: String(item.appointmentId), consultationId: String(item._id), doctorId: String(item.doctorId),
    })) });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
