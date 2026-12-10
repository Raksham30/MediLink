const express = require('express');
const { verifyToken } = require('../middleware/auth');
const { aiPerMinuteLimiter, aiPerDayLimiter } = require('../middleware/rateLimiter');
const {
  createConversation,
  listConversations,
  getConversation,
  updateConversation,
  deleteConversation,
  postMessage,
  postTemporaryMessage,
  getConversationRecommendations,
} = require('../controllers/aiController');

const router = express.Router();

router.use(verifyToken);

router.post('/conversations', createConversation);
router.get('/conversations', listConversations);
router.get('/conversations/:id', getConversation);
router.patch('/conversations/:id', updateConversation);
router.delete('/conversations/:id', deleteConversation);
router.post(
  '/conversations/:id/messages',
  aiPerMinuteLimiter,
  aiPerDayLimiter,
  postMessage
);
router.post('/conversations/:id/recommendations', getConversationRecommendations);
router.get('/conversations/:id/recommendations', getConversationRecommendations);

router.post(
  '/chat/temporary',
  aiPerMinuteLimiter,
  aiPerDayLimiter,
  postTemporaryMessage
);

module.exports = router;
