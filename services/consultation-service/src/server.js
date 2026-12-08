require('dotenv').config();
const connectDB = require('./config/db');
const app = require('./app');

const PORT = process.env.PORT || 5005;

connectDB()
  .then(() => {
    app.listen(PORT, () => {
      console.log(
        `Consultation Service running on port ${PORT} [${process.env.NODE_ENV || 'development'}]`
      );
    });
  })
  .catch((err) => {
    console.error('Failed to start Consultation Service:', err.message);
    process.exit(1);
  });
