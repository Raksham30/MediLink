# MediLink Payment Service

Razorpay payment microservice for the MediLink hospital appointment booking platform (`payment-db`).

## Features

- Razorpay Order creation with database-backed concurrency control and timeout reconciliation
- HMAC SHA-256 payment signature verification (`crypto.timingSafeEqual`) + Razorpay API capture check
- Raw-body Razorpay webhook verification & deduplication (`payment.authorized`, `payment.captured`, `order.paid`, `payment.failed`, `refund.processed`, `refund.failed`)
- Idempotent appointment confirmation via authenticated internal Appointment Service API
- Automatic full refund initiation when a captured late payment cannot confirm an unavailable slot
- Minimal persistent recovery worker for transient appointment-service outages and incomplete webhooks
- Patient payment history (`GET /api/payments/history`) and Admin hospital-scoped transaction reporting (`GET /api/payments/admin/transactions`)

## Setup

```bash
cd services/payment-service
npm install
cp .env.example .env
# Fill in MONGO_URI, JWT_SECRET, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, INTERNAL_SERVICE_SECRET
npm run dev
```

Runs on port **5004** by default.

## Tests

```bash
npm test
```
