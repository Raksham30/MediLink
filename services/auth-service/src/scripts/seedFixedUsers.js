/**
 * Seed logic: creates 3 fixed reference accounts if they don't already exist.
 *
 * Accounts:
 *   admin@gmail.com / admin@123 (role: admin)
 *   doc@gmail.com   / doc@1234  (role: doctor)
 *   user@gmail.com  / user@123  (role: patient)
 *
 * This module exports `seedFixedUsers()`, which assumes a MongoDB connection
 * is ALREADY open (via mongoose.connect elsewhere) — it does not connect,
 * disconnect, or call process.exit itself. That lets it be:
 *   1. Called automatically from server.js on every boot (see server.js), or
 *   2. Run standalone via `npm run seed:fixed-users` (see the CLI block below).
 *
 * Idempotent — skips existing accounts by email, does not duplicate or overwrite passwords.
 */
const User = require('../models/User');

const FIXED_USERS = [
  {
    name: 'System Admin',
    email: 'admin@gmail.com',
    password: 'admin@123',
    role: 'admin',
  },
  {
    name: 'Dr. John Smith',
    email: 'doc@gmail.com',
    password: 'doc@1234',
    role: 'doctor',
  },
  {
    name: 'Jane Patient',
    email: 'user@gmail.com',
    password: 'user@123',
    role: 'patient',
  },
];

const seedFixedUsers = async () => {
  for (const u of FIXED_USERS) {
    const existing = await User.findOne({ email: u.email });

    if (existing) {
      console.log(`⏭  [seed] Skipping ${u.role} (${u.email}) — already exists [ID: ${existing._id}]`);
      continue;
    }

    const created = await User.create({
      name: u.name,
      email: u.email,
      password: u.password,
      role: u.role,
    });

    console.log(`✅ [seed] Created ${u.role}: ${u.email} [ID: ${created._id}]`);
  }
};

module.exports = seedFixedUsers;

// ── CLI entry point: `npm run seed:fixed-users` ────────────────
// Only runs the connect/disconnect/exit wrapper when this file is executed
// directly, not when it's require()'d by server.js.
if (require.main === module) {
  require('dotenv').config();
  const mongoose = require('mongoose');

  (async () => {
    try {
      const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/auth-db';
      await mongoose.connect(mongoUri);
      console.log(`Connected to MongoDB: ${mongoUri}\n`);

      await seedFixedUsers();

      console.log('\nFixed user seeding completed successfully.\n');
      process.exit(0);
    } catch (error) {
      console.error('Error seeding fixed users:', error.message);
      process.exit(1);
    }
  })();
}
