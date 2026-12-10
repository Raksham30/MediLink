const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const familyMemberRoutes = require('./routes/familyMemberRoutes');
const internalRoutes = require('./routes/internalRoutes');
const { errorHandler } = require('./middleware/errorHandler');

const app = express();

// ── Security headers ────────────────────────────────────────
app.use(helmet());

// ── CORS ────────────────────────────────────────────────────
// credentials: true is required for the browser to send/receive
// httpOnly cookies (refresh token) cross-origin.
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

// ── Cookie parsing ──────────────────────────────────────────
app.use(cookieParser());

// ── Health check ────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', service: 'auth-service' });
});

// ── API routes ──────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/family-members', familyMemberRoutes);
app.use('/internal/users', internalRoutes);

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
