require('dotenv').config();
const app = require('./app');
const connectDB = require('./config/db');
const Payment = require('./models/Payment');
const WebhookEvent = require('./models/WebhookEvent');
const { runRecoveryPass } = require('./services/recoveryService');

const PORT = process.env.PORT || 5004;

const startServer = async () => {
  try {
    await connectDB();

    // Ensure partial unique indexes exist
    await Payment.syncIndexes();
    await WebhookEvent.syncIndexes();

    const server = app.listen(PORT, () => {
      console.log(
        `Payment Service running on port ${PORT} [${process.env.NODE_ENV || 'development'}]`
      );
    });

    // Minimal persistent recovery worker (retries confirmation_failed, refund_required, failed webhooks)
    const RECOVERY_INTERVAL_MS = parseInt(process.env.RECOVERY_INTERVAL_MS, 10) || 30000;
    const recoveryTimer = setInterval(async () => {
      try {
        await runRecoveryPass();
      } catch (err) {
        console.error('[Recovery Worker] Error:', err.message);
      }
    }, RECOVERY_INTERVAL_MS);

    if (recoveryTimer.unref) {
      recoveryTimer.unref();
    }

    server.on('error', (error) => {
      if (error.code === 'EADDRINUSE') {
        console.error(`\n❌ Port ${PORT} is already in use.\n`);
        process.exit(1);
      } else {
        console.error('Server error:', error.message);
        process.exit(1);
      }
    });
  } catch (error) {
    console.error('Failed to start Payment Service:', error.message);
    process.exit(1);
  }
};

startServer();
