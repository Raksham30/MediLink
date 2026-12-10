# Phase 4A: Patient vs. Booker vs. Payer Identity & Friends & Family Profiles

## 1. Summary
Phase 4A separates three roles previously conflated in `patientId`:
1. **Booker (`bookedByUserId`)**: The authenticated MediLink account holder managing the booking, cancellation, and review lifecycle.
2. **Patient (`patientType: SELF | DEPENDENT`, `patientUserId`, `dependentId`, `patientSnapshot`)**: The person receiving clinical care.
3. **Payer (`paymentOwnerUserId`)**: The account owner paying via Razorpay (always the booker).

---

## 2. Schema & Index Changes

### Auth Service (`services/auth-service/src/models/DependentPatient.js`)
- `ownerUserId` (ObjectId, ref `User`, required)
- `fullName`, `relationship` (`Father | Mother | Brother | Sister | Spouse | Son | Daughter | Friend | Grandparent | Other`), `phoneNumber` (required)
- `dateOfBirth`, `gender`, `emergencyContact { name, phoneNumber }` (optional)
- `authorization { confirmedAt, authorizationType, status }` (required on create)
- `status: 'ACTIVE' | 'ARCHIVED'`, `archivedAt`
- **Indexes**: `{ ownerUserId: 1 }`, `{ ownerUserId: 1, status: 1 }`, `{ createdAt: -1 }`

### Appointment Service (`services/appointment-service/src/models/Appointment.js` & `SlotHold.js`)
- Added backward-compatible fields: `bookedByUserId`, `patientType` (`SELF | DEPENDENT`), `patientUserId`, `dependentId`, `paymentOwnerUserId`, `patientSnapshot { fullName, phoneNumber, dateOfBirth, gender, relationship }`.
- **Indexes**: `{ bookedByUserId: 1, date: -1 }`, `{ dependentId: 1, date: -1 }` on `Appointment`; `{ bookedByUserId: 1, expiresAt: -1 }`, `{ dependentId: 1 }` on `SlotHold`.

---

## 3. New Endpoints
- **Auth Service (`/api/family-members`, JWT-authenticated)**:
  - `GET /api/family-members` (`?status=ACTIVE|ARCHIVED|ALL`)
  - `POST /api/family-members`
  - `GET /api/family-members/:id`
  - `PATCH /api/family-members/:id`
  - `DELETE /api/family-members/:id` (archives without deleting history)
- **Auth Service Internal (`x-internal-secret`)**:
  - `GET /internal/users/:ownerUserId/family-members/:dependentId` (validates ownership & `ACTIVE` status)

---

## 4. Environment Variables
- `services/appointment-service/.env.example`: added `AUTH_SERVICE_URL=http://localhost:5001`.

---

## 5. Migration & Rollback
- Script: `services/appointment-service/src/scripts/migrateAppointmentIdentity.js`
- Dry-run: `node services/appointment-service/src/scripts/migrateAppointmentIdentity.js --dry-run`
- Execute: `npm --prefix services/appointment-service run migrate:identity`
- **Rollback**: All newly added fields are additive (`$unset` on `bookedByUserId`, `patientType`, `patientUserId`, `dependentId`, `paymentOwnerUserId`, `patientSnapshot` restores pre-migration shape while preserving `patientId`, `patientName`, payment references, and reviews).

---

## 6. Known Limitations
- **Authorization Attestation**: Selecting a relationship label and checking *"I am authorized to book on this person's behalf"* records user attestation (`OWNER_BOOKING_CONSENT`), which is **not** legal proof of guardianship or medical power of attorney.
- **Consultation Service**: `services/consultation-service` currently has no `src/` models/controllers in this repository, so consultation-record backfill is omitted from the migration script.
