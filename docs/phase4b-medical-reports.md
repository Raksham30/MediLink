# Phase 4B: Private PDF Medical Reports & Selective Booking-Time Sharing

## 1. Summary
Phase 4B implements private PDF medical report storage in `consultation-service` (port `5005`) and selective, consent-gated report sharing during booking.

---

## 2. Storage, Validation & Security
- **Storage Abstraction (`services/consultation-service/src/storage/`)**:
  - Interface: `uploadFile`, `getFile`, `deleteFile`, `getFileMetadata`.
  - Default provider: GridFS (`MEDICAL_FILE_STORAGE_PROVIDER=gridfs`, bucket `medical_reports`).
  - No Base64 in normal documents, no public directories, no public URLs. Files stream exclusively through authenticated endpoints with `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, and sanitized `Content-Disposition`.
  - Incomplete/failed uploads and DB-rollback orphans are deleted from GridFS immediately.
- **PDF Validation (`services/consultation-service/src/utils/pdfValidation.js`)**:
  - Checks `%PDF-` magic bytes, parses via `pdf-lib` (`ignoreEncryption: false` — rejects encrypted or malformed files), enforces `MAX_MEDICAL_REPORT_SIZE_MB` (default `20`), per-user quota `MAX_MEDICAL_STORAGE_PER_USER_MB` (default `200`), and computes SHA-256 checksums.
- **Malware Scanning Limitation**:
  - `clamscan`/`clamdscan` is not installed in this environment; uploaded PDFs are **not** malware-scanned and **must not** be described as production-safe without an antivirus/malware scanning pipeline.

---

## 3. Schema & Index Changes
- **`MedicalReport`**: `ownerUserId`, `patientType`, `dependentId`, `title`, `category` (9 categories), `description`, `reportDate`, `hospitalName`, `doctorName`, `source`, `consultationId`, `appointmentId`, `storage`, `uploadedBy`, `status` (`ACTIVE | DELETED | QUARANTINED`), `deletedAt`, `retentionPurgeAt`.
  - Indexes on `ownerUserId`, `dependentId`, `appointmentId`, `consultationId`, `reportDate`, `createdAt`, `status`, and compound `(ownerUserId, patientType, dependentId, status)`.
- **`MedicalReportShare`**: `reportId`, `ownerUserId`, `patientType`, `dependentId`, `appointmentId`, `holdId`, `doctorId`, `hospitalId`, `status` (`PENDING | ACTIVE | REVOKED | EXPIRED`), `consentGivenAt`, `activatedAt`, `expiresAt`, `revokedAt`, `revokedBy`.
  - Unique index on `(reportId, appointmentId)`.
- **`MedicalReportAuditLog`**: append-only (`created`, `activated`, `viewed`, `downloaded`, `revoked`, `expired`, `deleted`); never stores PDF contents.
- **`Appointment` & `SlotHold`**: added optional `pendingSharedReportIds` and `shareConsentGivenAt`.

---

## 4. Endpoints
- `GET/POST /api/medical-reports`
- `GET/PATCH/DELETE /api/medical-reports/:id`
- `GET /api/medical-reports/:id/preview` & `/download` (patient owner or verified active-share doctor)
- `GET /api/medical-reports/:id/shares`
- `GET /api/medical-reports/family/:dependentId`
- `GET /api/medical-report-shares/me`
- `POST /api/medical-report-shares/:id/revoke`
- Internal (`x-internal-secret`):
  - `POST /internal/medical-reports/validate-ownership`
  - `POST /internal/medical-reports/shares/pending`
  - `POST /internal/medical-reports/shares/activate`
  - `POST /internal/medical-reports/shares/revoke-appointment`
  - `GET /internal/appointments/:appointmentId/share-eligibility` (Appointment Service)

---

## 5. Environment Variables
- `services/consultation-service/.env.example`: `PORT`, `MONGO_URI`, `JWT_SECRET`, `INTERNAL_SERVICE_SECRET`, `AUTH_SERVICE_URL`, `HOSPITAL_SERVICE_URL`, `APPOINTMENT_SERVICE_URL`, `MEDICAL_FILE_STORAGE_PROVIDER=gridfs`, `MAX_MEDICAL_REPORT_SIZE_MB=20`, `MAX_MEDICAL_STORAGE_PER_USER_MB=200`, `MEDICAL_REPORT_RETENTION_DAYS=30`.
- `services/appointment-service/.env.example`: added `CONSULTATION_SERVICE_URL=http://localhost:5005`.
