require('dotenv').config();
const mongoose = require('mongoose');
const Hospital = require('../models/Hospital');
const { generateDemoDataset, summarizeDataset } = require('./demoSeedGenerator');

const BATCH_SIZE = 50;

async function seedDemo({
  dryRun = false,
  seed = process.env.DEMO_RANDOM_SEED || 'medilink-demo-v1',
  defaultFeeRupees = process.env.DEMO_DEFAULT_CONSULTATION_FEE,
} = {}) {
  const generated = generateDemoDataset({ seed, defaultFeeRupees });
  const summary = summarizeDataset(generated.hospitals);
  const approxJsonBytes = Buffer.byteLength(JSON.stringify(generated.hospitals), 'utf8');

  if (dryRun) {
    return {
      dryRun: true,
      version: generated.version,
      seed: generated.seed,
      approxJsonBytes,
      summary,
      sampleHospital: generated.hospitals[0],
    };
  }

  let matchedCount = 0;
  let upsertedCount = 0;
  let modifiedCount = 0;

  for (let i = 0; i < generated.hospitals.length; i += BATCH_SIZE) {
    const batch = generated.hospitals.slice(i, i + BATCH_SIZE);
    const ops = batch.map((h) => ({
      updateOne: {
        filter: { demoHospitalCode: h.demoHospitalCode },
        update: { $set: h },
        upsert: true,
      },
    }));

    const result = await Hospital.bulkWrite(ops, { ordered: false });
    matchedCount += result.matchedCount || 0;
    upsertedCount += result.upsertedCount || 0;
    modifiedCount += result.modifiedCount || 0;
    console.log(
      `[seed:demo] Processed batch ${Math.floor(i / BATCH_SIZE) + 1}/${Math.ceil(
        generated.hospitals.length / BATCH_SIZE
      )} (upserted=${result.upsertedCount || 0}, matched=${result.matchedCount || 0})`
    );
  }

  return {
    dryRun: false,
    version: generated.version,
    seed: generated.seed,
    matchedCount,
    upsertedCount,
    modifiedCount,
    summary,
  };
}

if (require.main === module) {
  const isDryRun = process.argv.includes('--dry-run');
  (async () => {
    try {
      if (!isDryRun) {
        if (!process.env.MONGO_URI) {
          throw new Error('MONGO_URI is required to run seed:demo');
        }
        await mongoose.connect(process.env.MONGO_URI);
        console.log('[seed:demo] Connected to MongoDB.');
      }

      const result = await seedDemo({ dryRun: isDryRun });
      console.log('[seed:demo] Result:', JSON.stringify({
        dryRun: result.dryRun,
        version: result.version,
        seed: result.seed,
        ...(result.approxJsonBytes ? { approxJsonBytes: result.approxJsonBytes } : {}),
        ...(result.dryRun ? {} : {
          matchedCount: result.matchedCount,
          upsertedCount: result.upsertedCount,
          modifiedCount: result.modifiedCount,
        }),
        summary: result.summary,
      }, null, 2));

      if (!isDryRun) {
        await mongoose.disconnect();
      }
      process.exit(0);
    } catch (err) {
      console.error('[seed:demo] Error:', err.message);
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
      process.exit(1);
    }
  })();
}

module.exports = { seedDemo };
