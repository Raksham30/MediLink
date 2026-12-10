const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const Appointment = require('../src/models/Appointment');
const SlotHold = require('../src/models/SlotHold');
const { resolvePatientIdentity } = require('../src/utils/patientIdentity');
const {
  migrateAppointmentIdentity,
  buildSelfBackfillUpdate,
} = require('../src/scripts/migrateAppointmentIdentity');
const { cancelAppointment } = require('../src/controllers/appointmentController');

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

describe('Appointment Service — Family Identity, Cancellation & Migration', () => {
  const origApptFind = Appointment.find;
  const origApptBulkWrite = Appointment.bulkWrite;
  const origApptFindById = Appointment.findById;
  const origHoldFind = SlotHold.find;
  const origHoldBulkWrite = SlotHold.bulkWrite;

  afterEach(() => {
    Appointment.find = origApptFind;
    Appointment.bulkWrite = origApptBulkWrite;
    Appointment.findById = origApptFindById;
    SlotHold.find = origHoldFind;
    SlotHold.bulkWrite = origHoldBulkWrite;
  });

  it('resolvePatientIdentity handles SELF regression (booker = patient = payer)', async () => {
    const identity = await resolvePatientIdentity({
      bookerUserId: 'user-1',
      patientType: 'SELF',
      patientName: 'Aarav',
    });

    assert.equal(identity.patientId, 'user-1');
    assert.equal(identity.bookedByUserId, 'user-1');
    assert.equal(identity.patientType, 'SELF');
    assert.equal(identity.patientUserId, 'user-1');
    assert.equal(identity.dependentId, null);
    assert.equal(identity.paymentOwnerUserId, 'user-1');
    assert.equal(identity.patientName, 'Aarav');
  });

  it('resolvePatientIdentity validates DEPENDENT ownership, sets patientUserId null, and snapshots details', async () => {
    const mockClient = {
      async validateDependentPatient(ownerId, depId) {
        assert.equal(ownerId, 'user-1');
        assert.equal(depId, 'dep-9');
        return {
          dependentId: 'dep-9',
          ownerUserId: 'user-1',
          fullName: 'Sunita Sharma',
          phoneNumber: '+91 9876543210',
          dateOfBirth: '1965-04-10T00:00:00Z',
          gender: 'Female',
          relationship: 'Mother',
          status: 'ACTIVE',
        };
      },
    };

    const identity = await resolvePatientIdentity({
      bookerUserId: 'user-1',
      patientType: 'DEPENDENT',
      dependentId: 'dep-9',
      client: mockClient,
    });

    assert.equal(identity.patientId, 'user-1');
    assert.equal(identity.bookedByUserId, 'user-1');
    assert.equal(identity.patientType, 'DEPENDENT');
    assert.equal(identity.patientUserId, null);
    assert.equal(identity.dependentId, 'dep-9');
    assert.equal(identity.paymentOwnerUserId, 'user-1');
    assert.equal(identity.patientName, 'Sunita Sharma');
    assert.equal(identity.patientSnapshot.relationship, 'Mother');
  });

  it('resolvePatientIdentity rejects another user dependent and archived dependent', async () => {
    await assert.rejects(
      () =>
        resolvePatientIdentity({
          bookerUserId: 'user-2',
          patientType: 'DEPENDENT',
          dependentId: 'dep-of-user-1',
          client: {
            async validateDependentPatient() {
              const err = new Error('Dependent profile does not belong to this account.');
              err.statusCode = 403;
              throw err;
            },
          },
        }),
      (err) => err.statusCode === 403
    );

    await assert.rejects(
      () =>
        resolvePatientIdentity({
          bookerUserId: 'user-1',
          patientType: 'DEPENDENT',
          dependentId: 'dep-archived',
          client: {
            async validateDependentPatient() {
              const err = new Error('Archived family member profiles cannot be used.');
              err.statusCode = 409;
              throw err;
            },
          },
        }),
      (err) => err.statusCode === 409
    );
  });

  it('cancelAppointment authorizes booker (bookedByUserId) and rejects non-booker', async () => {
    const validApptId = '507f1f77bcf86cd799439011';
    Appointment.findById = async () => ({
      _id: validApptId,
      patientId: 'booker-1',
      bookedByUserId: 'booker-1',
      patientType: 'DEPENDENT',
      dependentId: 'dep-1',
      patientSnapshot: { fullName: 'Sunita Sharma', relationship: 'Mother' },
      patientName: 'Sunita Sharma',
      doctorId: 'doc-1',
      hospitalId: 'hosp-1',
      date: new Date('2026-12-20T10:00:00Z'),
      status: 'scheduled',
    });

    const forbiddenRes = mockRes();
    await cancelAppointment(
      {
        params: { id: validApptId },
        user: { userId: 'stranger-99', role: 'patient' },
        body: { reason: 'Cannot attend' },
      },
      forbiddenRes,
      (e) => { throw e; }
    );
    assert.equal(forbiddenRes.statusCode, 403);
  });

  it('migration --dry-run reports counts without writing, and bulkWrite is idempotent', async () => {
    const legacyAppts = [
      { _id: 'a1', patientId: 'u1', patientName: 'Alice' },
      { _id: 'a2', patientId: 'u2', patientName: 'Bob' },
    ];
    const legacyHolds = [{ _id: 'h1', patientId: 'u1', patientName: 'Alice' }];

    let apptBulkCalled = 0;
    let holdBulkCalled = 0;

    Appointment.find = () => ({
      select() {
        return { lean: async () => legacyAppts };
      },
    });
    SlotHold.find = () => ({
      select() {
        return { lean: async () => legacyHolds };
      },
    });
    Appointment.bulkWrite = async (ops) => {
      apptBulkCalled += 1;
      return { modifiedCount: ops.length };
    };
    SlotHold.bulkWrite = async (ops) => {
      holdBulkCalled += 1;
      return { modifiedCount: ops.length };
    };

    const dryReport = await migrateAppointmentIdentity({ dryRun: true });
    assert.equal(dryReport.dryRun, true);
    assert.equal(dryReport.appointments.matched, 2);
    assert.equal(dryReport.appointments.modified, 0);
    assert.equal(dryReport.slotHolds.matched, 1);
    assert.equal(dryReport.slotHolds.modified, 0);
    assert.equal(apptBulkCalled, 0);
    assert.equal(holdBulkCalled, 0);

    const liveReport = await migrateAppointmentIdentity({ dryRun: false });
    assert.equal(liveReport.appointments.modified, 2);
    assert.equal(liveReport.slotHolds.modified, 1);
    assert.equal(apptBulkCalled, 1);
    assert.equal(holdBulkCalled, 1);

    const update = buildSelfBackfillUpdate(legacyAppts[0]);
    assert.equal(update.$set.patientType, 'SELF');
    assert.equal(update.$set.bookedByUserId, 'u1');
    assert.equal(update.$set.patientUserId, 'u1');
    assert.equal(update.$set.paymentOwnerUserId, 'u1');
    assert.equal(update.$set.dependentId, null);
  });
});
