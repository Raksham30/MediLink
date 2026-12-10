const mongoose = require('mongoose');

async function connectDB() {
  const mongoUri =
    process.env.MONGO_URI || 'mongodb://localhost:27017/consultation-db';
  await mongoose.connect(mongoUri);
  console.log(
    `MongoDB connected: ${mongoose.connection.host} [database: ${mongoose.connection.name}]`
  );
}

module.exports = connectDB;
