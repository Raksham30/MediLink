/**
 * Seed script: creates 1 sample hospital ("MediLink General Hospital")
 * and wires the seeded doctor (doc@gmail.com) into its doctors array.
 *
 * Doctor ID Lookup Strategy:
 *   Connects to hospital-db (via MONGO_URI) and creates a secondary connection
 *   to auth-db (via AUTH_MONGO_URI) to query the _id and name for doc@gmail.com.
 *
 * Usage:
 *   npm run seed:hospital
 *
 * Idempotent — will not create duplicate hospitals or duplicate doctor entries.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const Hospital = require('../models/Hospital');

const seedHospital = async () => {
  let authConn = null;

  try {
    const hospitalMongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/hospital-db';
    const authMongoUri = process.env.AUTH_MONGO_URI || 'mongodb://localhost:27017/auth-db';

    // 1. Connect to Hospital DB
    await mongoose.connect(hospitalMongoUri);
    console.log(`Connected to Hospital DB: ${hospitalMongoUri}`);

    // 2. Secondary connection to Auth DB for Doctor lookup
    console.log(`Connecting to Auth DB for doctor lookup: ${authMongoUri}...`);
    authConn = await mongoose.createConnection(authMongoUri).asPromise();

    // Define minimal User schema on secondary connection
    const authUserSchema = new mongoose.Schema({
      name: String,
      email: String,
      role: String,
    });
    const AuthUser = authConn.model('User', authUserSchema);

    // 3. Query doctor user from Auth DB
    const doctorUser = await AuthUser.findOne({ email: 'doc@gmail.com' });

    if (!doctorUser) {
      console.error('\n❌ Doctor account "doc@gmail.com" not found in auth-db!');
      console.error('Please run the fixed users seed script in auth-service first:');
      console.error('  cd ../auth-service && npm run seed:fixed-users\n');
      await authConn.close();
      await mongoose.disconnect();
      process.exit(1);
    }

    const doctorIdStr = doctorUser._id.toString();
    const doctorName = doctorUser.name || 'Dr. John Smith';
    console.log(`Found doctor in auth-db: ${doctorName} [ID: ${doctorIdStr}]`);

    // 4. Seed or update MediLink General Hospital in Hospital DB
    const hospitalName = 'MediLink General Hospital';
    let hospital = await Hospital.findOne({ name: hospitalName });

    const doctorEntry = {
      doctorId: doctorIdStr,
      name: doctorName,
      specialization: 'Cardiology',
    };

    if (!hospital) {
      hospital = await Hospital.create({
        name: hospitalName,
        address: '123 Healthcare Blvd, Medical District, NY 10001',
        departments: ['General Medicine', 'Cardiology', 'Neurology', 'Pediatrics'],
        doctors: [doctorEntry],
      });
      console.log(`✅ Created hospital: "${hospital.name}" [ID: ${hospital._id}] with Doctor: ${doctorName}`);
    } else {
      // Check if doctor is already in doctors array
      const doctorExists = hospital.doctors.some((d) => d.doctorId === doctorIdStr);

      if (!doctorExists) {
        hospital.doctors.push(doctorEntry);
        await hospital.save();
        console.log(`✅ Added doctor "${doctorName}" to existing hospital: "${hospital.name}"`);
      } else {
        console.log(`⏭  Doctor "${doctorName}" already present in hospital: "${hospital.name}"`);
      }
    }

    console.log('\nHospital seeding completed successfully.\n');

    // Close connections
    await authConn.close();
    await mongoose.disconnect();
    process.exit(0);
  } catch (error) {
    console.error('Error seeding hospital:', error.message);
    if (authConn) await authConn.close();
    await mongoose.disconnect();
    process.exit(1);
  }
};

seedHospital();
