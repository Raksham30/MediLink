const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const aiRoutes = require('./routes/aiRoutes');
const { getAiConfig, isLlmConfigured } = require('./config/env');

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: [
      'http://localhost:5173',
      'http://localhost:3000',
      process.env.FRONTEND_ORIGIN,
      process.env.FRONTEND_URL,
    ].filter(Boolean),
    credentials: true,
  })
);

if (process.env.NODE_ENV !== 'production') {
  // Never log request bodies (raw symptom text) or authorization headers
  app.use(morgan('dev'));
}

app.use(express.json({ limit: '50kb' }));
app.use(express.urlencoded({ extended: false }));

app.get('/health', (req, res) => {
  const config = getAiConfig();
  res.status(200).json({
    status: 'ok',
    service: 'ai-service',
    llmConfigured: isLlmConfigured(),
    model: config.groqModel,
  });
});

app.use('/api/ai', aiRoutes);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    code: 404,
    message: `Route ${req.originalUrl} not found`,
  });
});

app.use((err, req, res, _next) => {
  // Log only safe error metadata — never raw symptom text or secrets
  console.error('[AIService Error]', {
    name: err?.name || 'Error',
    code: err?.code || err?.statusCode || 500,
    message: err?.message || 'Internal server error.',
  });
  res.status(err.statusCode || 500).json({
    success: false,
    code: err.code || err.statusCode || 500,
    message: err.message || 'Internal server error.',
  });
});

module.exports = app;
