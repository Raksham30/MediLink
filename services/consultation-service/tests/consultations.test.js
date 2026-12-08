const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { PDFDocument } = require('pdf-lib');

const Consultation = require('../src/models/Consultation');
const FollowUpReminder = require('../src/models/FollowUpReminder');
const MedicalReport = require('../src/models/MedicalReport');
const MedicalReportShare = require('../src/models/MedicalReportShare');
const authClient = require('../src/services/authClient');
const appointmentClient = require('../src/services/appointmentClient');
const { generatePrescriptionPdfBuffer } = require('../src/utils/prescriptionPdf');
const { migrateConsultationIdentity } = require('../src/scripts/migrateConsultationIdentity');
const {
  saveDraft,
  completeConsultation,
  amendConsultation,
  getSharedReports,
  uploadAttachment,
  deleteDraftAttachment,
  getMyConsultations,
  getFamilyConsultations,
} = require('../src/controllers/consultationController');

async function makePdfBuffer() {
  const doc = await PDFDocument.create();
  doc.addPage([400, 400]);
  return Buffer.from(await doc.save());
}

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

describe('Consultation Service — Phase 4C Consultations, Attachments, Follow-Ups & Isolation', () => {
  const origConsultFindOne = Consultation.findOne;
  const origConsultFindById = Consultation.findById;
  const origConsultFind = Consultation.find;
  const origReminderFind = FollowUpReminder.find;
  const origReminderUpsert = FollowUpReminder.findOneAndUpdate;
  const origReportFind = MedicalReport.find;
  const origReportUpdateMany = MedicalReport.updateMany;
  const origShareFind = MedicalReportShare.find;
  const origValidateDep = authClient.validateDependentPatient;
  const origGetShareElig = appointmentClient.getShareEligibility;
  const origFinalizeAppt = appointmentClient.finalizeAppointment;
  const origDispatchNotif = appointmentClient.dispatchNotification;

  afterEach(() => {
    Consultation.findOne = origConsultFindOne;
    Consultation.findById = origConsultFindById;
    Consultation.find = origConsultFind;
    FollowUpReminder.find = origReminderFind;
    FollowUpReminder.findOneAndUpdate = origReminderUpsert;
    MedicalReport.find = origReportFind;
    MedicalReport.updateMany = origReportUpdateMany;
    MedicalReportShare.find = origShareFind;
    authClient.validateDependentPatient = origValidateDep;
    appointmentClient.getShareEligibility = origGetShareElig;
    appointmentClient.finalizeAppointment = origFinalizeAppt;
    appointmentClient.dispatchNotification = origDispatchNotif;
  });

  it('Mandatory Isolation Test D: family consultation appears in member records, not owner SELF history', async () => {
    const familyConsult = {
      _id: new mongoose.Types.ObjectId(),
      appointmentId: 'appt-fam-1',
      bookedByUserId: 'owner-1',
      patientType: 'DEPENDENT',
      dependentId: 'dep-mother',
      patientSnapshot: { fullName: 'Sunita Sharma', relationship: 'Mother' },
      status: 'FINALIZED',
    };

    let myQuery = null;
    Consultation.find = (q) => {
      myQuery = q;
      return {
        sort() {
          return {
            lean: async () =>
              q.patientType === 'SELF' ? [] : [familyConsult],
          };
        },
      };
    };
    FollowUpReminder.find = () => ({
      sort() {
        return { lean: async () => [] };
      },
    });

    const myRes = mockRes();
    await getMyConsultations(
      { user: { userId: 'owner-1', role: 'patient' } },
      myRes,
      (e) => { throw e; }
    );
    assert.equal(myRes.statusCode, 200);
    assert.equal(myQuery.patientType, 'SELF');
    assert.equal(myRes.body.data.consultations.length, 0);

    // Family endpoint returns the dependent's consultation
    authClient.validateDependentPatient = async () => ({
      dependentId: 'dep-mother',
      fullName: 'Sunita Sharma',
      relationship: 'Mother',
      phoneNumber: '999',
    });
    MedicalReport.find = () => ({
      sort() {
        return { lean: async () => [] };
      },
    });

    const famRes = mockRes();
    await getFamilyConsultations(
      { user: { userId: 'owner-1', role: 'patient' }, params: { dependentId: 'dep-mother' } },
      famRes,
      (e) => { throw e; }
    );
    assert.equal(famRes.statusCode, 200);
    assert.equal(famRes.body.data.consultations.length, 1);
    assert.equal(famRes.body.data.consultations[0].dependentId, 'dep-mother');
  });

  it('Mandatory Isolation Test G: owner cannot access another account family records', async () => {
    authClient.validateDependentPatient = async () => {
      const err = new Error('Dependent profile does not belong to this account.');
      err.statusCode = 403;
      throw err;
    };

    const res = mockRes();
    await getFamilyConsultations(
      { user: { userId: 'intruder-2', role: 'patient' }, params: { dependentId: 'dep-of-owner-1' } },
      res,
      (e) => { throw e; }
    );
    assert.equal(res.statusCode, 403);
  });

  it('Mandatory Isolation Test E & F: completion publishes doctor attachments to dependent, schedules follow-up, and dispatches idempotent notifications', async () => {
    const consultId = new mongoose.Types.ObjectId();
    const consultDoc = {
      _id: consultId,
      appointmentId: 'appt-dep-9',
      bookedByUserId: 'owner-1',
      patientType: 'DEPENDENT',
      dependentId: 'dep-mother',
      patientSnapshot: { fullName: 'Sunita Sharma', relationship: 'Mother' },
      doctorId: 'doc-1',
      doctorSnapshot: { name: 'Dr. Mehta' },
      hospitalId: 'hosp-1',
      hospitalSnapshot: { name: 'MediLink Care' },
      attachments: [{ reportId: '507f1f77bcf86cd799439011', title: 'Summary', category: 'Consultation Summary' }],
      followUp: { recommended: true, recommendedDate: new Date('2026-12-25'), notes: 'Recheck BP' },
      status: 'DRAFT',
      auditTrail: [],
      save: async () => {},
    };

    let publishedUpdate = null;
    let reminderUpsert = null;
    const dispatchedNotifications = [];

    Consultation.findById = async () => consultDoc;
    MedicalReport.updateMany = async (filter, update) => {
      publishedUpdate = { filter, update };
      return { modifiedCount: 1 };
    };
    appointmentClient.finalizeAppointment = async () => ({ finalized: true });
    FollowUpReminder.findOneAndUpdate = async (_q, update) => {
      reminderUpsert = update.$setOnInsert;
      return reminderUpsert;
    };
    appointmentClient.dispatchNotification = async (payload) => {
      dispatchedNotifications.push(payload);
      return { notification: payload };
    };

    const res = mockRes();
    await completeConsultation(
      { params: { id: consultId.toString() }, user: { userId: 'doc-1', role: 'doctor' } },
      res,
      (e) => { throw e; }
    );

    assert.equal(res.statusCode, 200);
    assert.equal(consultDoc.status, 'FINALIZED');
    assert.equal(publishedUpdate.update.$set.isPublished, true);
    assert.equal(reminderUpsert.dependentId, 'dep-mother');
    assert.equal(reminderUpsert.patientType, 'DEPENDENT');
    assert.equal(dispatchedNotifications.length, 2);
    assert.equal(dispatchedNotifications[0].type, 'FOLLOW_UP_RECOMMENDED');
    assert.equal(dispatchedNotifications[0].deduplicationKey, 'FOLLOW_UP:appt-dep-9');
    assert.equal(dispatchedNotifications[1].type, 'CONSULTATION_REPORT_AVAILABLE');
    assert.equal(dispatchedNotifications[1].deduplicationKey, 'CONSULTATION_REPORT:appt-dep-9');
  });

  it('blocks attachment upload from non-assigned doctor and blocks deleting finalized attachments', async () => {
    const consultId = new mongoose.Types.ObjectId();
    const pdfBuf = await makePdfBuffer();

    Consultation.findById = async () => ({
      _id: consultId,
      doctorId: 'doc-assigned',
      status: 'DRAFT',
      attachments: [],
    });

    const wrongDocRes = mockRes();
    await uploadAttachment(
      {
        params: { id: consultId.toString() },
        user: { userId: 'doc-other', role: 'doctor' },
        file: { buffer: pdfBuf, originalname: 'note.pdf' },
        body: { title: 'Note' },
      },
      wrongDocRes,
      (e) => { throw e; }
    );
    assert.equal(wrongDocRes.statusCode, 403);

    Consultation.findById = async () => ({
      _id: consultId,
      doctorId: 'doc-assigned',
      status: 'FINALIZED',
      attachments: [{ reportId: 'r1' }],
    });

    const delFinalizedRes = mockRes();
    await deleteDraftAttachment(
      {
        params: { id: consultId.toString(), reportId: 'r1' },
        user: { userId: 'doc-assigned', role: 'doctor' },
      },
      delFinalizedRes,
      (e) => { throw e; }
    );
    assert.equal(delFinalizedRes.statusCode, 403);
  });

  it('prescription PDF generates valid PDF buffer without error for dependent patient', async () => {
    const buf = await generatePrescriptionPdfBuffer({
      patientType: 'DEPENDENT',
      patientSnapshot: { fullName: 'Sunita Sharma', relationship: 'Mother', gender: 'Female' },
      doctorSnapshot: { name: 'Dr. Mehta', specialization: 'Cardiology' },
      hospitalSnapshot: { name: 'MediLink Care' },
      assessment: 'Stable hypertension',
      prescriptions: [{ medication: 'Amlodipine', dosage: '5mg', frequency: 'Once daily', duration: '30 days' }],
      additionalRemarks: 'Monitor morning BP.',
      finalizedAt: new Date(),
    });
    assert.ok(Buffer.isBuffer(buf));
    assert.equal(buf.subarray(0, 5).toString('ascii'), '%PDF-');
  });

  it('getSharedReports returns empty when appointment is cancelled/completed or share revoked', async () => {
    const consultId = new mongoose.Types.ObjectId();
    Consultation.findById = () => ({
      lean: async () => ({ _id: consultId, appointmentId: 'appt-1', doctorId: 'doc-1' }),
    });
    appointmentClient.getShareEligibility = async () => ({ shareEligible: false });

    const res = mockRes();
    await getSharedReports(
      { params: { id: consultId.toString() }, user: { userId: 'doc-1', role: 'doctor' } },
      res,
      (e) => { throw e; }
    );
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.data.reports, []);
  });

  it('amendConsultation appends versioned amendment without altering snapshots', async () => {
    const consultId = new mongoose.Types.ObjectId();
    const doc = {
      _id: consultId,
      doctorId: 'doc-1',
      status: 'FINALIZED',
      version: 1,
      doctorSnapshot: { name: 'Dr. Original' },
      patientSnapshot: { fullName: 'Sunita Sharma' },
      amendments: [],
      auditTrail: [],
      save: async () => {},
    };
    Consultation.findById = async () => doc;

    const res = mockRes();
    await amendConsultation(
      {
        params: { id: consultId.toString() },
        user: { userId: 'doc-1', role: 'doctor' },
        body: { reason: 'Clarify dosage', notes: 'Take after breakfast' },
      },
      res,
      (e) => { throw e; }
    );
    assert.equal(res.statusCode, 200);
    assert.equal(doc.version, 2);
    assert.equal(doc.amendments.length, 1);
    assert.equal(doc.doctorSnapshot.name, 'Dr. Original');
  });

  it('migrateConsultationIdentity --dry-run reports counts without writing', async () => {
    Consultation.find = () => ({
      select() {
        return { lean: async () => [{ _id: 'c1', patientUserId: 'u1' }] };
      },
    });
    FollowUpReminder.find = () => ({
      select() {
        return { lean: async () => [{ _id: 'f1', bookedByUserId: 'u1' }] };
      },
    });

    const dry = await migrateConsultationIdentity({ dryRun: true });
    assert.equal(dry.dryRun, true);
    assert.equal(dry.consultations.matched, 1);
    assert.equal(dry.consultations.modified, 0);
    assert.equal(dry.reminders.matched, 1);
    assert.equal(dry.reminders.modified, 0);
  });
});
