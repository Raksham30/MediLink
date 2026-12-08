# Phase 3: Verified Doctor Reviews, Ratings & Moderation

## 1. Architecture Overview

The Phase 3 Doctor Reviews & Ratings system spans four services and the React web application:

- **Appointment Service (`services/appointment-service`)**
  - Tracks consultation completion (`completedAt`, `consultationFinalized`) and exposes internal review eligibility endpoints (`GET /api/internal/appointments/:appointmentId/review-eligibility`, `GET /api/internal/appointments/patient/:patientId/completed`).
  - Dispatches idempotent `REVIEW_REQUEST` notifications (`sendReviewRequestNotification`) upon consultation finalization without failing appointment completion if notification delivery errors.
- **Auth Service (`services/auth-service`)**
  - Exposes internal public reviewer identity lookup (`GET /api/internal/users/:userId/public-reviewer`) protected by `verifyInternalService`, returning only safe display metadata (`displayName`, `avatarUrl`) and never private fields (`email`, `phone`, `dob`, `passwordHash`).
- **Hospital Service (`services/hospital-service`)**
  - Owns `DoctorReview`, `DoctorRatingSummary`, `ReviewDismissal`, `ReviewReport`, and append-only `ReviewModerationLog`.
  - Maintains `DoctorRatingSummary` (`ratingSum`, `totalReviews`, `averageRating`, `ratingDistribution`) atomically on create, edit, soft-delete, admin hide, and admin restore via `ratingAggregateService.js`.
  - Enriches hospital/doctor list and search endpoints (`GET /api/hospitals/public`, `GET /api/doctors`) with batched `ratingSummary` lookups (single `$in` query, no N+1 queries) and supports `Highest Rated` sorting via the `{ averageRating: -1, totalReviews: -1 }` index.
- **Web App (`apps/web-app`)**
  - Reusable accessible UI components (`StarRating`, `InteractiveStarRating`, `ReviewForm`, `ReviewModal`, `DoctorRatingBadge`, `DoctorRatingSummary`, `RatingDistribution`, `DoctorReviewCard`, `ReviewFilters`, `DoctorReviewsSection`, `ReportReviewDialog`, `PatientReviewActions`, `PatientReviewModals`, `DoctorReviewsDashboard`).
  - Automatic prompt orchestration (`ReviewPromptContext` / `useReviewPrompt`) with single-popup-per-session limit, central blocking workflow guards (`reviewBlocking.js` covering `CheckoutPage`, `BookingModal`, Razorpay checkout, and auth routes), `REVIEW_REQUEST` notification entry, and batch appointment history integration.

---

## 2. API Endpoints

### Public Doctor & Review Endpoints (`services/hospital-service`, Unauthenticated)
| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/doctors` | Search/list public doctors with `ratingSummary` (`q`, `specialization`, `hospitalId`, `sort=highest_rated\|name`) |
| `GET` | `/api/doctors/:doctorId` | Public doctor profile, fee, and `ratingSummary` |
| `GET` | `/api/doctors/:doctorId/rating-summary` | Aggregate rating summary (`averageRating`, `totalReviews`, `hasReviews`, `ratingDistribution`) |
| `GET` | `/api/doctors/:doctorId/reviews` | Paginated `PUBLISHED` reviews (`page`, `limit` max 50, `sort=recent\|highest\|lowest`, `rating=1..5`) |

### Authenticated Patient Endpoints (`services/hospital-service`, `role: 'patient'`)
| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/reviews` | Submit a verified review (`appointmentId`, `rating` 1..5, optional `feedback` <= 1000, `publicConsent: true`) |
| `PATCH` | `/api/reviews/:reviewId` | Edit own review (increments `version`, sets `editedAt`, updates aggregate) |
| `DELETE` | `/api/reviews/:reviewId` | Soft-delete own review (scrubs feedback, sets `status: 'DELETED'`, updates aggregate) |
| `GET` | `/api/reviews/me` | Batch-fetch patient's own non-deleted reviews |
| `GET` | `/api/reviews/eligible` | List completed, unreviewed, non-cooled-down appointments (most recent first) |
| `GET` | `/api/reviews/appointment/:appointmentId` | Fetch review + eligibility for a specific appointment |
| `POST` | `/api/reviews/appointment/:appointmentId/dismiss` | Record dismissal cooldown (`ReviewDismissal`) |

