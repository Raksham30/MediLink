/**
 * Seed script: creates the initial admin account.
 *
 * Usage:
 *   1. Set ADMIN_EMAIL and ADMIN_PASSWORD in your .env file.
 *   2. Run: npm run seed:admin
 *
 * The script is idempotent — it will not create a duplicate if the
 * admin email already exists.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');

const seedAdmin = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB');

    const adminEmail = process.env.ADMIN_EMAIL;
    const adminPassword = process.env.ADMIN_PASSWORD;

    if (!adminEmail || !adminPassword) {
      console.error(
        'Error: ADMIN_EMAIL and ADMIN_PASSWORD must be set in .env'
      );
      process.exit(1);
    }

    // Check if admin already exists
    const existingAdmin = await User.findOne({ email: adminEmail });
    if (existingAdmin) {
      console.log(`Admin account already exists: ${adminEmail}`);
      process.exit(0);
    }

    // Create admin user
    await User.create({
      name: 'System Admin',
      email: adminEmail,
      password: adminPassword,
      role: 'admin',
    });

    console.log(`Admin account created successfully: ${adminEmail}`);
    process.exit(0);
  } catch (error) {
    console.error('Error seeding admin:', error.message);
    process.exit(1);
  }
};

seedAdmin();
