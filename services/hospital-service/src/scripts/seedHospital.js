/**
 * Seed logic: creates 1 sample hospital ("MediLink General Hospital") and
 * wires the seeded doctor (doc@gmail.com) plus 3 demo doctors — one per
 * remaining category — into its doctors array.
 *
 * Doctor/Admin ID Lookup Strategy:
 *   Assumes the PRIMARY mongoose connection (hospital-db) is already open
 *   (via mongoose.connect elsewhere), and opens its own SECONDARY connection
 *   to auth-db (via AUTH_MONGO_URI) to look up doc@gmail.com / admin@gmail.com.
 *
 * This module exports `seedHospital()`, which does not open the primary
 * connection, disconnect it, or call process.exit — that lets it be:
 *   1. Called automatically from server.js on every boot (see server.js), or
 *   2. Run standalone via `npm run seed:hospital` (see the CLI block below).
 *
 * Idempotent and non-destructive — never blanket-reassigns every hospital to
 * one admin; only ever updates the single "MediLink General Hospital" record
 * it owns, and only the fields that actually drifted.
 */
const mongoose = require('mongoose');
const Hospital = require('../models/Hospital');

const seedHospital = async () => {
  const authMongoUri = process.env.AUTH_MONGO_URI || 'mongodb://localhost:27017/auth-db';

  // Secondary connection to Auth DB for doctor/admin lookup with retry
  let authConn;
  for (let a = 1; a <= 5; a++) {
    try {
      authConn = await mongoose.createConnection(authMongoUri).asPromise();
      break;
    } catch (connErr) {
      if (a === 5) throw connErr;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  try {
    console.log(`[seed] Connected to Auth DB for lookup: ${authMongoUri}`);

    // Define minimal User schema on secondary connection
    const authUserSchema = new mongoose.Schema({
      name: String,
      email: String,
      role: String,
    });
    const AuthUser = authConn.model('User', authUserSchema);

    // Admin resolution strategy (root-cause fix):
    //   The auth-service ships TWO different admin seed scripts —
    //   `seed:fixed-users` (creates admin@gmail.com) and `seed:admin`
    //   (creates whatever ADMIN_EMAIL is set to, e.g. admin@medilink.com).
    //   Previously this script ONLY looked up "admin@gmail.com". If the
    //   developer ran `seed:admin` instead (or logged in with that
    //   account), the hospital's adminId never matched the logged-in
    //   admin's _id, so GET /api/hospitals/by-admin/:adminId always
    //   returned an empty array — even though the API itself was
    //   working correctly.
    //
    //   Fix: prefer admin@gmail.com (the documented demo account shown
    //   on the login screen), but fall back to ANY existing user with
    //   role "admin" so the seed is resilient regardless of which
    //   admin seed script was run first.
    const doctorUser = await AuthUser.findOne({ email: 'doc@gmail.com' });
    let adminUser = await AuthUser.findOne({ email: 'admin@gmail.com' });
    if (!adminUser) {
      adminUser = await AuthUser.findOne({ role: 'admin' }).sort({ createdAt: 1 });
      if (adminUser) {
        console.log(`⚠  [seed] "admin@gmail.com" not found — falling back to admin account: ${adminUser.email}`);
      }
    }

    if (!doctorUser) {
      console.warn('⚠  [seed] Doctor account "doc@gmail.com" not found in auth-db yet — skipping hospital seed for now.');
      console.warn('    (If auth-service is still starting up, this will retry automatically.)');
      return { skipped: true, reason: 'doctor-not-found' };
    }

    if (!adminUser) {
      console.warn('⚠  [seed] No admin account found in auth-db (checked admin@gmail.com and role="admin") — skipping hospital seed for now.');
      console.warn('    (If auth-service is still starting up, this will retry automatically.)');
      return { skipped: true, reason: 'admin-not-found' };
    }

    const doctorIdStr = doctorUser._id.toString();
    const doctorName = doctorUser.name || 'Dr. John Smith';
    const adminIdStr = adminUser._id.toString();
    console.log(`[seed] Found doctor in auth-db: ${doctorName} [ID: ${doctorIdStr}]`);
    console.log(`[seed] Found admin in auth-db: ${adminUser.name} <${adminUser.email}> [ID: ${adminIdStr}]`);

    // Departments = the 4 real doctor categories/specializations used
    // throughout the app. Do not invent new ones.
    const DEPARTMENTS = ['General Medicine', 'Cardiology', 'Neurology', 'Pediatrics'];
    const hospitalName = 'MediLink General Hospital';
    let hospital = await Hospital.findOne({ name: hospitalName });

    // The one REAL, login-capable doctor (doc@gmail.com) — his specialization
    // in auth is Cardiology. Previously this doctor was the only doctor
    // record, which made him show up as the "doctor" for every category in
    // the UI once category filtering was added — that's the "one doctor
    // belongs to all four categories" bug. Fix: give him exactly ONE
    // specialization, and seed additional demo doctor entries (no login,
    // display/booking only — clearly named) so every category has a
    // selectable doctor for the patient booking flow.
    const doctorEntries = [
      {
        doctorId: doctorIdStr,
        name: doctorName,
        specialization: 'Cardiology',
      },
      {
        doctorId: 'demo-doc-general-medicine',
        name: 'Dr. Emily Carter',
        specialization: 'General Medicine',
      },
      {
        doctorId: 'demo-doc-neurology',
        name: 'Dr. Michael Chen',
        specialization: 'Neurology',
      },
      {
        doctorId: 'demo-doc-pediatrics',
        name: 'Dr. Sarah Johnson',
        specialization: 'Pediatrics',
      },
    ];

    if (!hospital) {
      hospital = await Hospital.create({
        name: hospitalName,
        address: '123 Healthcare Blvd, Medical District, NY 10001',
        defaultFee: 200,
        departments: DEPARTMENTS,
        adminId: adminIdStr,
        doctors: doctorEntries,
      });
      console.log(`✅ [seed] Created hospital: "${hospital.name}" [ID: ${hospital._id}] with ${doctorEntries.length} doctors (one per category)`);
    } else {
      let changed = false;

      if (hospital.defaultFee === undefined || hospital.defaultFee === null) {
        hospital.defaultFee = 200;
        changed = true;
      }

      if (hospital.adminId !== adminIdStr) {
        console.log(`↻ [seed] Updating hospital.adminId: "${hospital.adminId}" → "${adminIdStr}"`);
        hospital.adminId = adminIdStr;
        changed = true;
      }

      // Ensure departments cover the 4 real categories (idempotent merge)
      const deptSet = new Set(hospital.departments || []);
      DEPARTMENTS.forEach((d) => deptSet.add(d));
      if (deptSet.size !== (hospital.departments || []).length) {
        hospital.departments = Array.from(deptSet);
        changed = true;
      }

      // Idempotently add any missing doctor entries (by doctorId)
      for (const entry of doctorEntries) {
        const existingIdx = hospital.doctors.findIndex((d) => d.doctorId === entry.doctorId);
        if (existingIdx === -1) {
          hospital.doctors.push(entry);
          changed = true;
        } else if (hospital.doctors[existingIdx].specialization !== entry.specialization) {
          // Correct the real doctor's specialization if it drifted (e.g. was
          // previously duplicated across categories)
          hospital.doctors[existingIdx].specialization = entry.specialization;
          hospital.doctors[existingIdx].name = entry.name;
          changed = true;
        }
      }

      if (changed) {
        await hospital.save();
        console.log(`✅ [seed] Updated existing hospital: "${hospital.name}" (Admin: ${adminIdStr})`);
      } else {
        console.log(`✅ [seed] Hospital "${hospital.name}" already up to date (Admin: ${adminIdStr})`);
      }
    }

    return { skipped: false };
  } finally {
    // Always close the secondary auth-db connection; never touch the
    // primary hospital-db connection here — the caller owns its lifecycle.
    await authConn.close();
  }
};

module.exports = seedHospital;

// ── CLI entry point: `npm run seed:hospital` ────────────────────
// Only opens/closes the primary connection and calls process.exit when
// this file is executed directly, not when it's require()'d by server.js.
if (require.main === module) {
  require('dotenv').config();

  (async () => {
    try {
      const hospitalMongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/hospital-db';
      await mongoose.connect(hospitalMongoUri);
      console.log(`Connected to Hospital DB: ${hospitalMongoUri}`);

      const result = await seedHospital();

      await mongoose.disconnect();

      if (result.skipped) {
        console.error('\nHospital seeding was skipped — run auth-service\'s `npm run seed:fixed-users` first.\n');
        process.exit(1);
      }

      console.log('\nHospital seeding completed successfully.\n');
      process.exit(0);
    } catch (error) {
      console.error('Error seeding hospital:', error.message);
      await mongoose.disconnect();
      process.exit(1);
    }
  })();
}
