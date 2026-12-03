const OutboxEvent = require('../models/OutboxEvent');
const consultationService = require('../services/consultationService');

/**
 * Processes pending OutboxEvents (appointment completion sync & completion notifications)
 * to recover automatically from transient cross-service failures.
 */
async function runOutboxPass({ now = new Date() } = {}) {
  const events = await OutboxEvent.find({
    status: 'PENDING',
    attempts: { $lt: 20 },
    $or: [{ nextRetryAt: null }, { nextRetryAt: { $lte: now } }],
  })
    .sort({ createdAt: 1 })
    .limit(15);

  let processed = 0;
  let failed = 0;

  for (const evt of events) {
    try {
      await consultationService.processOutboxEvent(evt);
      processed += 1;
    } catch (err) {
      failed += 1;
      const nextAttempts = (evt.attempts || 0) + 1;
      const backoffMs = Math.min(60, Math.pow(2, nextAttempts)) * 1000;
      await OutboxEvent.findByIdAndUpdate(evt._id, {
        $set: {
          status: nextAttempts >= 20 ? 'FAILED' : 'PENDING',
          nextRetryAt: new Date(now.getTime() + backoffMs),
          lastError: err.message,
        },
        $inc: { attempts: 1 },
      });
    }
  }

  return { scanned: events.length, processed, failed };
}

module.exports = {
  runOutboxPass,
};
