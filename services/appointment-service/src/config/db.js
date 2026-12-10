const mongoose = require('mongoose');

/**
 * Connect to MongoDB with retries.
 * This service owns its own database: appointment-db.
 */
const connectDB = async (retries = 5, delay = 2000) => {
  const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/appointment-db';
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const conn = await mongoose.connect(mongoUri, {
        minPoolSize: 2,
        maxPoolSize: 10,
        connectTimeoutMS: 10000,
        serverSelectionTimeoutMS: 10000,
        socketTimeoutMS: 20000,
      });
      console.log(`MongoDB connected: ${conn.connection.host} [database: ${conn.connection.name}]`);
      return conn;
    } catch (error) {
      console.error(`[MongoDB] Connection attempt ${attempt}/${retries} failed: ${error.message}`);
      if (attempt < retries) {
        console.log(`[MongoDB] Retrying in ${delay / 1000}s...`);
        await new Promise((resolve) => setTimeout(resolve, delay));
      } else {
        console.error('All MongoDB connection attempts failed. Exiting.');
        process.exit(1);
      }
    }
  }
};

module.exports = connectDB;
