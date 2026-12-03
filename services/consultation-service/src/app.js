const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const consultationRoutes = require('./routes/consultationRoutes');
const internalRoutes = require('./routes/internalRoutes');
const { errorHandler } = require('./middleware/errorHandler');

const app = express();

app.use(helmet());

const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:3000',
  process.env.FRONTEND_URL,
  process.env.FRONTEND_ORIGIN,
].filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);

if (process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: false }));

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', service: 'consultation-service' });
});

app.use('/api/consultations', consultationRoutes);
app.use('/internal/consultations', internalRoutes);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.originalUrl} not found`,
    code: 404,
  });
});

app.use(errorHandler);

module.exports = app;
