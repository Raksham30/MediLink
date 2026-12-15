# MediLink

**A full-stack, multi-hospital healthcare appointment, medical records, payment, and AI health navigation platform built with React + Vite, 6 Node.js/Express microservices, MongoDB Atlas + GridFS, Razorpay Test Mode, Google Gmail API, and Groq SDK.**

[![Live Demo](https://img.shields.io/badge/Live%20App-medi--link--xi.vercel.app-0F766E?style=flat-square)](https://medi-link-xi.vercel.app/)
[![Node.js](https://img.shields.io/badge/Node.js-Express-339933?style=flat-square&logo=node.js&logoColor=white)](https://expressjs.com/)
[![React](https://img.shields.io/badge/React-Vite-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Atlas%20%2B%20GridFS-47A248?style=flat-square&logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![Razorpay](https://img.shields.io/badge/Payments-Razorpay%20Test%20Mode-02042B?style=flat-square)](https://razorpay.com/)
[![Jest](https://img.shields.io/badge/Testing-Jest%2020%2F20-C21325?style=flat-square&logo=jest&logoColor=white)](https://jestjs.io/)

## Live Deployment

| Component | Platform | Production URL |
| --- | --- | --- |
| Web App (React + Vite) | Vercel | https://medi-link-xi.vercel.app/ |
| Auth Service | Railway | https://medilink-auth-production.up.railway.app |
| Hospital Service | Railway | https://medilink-hospital-production.up.railway.app |
| Appointment Service | Railway | https://medilink-appointment-production.up.railway.app |
| Payment Service | Railway | https://medilink-payment-production.up.railway.app |
| Consultation Service | Railway | https://medilink-consultation-production.up.railway.app |
| AI Service | Railway | https://medilink-ai-production.up.railway.app |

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

1. **Authentication, Profiles & Notifications (`5001`, `5003`):** User registration and login with 6-digit email OTP + welcome emails via **Google Gmail API**, JWT RBAC (`patient`, `doctor`, `admin`), patient profiles & GridFS avatars, location context, admin analytics, payment history, and appointment notifications/reminders.
2. **Hospital Discovery, Demo Seed & Verified Reviews (`5002`):** GPS (`2dsphere` + `$geoNear`), city, and state hospital/doctor discovery (including deterministic demo dataset of 300 hospitals and ~3,000 doctors), 3-level authoritative fee hierarchy in integer paise (`Doctor > Category > Hospital`), verified patient reviews (1 per completed appointment), Manage Review (view/edit/delete), `DoctorRatingSummary` aggregation, and admin review moderation.
3. **Appointments, 10-Min Slot Holds & Rescheduling (`5003`):** Dynamic slot generation, atomic 10-minute `SlotHold` locks (`findOneAndUpdate` + unique `{ doctorId, date }` index catching `11000` as `409 Conflict`), application-level `expiresAt > now` enforcement, self/dependent bookings, transactional rescheduling, and cancellations.
4. **Payments & Refunds (`5004`):** Razorpay Test Mode checkout, HMAC-SHA256 payment & webhook signature verification (`timingSafeEqual`), idempotent webhook processing (`WebhookEvent`), payment recovery, and automated refund initiation on cancellation.
5. **Consultations, Family Booking & Medical Reports (`5005`, `5001`):** Dependent/family-member management and booking, GridFS PDF medical report uploads with buffer/size validation, explicit consent-gated sharing & revocation, doctor consultation workspace, prescription PDF downloads, and follow-up reminders.
6. **AI Health Navigation (`5006`):** Groq SDK (`openai/gpt-oss-20b`) symptom guidance & specialist navigation validated by Zod schemas, deterministic backend safety layer (`safetyService.js`) with negation-aware emergency detection (`112` / Tele-MANAS / KIRAN), unsafe diagnosis/dosage filtering, and deterministic real-doctor ranking (Bayesian rating, distance, 7-day availability, experience).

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

## Internal Service Authentication & Configuration

All service-to-service calls (`/internal/...`) authenticate using the `x-internal-secret` header (`INTERNAL_SERVICE_SECRET`) so no microservice ever accesses another service's MongoDB database directly:
- Configure `INTERNAL_SERVICE_SECRET` consistently across all 6 services.
- Configure `GROQ_API_KEY` in `services/ai-service/.env` for AI Health Navigation.
- Configure `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in `services/payment-service/.env` (never expose secrets to the frontend).
- Configure Google Gmail API credentials in `services/auth-service/.env` for OTP and welcome email delivery.

## Automated Testing (Jest)

MediLink uses **4 approved Jest suites (20 tests total)** — 5 unit/module tests per team member:

| Team Member | Test Suite | Tests | Focus |
| --- | --- | ---: | --- |
| Rajatvir Pandhi | `tests/jest/rajatvir.aiSafety.test.js` | 5 | AI emergency detection, negation handling, self-harm crisis override & unsafe output filtering |
| Simran Arora | `tests/jest/simran.discoveryAndRecords.test.js` | 5 | Locations dataset, deterministic demo seed, dependent identity, GridFS PDF validation & prescription PDF |
| Raksham Sharma | `tests/jest/raksham.paymentSignature.test.js` | 5 | Razorpay HMAC-SHA256 payment signature generation and verification |
| Rehat Singh Jagirdar | `tests/jest/rehat.authRbac.test.js` | 5 | JWT authentication and RBAC authorization middleware |

```bash
# Run all 4 approved Jest suites (20/20 tests)
npm run test:jest
```

> Latest verified run: `Test Suites: 4 passed, 4 total | Tests: 20 passed, 20 total (12.239 s)`

## Team and Contributors

| Team Member | Registration No. | Main Contribution | Key Responsibilities |
| --- | --- | --- | --- |
| **Rajatvir Pandhi** | `2410998570` | AI Assistant, Booking Engine & Reviews | AI service (`5006`) & safety/negation layer, 10-minute slot holds & race-condition prevention, rescheduling, verified review eligibility/backend, Manage Review (view/edit/delete), rating aggregation & admin review moderation. |
| **Simran Arora** | `2410998585` | Hospital Discovery, Medical Records & Consultation | Hospital discovery & demo seed data, family-member management & dependent booking, GridFS medical report PDF upload/sharing, doctor consultation workspace & prescription PDFs. |
| **Raksham Sharma** | `2410998571` | Payment System & Pricing | Razorpay Test Mode integration, HMAC-SHA256 payment verification, idempotent webhooks, 3-level integer-paise pricing hierarchy, appointment cancellation/refund integration & payment recovery. |
| **Rehat Singh Jagirdar** | `2410998574` | Authentication, Profiles, Admin UI & Notifications | OTP/Google Gmail API authentication & welcome emails, JWT/RBAC middleware, patient profiles & avatars, location context/API updates, admin dashboard & analytics, payment history & notifications/reminders. |