require('dotenv').config();
const connectDB = require('./config/db');
const app = require('./app');
const { getAiConfig, isLlmConfigured } = require('./config/env');

const PORT = getAiConfig().port;

connectDB()
  .then(() => {
    app.listen(PORT, () => {
      console.log(
        `AI Service running on port ${PORT} [${process.env.NODE_ENV || 'development'}] | LLM configured: ${
          isLlmConfigured() ? 'yes' : 'no'
        }`
      );
    });
  })
  .catch((err) => {
    console.error('Failed to start AI Service:', err.message);
    process.exit(1);
  });
