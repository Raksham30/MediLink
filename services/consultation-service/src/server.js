require('dotenv').config();
const cron = require('node-cron');
const mongoose = require('mongoose');
const app = require('./app');
const connectDB = require('./config/db');
const Consultation = require('./models/Consultation');
const FollowUpReminder = require('./models/FollowUpReminder');
const OutboxEvent = require('./models/OutboxEvent');
const { runReminderPass } = require('./jobs/reminderWorker');
const { runOutboxPass } = require('./jobs/outboxWorker');

const PORT = process.env.PORT || 5005;

const startServer = async () => {
  try {
    await connectDB();

    await Promise.all([
      Consultation.syncIndexes(),
      FollowUpReminder.syncIndexes(),
      OutboxEvent.syncIndexes(),
    ]);

    const server = app.listen(PORT, () => {
      console.log(
        `Consultation Service running on port ${PORT} [${process.env.NODE_ENV || 'development'}]`
      );
    });

    // Run an immediate catch-up pass on startup for overdue reminders & pending outbox events
    runOutboxPass().catch((err) => console.error('[Outbox] Startup pass error:', err.message));
    runReminderPass().catch((err) => console.error('[Reminder] Startup pass error:', err.message));

    const cronSchedule = process.env.REMINDER_CRON_SCHEDULE || '* * * * *';
    const reminderTask = cron.schedule(cronSchedule, async () => {
      try {
        await runReminderPass();
      } catch (err) {
        console.error('[Reminder Worker] Error:', err.message);
      }
    });

    const outboxTimer = setInterval(async () => {
      try {
        await runOutboxPass();
      } catch (err) {
        console.error('[Outbox Worker] Error:', err.message);
      }
    }, 30000);
    if (outboxTimer.unref) outboxTimer.unref();

    // Graceful shutdown
    const shutdown = async (signal) => {
      console.log(`\n[ConsultationService] Received ${signal}. Shutting down gracefully...`);
      try {
        reminderTask.stop();
        clearInterval(outboxTimer);
        await new Promise((resolve) => server.close(resolve));
        if (mongoose.connection.readyState !== 0) {
          await mongoose.disconnect();
        }
        process.exit(0);
      } catch (err) {
        console.error('[ConsultationService] Error during shutdown:', err.message);
        process.exit(1);
      }
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));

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
    console.error('Failed to start Consultation Service:', error.message);
    process.exit(1);
  }
};

startServer();
