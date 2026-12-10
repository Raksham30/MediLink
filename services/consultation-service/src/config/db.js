const mongoose = require('mongoose');

async function connectDB() {
  const mongoUri =
    process.env.MONGO_URI || 'mongodb://localhost:27017/consultation-db';
  await mongoose.connect(mongoUri, {
    minPoolSize: 2,
    maxPoolSize: 10,
    connectTimeoutMS: 10000,
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 20000,
  });
  console.log(
    `MongoDB connected: ${mongoose.connection.host} [database: ${mongoose.connection.name}]`
  );
}

module.exports = connectDB;
