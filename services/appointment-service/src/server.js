require('dotenv').config();
const app = require('./app');
const connectDB = require('./config/db');

const PORT = process.env.PORT || 5003;

const startServer = async () => {
  try {
    // Connect to MongoDB
    await connectDB();

    // Start Express server
    const server = app.listen(PORT, () => {
      console.log(
        `Appointment Service running on port ${PORT} [${process.env.NODE_ENV || 'development'}]`
      );
    });

    // Start background appointment reminder worker & cancelled appointment cleanup (runs every 60s)
    const notificationService = require('./services/notificationService');
    const REMINDER_INTERVAL_MS = parseInt(process.env.REMINDER_INTERVAL_MS, 10) || 60000;

    // Initial pass on startup
    notificationService.cleanupOldCancelledAppointments().catch(() => {});

    const reminderTimer = setInterval(async () => {
      try {
        await notificationService.processUpcomingReminders({ windowHours: 24 });
        await notificationService.cleanupOldCancelledAppointments();
      } catch (err) {
        console.error('[Reminder Worker] Scheduled task error:', err.message);
      }
    }, REMINDER_INTERVAL_MS);

    if (reminderTimer.unref) {
      reminderTimer.unref();
    }

    // Handle "port already in use" (and similar listen errors) with a clear,
    // actionable message instead of an unhandled crash + raw stack trace.
    server.on('error', (error) => {
      if (error.code === 'EADDRINUSE') {
        console.error(
          `\n❌ Port ${PORT} is already in use.\n` +
          `   Another process (often a previous appointment-service that didn't shut down) is already listening on it.\n\n` +
          `   Fix it by either:\n` +
          `   1) Freeing the port:\n` +
          `      Windows:  netstat -ano | findstr :${PORT}   then   taskkill /PID <pid> /F\n` +
          `      Mac/Linux: lsof -i :${PORT}                 then   kill -9 <pid>\n` +
          `   2) Or changing PORT in services/appointment-service/.env to a free port.\n`
        );
        process.exit(1);
      } else {
        console.error('Server error:', error.message);
        process.exit(1);
      }
    });
  } catch (error) {
    console.error('Failed to start server:', error.message);
    process.exit(1);
  }
};

startServer();
