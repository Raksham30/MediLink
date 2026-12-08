# Phase 4C: Doctor Consultation Workspace, Family Records, Follow-Ups & Caregiver Reviews

## 1. Summary
Phase 4C completes the family-aware clinical lifecycle:
- Doctors see the actual patient, booker, relationship, and active shared reports in `/doctor/appointments/:appointmentId/consultation`, can add `additionalRemarks` and upload draft PDF attachments, and finalize records to the **actual patient** (`SELF` vs `DEPENDENT`).
- Prescription PDFs (`pdfkit`) render the actual patient's name from `patientSnapshot.fullName`.
- Patients have three separated sections in `/patient/medical-records` (**My Consultation History [SELF only]**, **Medical Reports**, **Friends & Family Records**), plus `/patient/medical-records/family/:dependentId` with **Book Follow-Up**.
- Follow-up recommendations and consultation reports dispatch idempotent notifications (`FOLLOW_UP_RECOMMENDED`, `CONSULTATION_REPORT_AVAILABLE`) with zero clinical details in previews.
- Family reviews are explicitly labeled as `Caregiver review` for the booker while public reviews never expose dependent names or medical information.

---

## 2. Schema & Index Changes
- **`Consultation`** (`services/consultation-service/src/models/Consultation.js`):
  - `appointmentId` (unique), `bookedByUserId`, `patientType` (`SELF | DEPENDENT`), `patientUserId`, `dependentId`, `patientSnapshot`, `doctorId`, `doctorSnapshot`, `hospitalId`, `hospitalSnapshot`, `symptoms`, `assessment`, `prescriptions`, `testsRecommended`, `additionalRemarks`, `followUp`, `sharedReportReferences`, `attachments`, `status` (`DRAFT | FINALIZED`), `version`, `amendments`, `auditTrail`, `finalizedAt`.
- **`FollowUpReminder`** (`services/consultation-service/src/models/FollowUpReminder.js`):
  - `consultationId` (unique), `appointmentId`, `bookedByUserId`, `patientType`, `dependentId`, `patientName`, `doctorId`, `doctorName`, `hospitalId`, `hospitalName`, `recommendedDate`, `notes`, `status`.
- **`Notification`** (`services/appointment-service/src/models/Notification.js`):
  - Added `FOLLOW_UP_RECOMMENDED` and `CONSULTATION_REPORT_AVAILABLE` to `type` enum, plus `details.dependentId` and `details.patientType`.
- **`DoctorReview`** (`services/hospital-service/src/models/DoctorReview.js`):
  - Added `isCaregiverReview` (Boolean, default `false`), excluded from public review serializers.

---

## 3. Endpoints
- `GET /api/consultations/me` (patient, `SELF` only)
- `GET /api/consultations/family/:dependentId` (owner-verified family records)
- `GET /api/consultations/appointment/:appointmentId` (assigned doctor)
- `PUT /api/consultations/appointment/:appointmentId/draft` (assigned doctor)
- `POST /api/consultations/:id/complete` (assigned doctor)
- `POST /api/consultations/:id/amend` (assigned doctor, finalized only)
- `GET /api/consultations/:id/shared-reports` (assigned doctor, re-checks active shares)
- `POST/GET /api/consultations/:id/attachments` & `DELETE /api/consultations/:id/attachments/:reportId` (drafts only)
- `GET /api/consultations/:id/prescription-pdf` (owner or assigned doctor)
- `POST /internal/notifications/dispatch` (Appointment Service internal idempotent notification dispatch)

---

## 4. Migration & Consent Model Notes
- **Migration**: `node services/consultation-service/src/scripts/migrateConsultationIdentity.js --dry-run` backfills historical consultations/reminders as `SELF` idempotently.
- **Caregiver Authorization Model**: Owner-managed with recorded booking consent (`OWNER_BOOKING_CONSENT`). Paying for an appointment does not grant another user unrestricted access; only the owning account (`bookedByUserId`) can view/manage the dependent's records. This attestation is not legal proof of guardianship or medical power of attorney.
