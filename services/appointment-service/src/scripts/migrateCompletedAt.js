const path = require('path');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

async function migrateCompletedAt() {
  const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/appointment-db';
  await mongoose.connect(mongoUri);

  try {
    const missing = await Appointment.find({
      status: 'completed',
      $or: [{ completedAt: null }, { completedAt: { $exists: false } }],
    })
      .select('_id date updatedAt')
      .lean();

    if (missing.length === 0) {
      console.log('No completed appointments missing completedAt.');
      return;
    }

    const bulkOps = missing.map((appt) => ({
      updateOne: {
        filter: { _id: appt._id },
        update: {
          $set: {
            completedAt: appt.updatedAt || appt.date || new Date(),
          },
        },
      },
    }));

    const result = await Appointment.bulkWrite(bulkOps);
    console.log(
      `Backfilled completedAt on ${result.modifiedCount} completed appointment(s).`
    );
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  migrateCompletedAt()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}

module.exports = migrateCompletedAt;
