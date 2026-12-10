require('dotenv').config();
const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');

/**
 * Provisions a small set of demo accounts (5 doctors + 2 hospital admins) for dashboard demos.
 * Credentials are read from DEMO_ACCOUNT_PASSWORD or generated securely at runtime (never committed).
 */
async function seedDemoAccounts() {
  const password =
    process.env.DEMO_ACCOUNT_PASSWORD || crypto.randomBytes(16).toString('base64url');
  const passwordSource = process.env.DEMO_ACCOUNT_PASSWORD ? 'env' : 'generated';

  const accounts = [
    { name: 'Dr. Demo Doctor 1', email: 'demo.doc1@medilink.demo', role: 'doctor', demoRef: 'DEMO-DOC-000001' },
    { name: 'Dr. Demo Doctor 2', email: 'demo.doc2@medilink.demo', role: 'doctor', demoRef: 'DEMO-DOC-000002' },
    { name: 'Dr. Demo Doctor 3', email: 'demo.doc3@medilink.demo', role: 'doctor', demoRef: 'DEMO-DOC-000003' },
    { name: 'Dr. Demo Doctor 4', email: 'demo.doc4@medilink.demo', role: 'doctor', demoRef: 'DEMO-DOC-000004' },
    { name: 'Dr. Demo Doctor 5', email: 'demo.doc5@medilink.demo', role: 'doctor', demoRef: 'DEMO-DOC-000005' },
    { name: 'Demo Hospital Admin 1', email: 'demo.admin1@medilink.demo', role: 'admin', demoRef: 'DEMO-HOSP-0001' },
    { name: 'Demo Hospital Admin 2', email: 'demo.admin2@medilink.demo', role: 'admin', demoRef: 'DEMO-HOSP-0002' },
  ];

  let created = 0;
  let existing = 0;

  for (const acc of accounts) {
    const found = await User.findOne({ email: acc.email });
    if (found) {
      existing += 1;
      continue;
    }

    await User.create({
      name: acc.name,
      email: acc.email,
      password,
      role: acc.role,
      authProvider: 'local',
      isVerified: true,
      isEmailVerified: true,
    });
    created += 1;
  }

  return {
    created,
    existing,
    passwordSource,
    accounts: accounts.map((a) => ({ email: a.email, role: a.role, demoRef: a.demoRef })),
  };
}

if (require.main === module) {
  (async () => {
    try {
      await mongoose.connect(process.env.MONGO_URI);
      const summary = await seedDemoAccounts();
      console.log('[seed:demo-accounts]', JSON.stringify(summary, null, 2));
      await mongoose.disconnect();
      process.exit(0);
    } catch (err) {
      console.error('[seed:demo-accounts] Error:', err.message);
      process.exit(1);
    }
  })();
}

module.exports = { seedDemoAccounts };