### Authenticated Doctor & Moderation Endpoints (`services/hospital-service`)
| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/doctors/me/reviews` | `doctor` | Read-only ratings & reviews resolved strictly from JWT `req.user.userId` |
| `POST` | `/api/reviews/:reviewId/report` | Any auth | Report an inappropriate review (`reason` enum, optional `note` <= 500) |
| `GET` | `/api/reviews/admin/reports` | `admin` | List moderation reports |
| `POST` | `/api/reviews/admin/:reviewId/hide` | `admin` | Hide a review from public views & aggregate (audited) |
| `POST` | `/api/reviews/admin/:reviewId/restore` | `admin` | Restore a hidden review (audited) |
| `POST` | `/api/reviews/admin/reports/:reportId/dismiss` | `admin` | Dismiss a report without hiding the review (audited) |

---

## 3. Environment Variables

- `REVIEW_DISMISS_COOLDOWN_HOURS` (Hospital Service, default `72`): Duration in hours before a dismissed review prompt becomes eligible for automatic prompting again.
- `INTERNAL_SERVICE_SECRET` (Auth, Appointment, Hospital Services): Shared HMAC/header secret for internal service-to-service calls.
- `APPOINTMENT_SERVICE_URL` / `AUTH_SERVICE_URL` (Hospital Service): Base URLs for internal eligibility and public reviewer profile lookups.
- `VITE_HOSPITAL_API_URL` (Web App, default `http://localhost:5002`): Hospital service base URL for review APIs.

---

## 4. Data Lifecycle, Privacy & Retention Notes

- **Identity & Privacy Allow-listing**: Public serializers (`serializePublicReview`, `getPublicDoctorProfile`, `getMyDoctorReviews`) strictly allow-list safe fields (`id`, `rating`, `feedback`, `reviewerDisplayName`, `reviewerAvatarUrl`, `isVerifiedAppointment`, `publishedAt`, `editedAt`, `isEdited`). Private identifiers (`patientId`, `appointmentId`, `hospitalId`, `email`, `phone`, `dob`, `paymentId`, moderation metadata) are never returned to public or doctor-facing endpoints.
- **Plain-Text Enforcement**: Backend validation (`reviewValidation.js`) rejects HTML tags, script URIs, and external links; frontend components render plain text only (no `dangerouslySetInnerHTML`).
- **Soft-Delete & Scrubbing**: Deleting a review sets `status: 'DELETED'`, scrubs `feedback`, removes its contribution from `DoctorRatingSummary`, and preserves the record for audit/re-review restoration without duplicate reviews per appointment.
- **Append-Only Moderation Audit**: `ReviewModerationLog` blocks updates and deletes at the schema level.
- **Aggregate Reconciliation**: Run `npm --prefix services/hospital-service run reconcile:ratings` to rebuild `DoctorRatingSummary` strictly from `PUBLISHED` `DoctorReview` documents.

---

## 5. Running Tests

```bash
# Frontend review component, API client, blocking, and E2E state tests
npm --prefix apps/web-app test

# Frontend production build verification
npm --prefix apps/web-app run build

# Offline backend unit tests (no MongoDB required)
node --test \
  services/hospital-service/tests/doctorRatings.test.js \
  services/hospital-service/tests/doctorDashboardReviews.test.js \
  services/hospital-service/tests/reviewSecurityAndValidation.test.js

# Full service suites (require MongoDB & network access)
npm run test:hospital
npm run test:appointment
npm run test:payment
npm --prefix services/auth-service test

# Rating aggregate reconciliation (requires MongoDB)
npm --prefix services/hospital-service run reconcile:ratings
```

---

## 6. Known Limitations

- **Database-backed Integration Suites & Reconciliation**: `npm run test:hospital`, `npm run test:appointment`, `npm run test:payment`, `auth-service` DB tests, and `reconcile:ratings` require a reachable MongoDB instance (Atlas SRV DNS is blocked in offline/sandboxed environments).
- **Frontend Test Environment**: Component tests in `apps/web-app/tests/` use `node --test`, `esbuild`, and `react-dom/server` (`renderToStaticMarkup`) rather than a full browser DOM (`jsdom`/Playwright), so interactive DOM focus-trap and live Razorpay widget events are verified structurally and via pure state-logic unit tests.
- **Manual Review Entry**: Patients who dismiss the automatic prompt can still write a review at any time from their appointment history (`"Write a Review"`) or by clicking the `REVIEW_REQUEST` notification.
