/**
 * Seed script: creates 3 test users (patient, doctor, admin)
 * with random secure passwords and prints credentials to console.
 *
 * Usage:
 *   npm run seed:test-users
 *
 * Idempotent — skips users that already exist (by email).
 * Does NOT overwrite existing passwords.
 */
require('dotenv').config();
const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');

// Generates a random password that meets validation rules:
// - At least 8 characters
// - Contains uppercase, lowercase, and a number
const generatePassword = () => {
  const upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const lower = 'abcdefghijklmnopqrstuvwxyz';
  const digits = '0123456789';
  const all = upper + lower + digits + '!@#$%&*';

  // Guarantee at least one of each required class
  let password = '';
  password += upper[crypto.randomInt(upper.length)];
  password += lower[crypto.randomInt(lower.length)];
  password += digits[crypto.randomInt(digits.length)];

  // Fill the remaining 9 characters randomly
  for (let i = 0; i < 9; i++) {
    password += all[crypto.randomInt(all.length)];
  }

  // Shuffle to avoid predictable positions
  return password
    .split('')
    .sort(() => crypto.randomInt(3) - 1)
    .join('');
};

const TEST_USERS = [
  { name: 'Test Patient', email: 'test.patient@medilink.dev', role: 'patient' },
  { name: 'Test Doctor', email: 'test.doctor@medilink.dev', role: 'doctor' },
  { name: 'Test Admin', email: 'test.admin@medilink.dev', role: 'admin' },
];

const seedTestUsers = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB\n');

    const results = [];

    for (const testUser of TEST_USERS) {
      const existing = await User.findOne({ email: testUser.email });

      if (existing) {
        console.log(`⏭  Skipping ${testUser.role} — ${testUser.email} already exists`);
        results.push({
          ...testUser,
          password: '(already existed — password unchanged)',
          skipped: true,
        });
        continue;
      }

      const password = generatePassword();

      await User.create({
        name: testUser.name,
        email: testUser.email,
        password,
        role: testUser.role,
      });

      results.push({ ...testUser, password, skipped: false });
      console.log(`✅  Created ${testUser.role}: ${testUser.email}`);
    }

    // Print credentials summary
    console.log('\n' + '═'.repeat(60));
    console.log('  TEST USER CREDENTIALS (save these — shown only once!)');
    console.log('═'.repeat(60));

    for (const user of results) {
      console.log(`\n  Role:     ${user.role}`);
      console.log(`  Email:    ${user.email}`);
      console.log(`  Password: ${user.password}`);
      if (user.skipped) {
        console.log('  ⚠  User already existed — password was NOT regenerated');
      }
    }

    console.log('\n' + '═'.repeat(60) + '\n');

    process.exit(0);
  } catch (error) {
    console.error('Error seeding test users:', error.message);
    process.exit(1);
  }
};

seedTestUsers();
