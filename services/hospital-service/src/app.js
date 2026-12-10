const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const hospitalRoutes = require('./routes/hospitalRoutes');
const locationRoutes = require('./routes/locationRoutes');
const doctorProfileRoutes = require('./routes/doctorProfileRoutes');
const doctorReviewRoutes = require('./routes/doctorReviewRoutes');
const adminVerificationRoutes = require('./routes/adminVerificationRoutes');
const reviewRoutes = require('./routes/reviewRoutes');
const internalRoutes = require('./routes/internalRoutes');

const app = express();

// ── Security headers ────────────────────────────────────────
app.use(helmet());

// ── CORS ────────────────────────────────────────────────────
app.use(
  cors({
    origin: ['http://localhost:5173', 'http://localhost:3000', process.env.FRONTEND_ORIGIN].filter(Boolean),
    credentials: true,
  })
);

// ── Request logging (dev only) ──────────────────────────────
if (process.env.NODE_ENV !== 'production') {
  app.use(morgan('dev'));
}

// ── Body parsing ────────────────────────────────────────────
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: false }));

// ── Health check ────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', service: 'hospital-service' });
});

// ── API routes ──────────────────────────────────────────────
app.use('/api/hospitals', hospitalRoutes);
app.use('/api/locations', locationRoutes);
app.use('/api/doctors', doctorProfileRoutes);
app.use('/api/doctors', doctorReviewRoutes);
app.use('/api/admin', adminVerificationRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/internal/doctors', internalRoutes);

// ── 404 handler ─────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.originalUrl} not found`,
    code: 404,
  });
});

// ── Centralized error handler ───────────────────────────────
app.use((err, req, res, _next) => {
  const statusCode = err.statusCode || 500;
  const message = err.message || 'Internal server error';

  if (process.env.NODE_ENV !== 'production') {
    console.error('Error:', err);
  }

  res.status(statusCode).json({
    success: false,
    message,
    code: statusCode,
  });
});

module.exports = app;
