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
| Web App | `apps/web-app` | `3000` | — |

## Quick Start

```bash
# Install all dependencies
npm run install:all

# Backfill existing hospital records with default ₹2.00 (200 paise) pricing
npm --prefix services/hospital-service run migrate:pricing

# Start all services + web app
npm run dev
```

## Razorpay Configuration (Phase 1)

1. Configure `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in `services/payment-service/.env` (never expose `RAZORPAY_KEY_SECRET` or `RAZORPAY_WEBHOOK_SECRET` to the frontend).
2. For local webhook testing, expose port `5004` via an HTTPS tunnel (e.g., `ngrok http 5004` or `cloudflared tunnel --url http://localhost:5004`) and register `https://<your-tunnel-domain>/api/payments/webhook` in the Razorpay Dashboard.
3. Select webhook events: `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`.

## Verified Doctor Reviews

Hospital Service owns reviews and exposes public doctor profiles at `/doctors/:doctorId`. Appointment Service verifies ownership, the assigned doctor, check-in, completion, and a confirmed paid or zero-fee booking. It checks with Consultation Service that the matching consultation was finalized and published. Auth Service supplies the patient's display name after the patient consents to publication.

Add the same non-default `INTERNAL_SERVICE_SECRET` to Auth, Hospital, Appointment, and Consultation services. Keep the existing Payment Service on the same shared secret. Configure the same `JWT_SECRET` in the services that issue or verify access tokens. Hospital Service accepts `AUTH_SERVICE_URL` and `APPOINTMENT_SERVICE_URL`, defaulting to ports 5001 and 5003. Appointment Service uses its existing `CONSULTATION_SERVICE_URL` setting, which defaults to port 5005. Set `REVIEW_DISMISSAL_HOURS` on Hospital Service to override the default 24-hour reminder cooldown.

Hospital Service creates the review, dismissal, and report indexes at startup. Existing data requires no review migration. A completed appointment becomes eligible once both services can verify it, and historical appointments receive no bulk notifications. Rating summaries group published reviews on demand and use the exact rating sum divided by the published review count.

The consultation outbox retries new review requests independently of clinical completion. The patient dashboard polls every 30 seconds and can display one automatic popup per browser sign-in session. Patients can also use the notification or appointment history to write a review. Deletion removes the feedback and reviewer snapshot from the stored review record and retains the appointment association for future resubmission. Hospital admins can hide or restore reported reviews for hospitals they manage.

Use a dedicated MongoDB test database when running the backend suites. The Appointment Service tests exercise transactional booking and cancellation and require a replica set.

## Automated Tests

```bash
npm run test:hospital
npm run test:appointment
npm run test:payment
npm run test:consultation
```
