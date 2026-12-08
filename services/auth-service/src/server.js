require('dotenv').config();
const { validateRuntimeConfig } = require('./utils/runtimeConfig');

validateRuntimeConfig();

const app = require('./app');
const connectDB = require('./config/db');
const seedFixedUsers = require('./scripts/seedFixedUsers');

const PORT = process.env.PORT || 5001;

// Auto-seed on boot: creates admin@gmail.com / doc@gmail.com / user@gmail.com
// if they don't already exist. Safe to run every time — it's idempotent and
// never overwrites existing accounts or passwords.
// Set AUTO_SEED_ON_START=false in .env to disable (e.g. in production).
const shouldAutoSeed = process.env.AUTO_SEED_ON_START !== 'false';

const startServer = async () => {
  try {
    // Connect to MongoDB
    await connectDB();

    if (shouldAutoSeed) {
      try {
        console.log('[seed] Running fixed-user seed on startup...');
        await seedFixedUsers();
      } catch (seedError) {
        // Never let a seeding failure take down the whole service —
        // log it and keep starting; login for existing users still works.
        console.error('[seed] Fixed-user seed failed (server will continue starting):', seedError.message);
      }
    }

    // Start Express server
    const server = app.listen(PORT, () => {
      console.log(
        `Auth Service running on port ${PORT} [${process.env.NODE_ENV || 'development'}]`
      );
    });

    // Handle "port already in use" (and similar listen errors) with a clear,
    // actionable message instead of an unhandled crash + raw stack trace.
    server.on('error', (error) => {
      if (error.code === 'EADDRINUSE') {
        console.error(
          `\n❌ Port ${PORT} is already in use.\n` +
          `   Another process (often a previous auth-service that didn't shut down) is already listening on it.\n\n` +
          `   Fix it by either:\n` +
          `   1) Freeing the port:\n` +
          `      Windows:  netstat -ano | findstr :${PORT}   then   taskkill /PID <pid> /F\n` +
          `      Mac/Linux: lsof -i :${PORT}                 then   kill -9 <pid>\n` +
          `   2) Or changing PORT in services/auth-service/.env to a free port.\n`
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
