const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const paymentRoutes = require('./routes/paymentRoutes');
const internalRoutes = require('./routes/internalRoutes');
const { handleRazorpayWebhook } = require('./controllers/webhookController');
const { errorHandler } = require('./middleware/errorHandler');

const app = express();

// ── Security headers ────────────────────────────────────────
app.use(helmet());

// ── CORS ────────────────────────────────────────────────────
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

// ── Request logging (dev only) ──────────────────────────────
if (process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

// ── Razorpay Webhook Route (MUST be before global JSON parser) ──
app.post(
  '/api/payments/webhook',
  express.raw({ type: 'application/json', limit: '1mb' }),
  handleRazorpayWebhook
);

// ── Body parsing ────────────────────────────────────────────
app.use(express.json({ limit: '20kb' }));
app.use(express.urlencoded({ extended: false }));

// ── Health check ────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', service: 'payment-service' });
});

// ── Payment API routes ──────────────────────────────────────
app.use('/api/payments', paymentRoutes);
app.use('/internal/payments', internalRoutes);

// ── 404 handler ─────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.originalUrl} not found`,
    code: 404,
  });
});

// ── Centralized error handler ───────────────────────────────
app.use(errorHandler);

module.exports = app;
