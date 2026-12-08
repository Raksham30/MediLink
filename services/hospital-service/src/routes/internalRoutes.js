const express = require('express');
const { verifyInternalService } = require('../middleware/auth');
const {
  getInternalCategories,
  getRecommendationCandidates,
} = require('../controllers/internalRecommendationController');

const router = express.Router();

router.use(verifyInternalService);

router.get('/categories', getInternalCategories);
router.post('/recommendation-candidates', getRecommendationCandidates);

module.exports = router;
