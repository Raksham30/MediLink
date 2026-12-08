# Phase 5 — Profiles, Avatars, Contact Verification & Doctor Credentials

## Overview
Phase 5 extends MediLink with real patient and doctor profile management, EXIF-stripped square 512×512 profile avatars, E.164 phone OTP & email verification, and Admin-reviewed doctor professional credential verification.

---

## Architecture & Data Models

### 1. Auth Service (`services/auth-service`, Port 5001)
- **User Model (`src/models/User.js`)**: Additive fields:
  - `isEmailVerified`, `emailVerifiedAt` (kept synced with `isVerified`)
  - `phoneNumber` (strict E.164), `isPhoneVerified`, `phoneVerifiedAt`
  - `dateOfBirth`, `gender`, `timezone` (default `Asia/Kolkata`)
  - `medicalProfile` (patient-only private fields: `bloodGroup`, `allergies`, `conditions`, `emergencyContact`)
  - `avatar` (`provider`, `fileId`, `mimeType`, `fileSize`, `updatedAt`)
- **VerificationChallenge (`src/models/VerificationChallenge.js`)**:
  - Stores HMAC-SHA256 hashed 6-digit codes for `phone` and `email` channels, with expiry (`expiresAt`), attempt counter (`attempts` / `maxAttempts`), resend cooldown (`resendAvailableAt`), and single-use replay guard (`consumedAt`).
- **Avatar Pipeline (`src/utils/avatarImage.js` + `src/storage/avatarGridfsStorage.js`)**:
  - Accepts JPEG, PNG, and WebP (magic-byte verified; SVG explicitly rejected).
  - Enforces max size (`MAX_PROFILE_IMAGE_SIZE_MB=5`), crops/resizes to `512×512` WebP via `sharp`, and strips all EXIF/XMP metadata.
  - Stored in MongoDB GridFS bucket `profile_avatars` with reference-safe cleanup of replaced avatars.
- **Production Guard (`src/utils/runtimeConfig.js`)**:
  - Refuses to start if `NODE_ENV=production` and `PHONE_VERIFICATION_PROVIDER=mock`.

### 2. Hospital Service (`services/hospital-service`, Port 5002)
- **DoctorProfile (`src/models/DoctorProfile.js`)**:
  - Linked to Auth Service `User._id` via `doctorId` (and `Hospital.doctors[].doctorId`).
  - Stores `professionalName`, `photoUrl`, `specialization`, `qualifications`, `experienceYears`, `bio`, `languages`, `registrationNumber`, `medicalCouncil`, `registrationYear`, `verificationStatus` (`NOT_SUBMITTED | PENDING | VERIFIED | REJECTED | REVOKED`), `verifiedBadgeText` (`"Professional credentials reviewed by MediLink."`), and `lastRejectionReason`.
- **DoctorVerification (`src/models/DoctorVerification.js`) & GridFS (`doctor_verifications`)**:
  - Stores credential submissions, immutable `submittedSnapshot`, private GridFS document metadata (PDF, JPEG, PNG, WebP; max 5 MB each; max 5 files), `reviewedBy`, `reviewedAt`, `decision`, `decisionReason`, and `auditTrail`.
- **Notifications**:
  - Dispatches idempotent notifications via Appointment Service (`POST /internal/notifications/dispatch`) for `DOCTOR_VERIFICATION_SUBMITTED`, `DOCTOR_VERIFICATION_APPROVED`, `DOCTOR_VERIFICATION_REJECTED`, and `DOCTOR_VERIFICATION_REVOKED`.

### 3. Frontend (`apps/web-app`, Port 3000)
- `/patient/profile` (`PatientProfilePage.jsx`)
- `/doctor/profile` (`DoctorProfilePage.jsx`)
- Admin verification queue (`AdminDoctorVerificationPanel.jsx` in `AdminDashboard.jsx`)
- Enriched `PublicDoctorProfile.jsx` displaying verified badge, qualifications, experience, bio, languages, and photo without exposing personal phone, email, or verification documents.

---

## Endpoints

### Auth Service
- `GET /api/users/me` — Get own profile + computed completeness
- `PATCH /api/users/me` — Update own profile (rejects protected verification/role fields; resets verification flags if phone/email changes)
- `POST /api/users/me/avatar` — Upload/crop/EXIF-strip 512×512 avatar
- `DELETE /api/users/me/avatar` — Remove avatar
- `GET /api/users/me/avatar` — Stream own avatar (authenticated)
- `GET /api/users/public/:userId/avatar` — Stream public doctor avatar (returns 404 for non-doctors)
- `POST /api/users/me/phone/request-verification` — Send 6-digit phone OTP (60s cooldown)
- `POST /api/users/me/phone/verify` — Verify phone OTP
- `POST /api/users/me/email/request-verification` — Send email verification code
- `POST /api/users/me/email/verify` — Verify email code
- `GET /internal/users/:userId/doctor-account` — Internal service endpoint (`x-internal-secret`)

### Hospital Service
- `GET /api/doctors/me/profile` — Doctor self-profile + affiliations + completeness
- `PATCH /api/doctors/me/profile` — Update doctor professional fields (rejects verification/rating/fee fields)
- `POST /api/doctors/me/verification` — Submit credentials + supporting documents (`multipart/form-data`)
- `GET /api/doctors/me/verification` — Get verification status & submission history
- `GET /api/admin/doctor-verifications` — Admin list queue (`?status=...`)
- `GET /api/admin/doctor-verifications/:id` — Admin submission detail
- `GET /api/admin/doctor-verifications/:id/documents/:docId` — Admin private document stream
- `POST /api/admin/doctor-verifications/:id/approve` — Approve credentials
- `POST /api/admin/doctor-verifications/:id/reject` — Reject credentials (reason required)
- `POST /api/admin/doctor-verifications/:id/revoke` — Revoke credentials (reason required)
- `GET /api/doctors/:doctorId` — Public doctor profile (enriched with safe credentials & verified badge)

---

## Environment Variables (`.env.example`)
- `services/auth-service/.env.example`: `MAX_PROFILE_IMAGE_SIZE_MB`, `PROFILE_IMAGE_WIDTH`, `PROFILE_IMAGE_HEIGHT`, `PHONE_VERIFICATION_PROVIDER`, `OTP_EXPIRY_MINUTES`, `OTP_MAX_ATTEMPTS`, `OTP_RESEND_COOLDOWN_SECONDS`, `EMAIL_VERIFICATION_PROVIDER`, `EMAIL_VERIFICATION_EXPIRY_MINUTES`, `DEFAULT_TIMEZONE`.
- `services/hospital-service/.env.example`: `MAX_VERIFICATION_DOC_SIZE_MB`, `MAX_VERIFICATION_DOCS`, `DEFAULT_TIMEZONE`.

---

## Running Tests
- Auth unit tests (offline): `node --test services/auth-service/tests/profileAndVerification.test.js`
- Hospital unit tests (offline): `node --test services/hospital-service/tests/doctorProfileAndVerification.test.js services/hospital-service/tests/doctorRatings.test.js services/hospital-service/tests/doctorDashboardReviews.test.js services/hospital-service/tests/reviewSecurityAndValidation.test.js`
- Frontend tests & build: `npm --prefix apps/web-app test` and `npm --prefix apps/web-app run build`
