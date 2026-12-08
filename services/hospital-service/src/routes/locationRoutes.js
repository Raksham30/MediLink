const express = require('express');
const {
  getStates,
  getCities,
  searchLocationRef,
  reverseGeocode,
} = require('../controllers/locationController');
const { publicReviewLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

router.use(publicReviewLimiter);

router.get('/states', getStates);
router.get('/cities', getCities);
router.get('/search', searchLocationRef);
router.get('/reverse-geocode', reverseGeocode);

module.exports = router;
