# MediLink

MediLink is a microservices-based hospital appointment booking platform built with React + Vite, Node.js + Express, MongoDB + Mongoose, and Razorpay Standard Checkout.

## Services & Ports

| Service | Directory | Default Port | Database |
| --- | --- | --- | --- |
| Auth Service | `services/auth-service` | `5001` | `auth-db` |
| Hospital Service | `services/hospital-service` | `5002` | `hospital-db` |
| Appointment Service | `services/appointment-service` | `5003` | `appointment-db` |
| Payment Service | `services/payment-service` | `5004` | `payment-db` |
| Consultation Service | `services/consultation-service` | `5005` | `consultation-db` |
| AI Service | `services/ai-service` | `5006` | `ai-db` |
| Web App | `apps/web-app` | `3000` | — |

## Quick Start

```bash
# Install all dependencies
npm run install:all

# Backfill existing hospital records with default ₹2.00 (200 paise) pricing
npm --prefix services/hospital-service run migrate:pricing

# Backfill default empty rating summaries for existing doctors (no fabricated ratings)
npm --prefix services/hospital-service run migrate:ratings

# Rebuild doctor rating summaries idempotently from published reviews
npm --prefix services/hospital-service run reconcile:ratings

# Start all services + web app
npm run dev
```

## Razorpay Configuration (Phase 1)

1. Configure `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in `services/payment-service/.env` (never expose `RAZORPAY_KEY_SECRET` or `RAZORPAY_WEBHOOK_SECRET` to the frontend).
2. For local webhook testing, expose port `5004` via an HTTPS tunnel (e.g., `ngrok http 5004` or `cloudflared tunnel --url http://localhost:5004`) and register `https://<your-tunnel-domain>/api/payments/webhook` in the Razorpay Dashboard.
3. Select webhook events: `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`.

## Verified Reviews Configuration (Phase 3)

Configure internal service-to-service communication in `services/hospital-service/.env`, `services/appointment-service/.env`, and `services/auth-service/.env`:
- `INTERNAL_SERVICE_SECRET` (shared secret across `auth-service`, `hospital-service`, and `appointment-service`)
- `APPOINTMENT_SERVICE_URL=http://localhost:5003` and `AUTH_SERVICE_URL=http://localhost:5001` in `services/hospital-service/.env`
- `REVIEW_DISMISS_COOLDOWN_HOURS=24` (optional cooldown override for dismissed review popups)

## Automated Tests

```bash
npm run test:hospital
npm run test:appointment
npm run test:payment
npm run test:consultation
npm run test:ai
```
