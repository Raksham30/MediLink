const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const medicalReportRoutes = require('./routes/medicalReportRoutes');
const medicalReportShareRoutes = require('./routes/medicalReportShareRoutes');
const consultationRoutes = require('./routes/consultationRoutes');
const internalRoutes = require('./routes/internalRoutes');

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
  app.use(morgan('dev'));
}

app.use(express.json({ limit: '50kb' }));
app.use(express.urlencoded({ extended: false }));

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', service: 'consultation-service' });
});

app.use('/api/medical-reports', medicalReportRoutes);
app.use('/api/medical-report-shares', medicalReportShareRoutes);
app.use('/api/consultations', consultationRoutes);
app.use('/internal/medical-reports', internalRoutes);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    code: 404,
    message: `Route ${req.originalUrl} not found`,
  });
});

app.use((err, req, res, _next) => {
  console.error('[ConsultationService Error]', err);
  res.status(err.statusCode || 500).json({
    success: false,
    code: err.code || err.statusCode || 500,
    message: err.message || 'Internal server error.',
  });
});

module.exports = app;
