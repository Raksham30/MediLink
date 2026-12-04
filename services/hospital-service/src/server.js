require('dotenv').config();
const app = require('./app');
const connectDB = require('./config/db');
const seedHospital = require('./scripts/seedHospital');
const migrateHospitalPricing = require('./scripts/migratePricing');

const PORT = process.env.PORT || 5002;

// Auto-seed on boot: creates/updates "MediLink General Hospital" with the
// correct admin link and 4-category doctor list. Safe to run every time —
// it's idempotent and only touches its own hospital record.
// Set AUTO_SEED_ON_START=false in .env to disable (e.g. in production).
const shouldAutoSeed = process.env.AUTO_SEED_ON_START !== 'false';

// If auth-service hasn't finished seeding its own users yet (e.g. both
// services were started at the same time), retry a few times with a short
// delay instead of giving up until the next restart.
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const runAutoSeed = async () => {
  const MAX_ATTEMPTS = 5;
  const RETRY_DELAY_MS = 3000;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      console.log(`[seed] Running hospital seed on startup (attempt ${attempt}/${MAX_ATTEMPTS})...`);
      const result = await seedHospital();

      if (!result.skipped) {
        return; // success
      }

      if (attempt < MAX_ATTEMPTS) {
        console.log(`[seed] Auth users not ready yet — retrying in ${RETRY_DELAY_MS / 1000}s...`);
        await sleep(RETRY_DELAY_MS);
      } else {
        console.warn('[seed] Gave up waiting for auth-service users. Restart hospital-service after auth-service has seeded, or run `npm run seed:hospital` manually.');
      }
    } catch (seedError) {
      // Never let a seeding failure take down the whole service —
      // log it and keep starting; existing hospital data still loads.
      console.error('[seed] Hospital seed failed (server will continue starting):', seedError.message);
      return;
    }
  }
};

const startServer = async () => {
  try {
    // Connect to MongoDB
    await connectDB();
    await Promise.all([
      require('./models/DoctorReview').createIndexes(),
      require('./models/ReviewDismissal').createIndexes(),
      require('./models/ReviewReport').createIndexes(),
    ]);

    // Idempotent pricing backfill for existing hospitals/categories/doctors
    await migrateHospitalPricing().catch((migErr) => {
      console.error('[migration] Startup pricing backfill failed:', migErr.message);
    });

    if (shouldAutoSeed) {
      await runAutoSeed();
    }

    // Start Express server
    const server = app.listen(PORT, () => {
      console.log(
        `Hospital Service running on port ${PORT} [${process.env.NODE_ENV || 'development'}]`
      );
    });

    // Handle "port already in use" (and similar listen errors) with a clear,
    // actionable message instead of an unhandled crash + raw stack trace.
    server.on('error', (error) => {
      if (error.code === 'EADDRINUSE') {
        console.error(
          `\n❌ Port ${PORT} is already in use.\n` +
          `   Another process (often a previous hospital-service that didn't shut down) is already listening on it.\n\n` +
          `   Fix it by either:\n` +
          `   1) Freeing the port:\n` +
          `      Windows:  netstat -ano | findstr :${PORT}   then   taskkill /PID <pid> /F\n` +
          `      Mac/Linux: lsof -i :${PORT}                 then   kill -9 <pid>\n` +
          `   2) Or changing PORT in services/hospital-service/.env to a free port.\n`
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
