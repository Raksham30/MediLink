# MediLink

**A full-stack, multi-hospital healthcare appointment, medical records, payment, and AI health navigation platform built with React + Vite, 6 Node.js/Express microservices, MongoDB Atlas + GridFS, Razorpay Test Mode, and Groq SDK.**

[![Node.js](https://img.shields.io/badge/Node.js-Express-339933?style=flat-square&logo=node.js&logoColor=white)](https://expressjs.com/)
[![React](https://img.shields.io/badge/React-Vite-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Atlas%20%2B%20GridFS-47A248?style=flat-square&logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![Razorpay](https://img.shields.io/badge/Payments-Razorpay%20Test%20Mode-02042B?style=flat-square)](https://razorpay.com/)
[![Jest](https://img.shields.io/badge/Testing-Jest%2020%2F20-C21325?style=flat-square&logo=jest&logoColor=white)](https://jestjs.io/)

## Project Documentation

| Document | Format | Access |
| --- | --- | --- |
| Final Project Presentation | PPTX | [View Presentation](./documentation/MediLink_BEE_Final_Presentation.pptx) |
| Jest Testing Report | Markdown | [View Testing Report](./documentation/JEST_TESTING_REPORT.md) |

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

## Key Features

1. **Authentication & RBAC (`5001`):** User registration with email OTP + welcome email, login with 6-digit email OTP, JWT RBAC (`patient`, `doctor`, `admin`), dependent family member management, and GridFS profile avatars.
2. **Hospital Discovery & Pricing (`5002`):** GPS (`2dsphere`), city, and state hospital/doctor discovery, 3-level authoritative fee hierarchy in integer paise (`Doctor > Category > Hospital`), doctor verification, and verified patient reviews with moderation.
3. **Appointments & 10-Min Slot Holds (`5003`):** Dynamic slot generation, atomic 10-minute `SlotHold` transactions preventing double-booking, self/dependent bookings, and transactional cancellations.
4. **Payments & Refunds (`5004`):** Razorpay Test Mode checkout, HMAC-SHA256 payment & webhook verification, idempotent webhook processing, and automated refund initiation on cancellation.
5. **Consultations & Medical Reports (`5005`):** GridFS PDF medical report uploads, explicit consent-gated sharing, clinical remarks/amendments, prescription PDF downloads, and follow-up reminders.
6. **AI Health Navigation (`5006`):** Groq LLM symptom guidance validated by Zod schemas, negation-aware safety layer with India emergency override (`112` / Tele-MANAS / KIRAN), and deterministic real-doctor ranking (no LLM doctor selection).

## Quick Start

```bash
# Install root devDependencies (Jest, concurrently) and all service/web dependencies
npm install
npm run install:all

# Backfill existing hospital records with default ₹2.00 (200 paise) pricing
npm --prefix services/hospital-service run migrate:pricing

# Backfill default empty rating summaries for existing doctors (no fabricated ratings)
npm --prefix services/hospital-service run migrate:ratings

# Rebuild doctor rating summaries idempotently from published reviews
npm --prefix services/hospital-service run reconcile:ratings

# Start all 6 microservices + React web app
npm run dev
```

## Razorpay Configuration (Phase 1)

1. Configure `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in `services/payment-service/.env` (never expose `RAZORPAY_KEY_SECRET` or `RAZORPAY_WEBHOOK_SECRET` to the frontend).
2. For local webhook testing, expose port `5004` via an HTTPS tunnel (e.g., `ngrok http 5004` or `cloudflared tunnel --url http://localhost:5004`) and register `https://<your-tunnel-domain>/api/payments/webhook` in the Razorpay Dashboard.
3. Select webhook events: `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`.

## Verified Reviews & Internal Service Auth

Configure internal service-to-service communication in each service's `.env`:
- `INTERNAL_SERVICE_SECRET` (shared secret across all microservices)
- `APPOINTMENT_SERVICE_URL=http://localhost:5003` and `AUTH_SERVICE_URL=http://localhost:5001` in `services/hospital-service/.env`
- `REVIEW_DISMISS_COOLDOWN_HOURS=24` (optional cooldown override for dismissed review popups)

## Automated Tests

```bash
# Run the 20 Jest unit tests (5 per team member)
npm run test:jest

# Run per-service test suites
npm run test:hospital
npm run test:appointment
npm run test:payment
npm run test:consultation
npm run test:ai
```

## Team and Contributors

- **Rajatvir Pandhi (`2410998570`)** — AI Service (`5006`), Slot Holds & Review Backend
- **Simran Arora (`2410998585`)** — Hospital Discovery, Consultation (`5005`) & Dashboards
- **Raksham Sharma (`24109985871`)** — Payment Service (`5004`), Razorpay & Frontend UI
- **Rehat Singh Jagirdar (`2410998574`)** — Auth OTP/SMTP (`5001`), Slot Lifecycle & Notifications
