const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { PDFDocument } = require('pdf-lib');

const MedicalReport = require('../src/models/MedicalReport');
const MedicalReportShare = require('../src/models/MedicalReportShare');
const MedicalReportAuditLog = require('../src/models/MedicalReportAuditLog');
const appointmentClient = require('../src/services/appointmentClient');
const {
  validatePdfBuffer,
  sanitizeOriginalFilename,
} = require('../src/utils/pdfValidation');
const {
  uploadReport,
  updateReportMetadata,
  deleteReport,
  previewReport,
  downloadReport,
} = require('../src/controllers/medicalReportController');
const {
  validateReportsForPatient,
  validateOwnershipInternal,
  activateSharesInternal,
  revokeShare,
  revokeAppointmentSharesInternal,
} = require('../src/controllers/medicalReportShareController');

async function makeValidPdfBuffer() {
  const doc = await PDFDocument.create();
  doc.addPage([400, 400]);
  const bytes = await doc.save();
  return Buffer.from(bytes);
}

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
    },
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

describe('Consultation Service — Medical Reports & Sharing', () => {
  const origReportAggregate = MedicalReport.aggregate;
  const origReportCreate = MedicalReport.create;
  const origReportFind = MedicalReport.find;
  const origReportFindOne = MedicalReport.findOne;
  const origShareFindOne = MedicalReportShare.findOne;
  const origShareFind = MedicalReportShare.find;
  const origShareCreate = MedicalReportShare.create;
  const origShareUpdateMany = MedicalReportShare.updateMany;
  const origAuditCreate = MedicalReportAuditLog.create;
  const origGetShareEligibility = appointmentClient.getShareEligibility;

  afterEach(() => {
    MedicalReport.aggregate = origReportAggregate;
    MedicalReport.create = origReportCreate;
    MedicalReport.find = origReportFind;
    MedicalReport.findOne = origReportFindOne;
    MedicalReportShare.findOne = origShareFindOne;
    MedicalReportShare.find = origShareFind;
    MedicalReportShare.create = origShareCreate;
    MedicalReportShare.updateMany = origShareUpdateMany;
    MedicalReportAuditLog.create = origAuditCreate;
    appointmentClient.getShareEligibility = origGetShareEligibility;
  });

  it('validates real PDFs and rejects invalid type, oversize, and malformed PDFs', async () => {
    const validBuf = await makeValidPdfBuffer();
    const ok = await validatePdfBuffer(validBuf);
    assert.equal(ok.valid, true);
    assert.equal(ok.pageCount, 1);
    assert.match(ok.checksum, /^[a-f0-9]{64}$/);

    // Invalid magic bytes (e.g. text/html renamed to .pdf)
    const fakePdf = Buffer.from('<html><script>alert(1)</script></html>');
    const badType = await validatePdfBuffer(fakePdf);
    assert.equal(badType.valid, false);
    assert.equal(badType.statusCode, 400);

    // Oversize
    const oversize = await validatePdfBuffer(validBuf, { maxBytes: 10 });
    assert.equal(oversize.valid, false);
    assert.equal(oversize.statusCode, 413);

    // Malformed PDF with %PDF- header
    const malformed = Buffer.from('%PDF-1.4\nnot-valid-pdf-objects');
    const badPdf = await validatePdfBuffer(malformed);
    assert.equal(badPdf.valid, false);
    assert.equal(badPdf.statusCode, 400);

    // Path traversal sanitization
    assert.equal(
      sanitizeOriginalFilename('../../etc/passwd"evil\r\n.pdf'),
      'passwd_evil__.pdf'
    );
  });

  it('enforces per-user storage quota on uploadReport', async () => {
    const validBuf = await makeValidPdfBuffer();
    MedicalReport.aggregate = async () => [{ totalBytes: 200 * 1024 * 1024 }];

    const res = mockRes();
    await uploadReport(
      {
        user: { userId: 'owner-1', role: 'patient' },
        file: { buffer: validBuf, originalname: 'cbc.pdf' },
        body: { title: 'CBC', patientType: 'SELF' },
      },
      res,
      (e) => { throw e; }
    );

    assert.equal(res.statusCode, 413);
  });

  it('enforces owner-only access on metadata edit and deletion revokes shares', async () => {
    const repId = new mongoose.Types.ObjectId();

    // Non-owner gets generic 404
    MedicalReport.findOne = async () => null;
    const idorEdit = mockRes();
    await updateReportMetadata(
      { params: { id: repId.toString() }, user: { userId: 'stranger' }, body: { title: 'X' } },
      idorEdit,
      (e) => { throw e; }
    );
    assert.equal(idorEdit.statusCode, 404);

    // Owner deletion revokes shares
    let revokedFilter = null;
    const doc = {
      _id: repId,
      ownerUserId: 'owner-1',
      source: 'PATIENT_UPLOAD',
      storage: { fileId: 'nonexistent-gridfs-id' },
      status: 'ACTIVE',
      save: async () => {},
    };
    MedicalReport.findOne = async () => doc;
    MedicalReportShare.updateMany = async (filter) => {
      revokedFilter = filter;
      return { modifiedCount: 2 };
    };
    MedicalReportAuditLog.create = async () => ({});

    const delRes = mockRes();
    await deleteReport(
      { params: { id: repId.toString() }, user: { userId: 'owner-1', role: 'patient' } },
      delRes,
      (e) => { throw e; }
    );

    assert.equal(delRes.statusCode, 200);
    assert.equal(doc.status, 'DELETED');
    assert.deepEqual(revokedFilter.status, { $in: ['PENDING', 'ACTIVE'] });
  });

  it('Mandatory Isolation Tests A, B, C: separates SELF reports from DEPENDENT reports', async () => {
    const reportAId = new mongoose.Types.ObjectId();
    const reportBId = new mongoose.Types.ObjectId();
    const reportA = {
      _id: reportAId,
      ownerUserId: 'owner-1',
      patientType: 'SELF',
      dependentId: null,
      title: 'Owner Self Report A',
      category: 'Blood Test',
      status: 'ACTIVE',
    };
    const reportB = {
      _id: reportBId,
      ownerUserId: 'owner-1',
      patientType: 'DEPENDENT',
      dependentId: 'dep-1',
      title: 'Mother Report B',
      category: 'Radiology Report',
      status: 'ACTIVE',
    };

    MedicalReport.find = (filter) => ({
      lean: async () =>
        [reportA, reportB].filter(
          (r) =>
            filter._id.$in.some((id) => String(id) === String(r._id)) &&
            r.ownerUserId === filter.ownerUserId &&
            r.patientType === filter.patientType &&
            String(r.dependentId || '') === String(filter.dependentId || '') &&
            r.status === 'ACTIVE'
        ),
    });

    // Test A: Self-booking allows Report A, rejects Report B
    const selfOk = await validateReportsForPatient({
      reportIds: [reportAId.toString()],
      ownerUserId: 'owner-1',
      patientType: 'SELF',
    });
    assert.equal(selfOk.valid, true);
    assert.equal(selfOk.reports.length, 1);

    const selfRejectB = await validateReportsForPatient({
      reportIds: [reportBId.toString()],
      ownerUserId: 'owner-1',
      patientType: 'SELF',
    });
    assert.equal(selfRejectB.valid, false);
    assert.equal(selfRejectB.statusCode, 403);

    // Test B: Family member booking allows Report B
    const depOk = await validateReportsForPatient({
      reportIds: [reportBId.toString()],
      ownerUserId: 'owner-1',
      patientType: 'DEPENDENT',
      dependentId: 'dep-1',
    });
    assert.equal(depOk.valid, true);
    assert.equal(depOk.reports.length, 1);

    // Test C: Malicious request to share Report A (SELF) on family member's appointment -> 403
    const maliciousRes = mockRes();
    await validateOwnershipInternal(
      {
        body: {
          reportIds: [reportAId.toString()],
          ownerUserId: 'owner-1',
          patientType: 'DEPENDENT',
          dependentId: 'dep-1',
        },
      },
      maliciousRes,
      (e) => { throw e; }
    );
    assert.equal(maliciousRes.statusCode, 403);
  });

  it('Mandatory Isolation Test H: doctor denied when report is unshared, pending, revoked, or appointment completed', async () => {
    const repId = new mongoose.Types.ObjectId();
    MedicalReport.findOne = () => ({
      lean: async () => ({
        _id: repId,
        ownerUserId: 'owner-1',
        patientType: 'SELF',
        dependentId: null,
        storage: { fileId: new mongoose.Types.ObjectId().toString(), originalFileName: 'r.pdf' },
        status: 'ACTIVE',
      }),
    });

    // No ACTIVE share (e.g. unshared / PENDING / REVOKED)
    MedicalReportShare.findOne = () => ({ lean: async () => null });
    const unsharedRes = mockRes();
    await previewReport(
      {
        params: { id: repId.toString() },
        query: { appointmentId: 'appt-1' },
        user: { userId: 'doc-1', role: 'doctor' },
      },
      unsharedRes,
      (e) => { throw e; }
    );
    assert.equal(unsharedRes.statusCode, 404);

    // Active share exists, but appointment is completed / not eligible
    MedicalReportShare.findOne = () => ({
      lean: async () => ({
        _id: new mongoose.Types.ObjectId(),
        reportId: repId,
        appointmentId: 'appt-1',
        doctorId: 'doc-1',
        ownerUserId: 'owner-1',
        status: 'ACTIVE',
      }),
    });
    appointmentClient.getShareEligibility = async () => ({
      appointmentId: 'appt-1',
      doctorId: 'doc-1',
      bookedByUserId: 'owner-1',
      patientType: 'SELF',
      dependentId: null,
      shareEligible: false,
    });

    const completedRes = mockRes();
    await downloadReport(
      {
        params: { id: repId.toString() },
        query: { appointmentId: 'appt-1' },
        user: { userId: 'doc-1', role: 'doctor' },
      },
      completedRes,
      (e) => { throw e; }
    );
    assert.equal(completedRes.statusCode, 404);
  });

  it('activateSharesInternal is idempotent and revokeShare blocks further access', async () => {
    const repId = new mongoose.Types.ObjectId();
    const shareId = new mongoose.Types.ObjectId();
    let saveCalls = 0;

    const pendingShare = {
      _id: shareId,
      reportId: repId,
      ownerUserId: 'owner-1',
      patientType: 'SELF',
      dependentId: null,
      appointmentId: 'hold:h1',
      holdId: 'h1',
      doctorId: 'doc-1',
      hospitalId: 'hosp-1',
      status: 'PENDING',
      save: async () => {
        saveCalls += 1;
      },
    };

    MedicalReportShare.find = (q) => {
      if (q.status === 'PENDING') {
        return pendingShare.status === 'PENDING' ? [pendingShare] : [];
      }
      return {
        lean: async () => [pendingShare],
      };
    };
    MedicalReportAuditLog.create = async () => ({});

    const act1 = mockRes();
    await activateSharesInternal(
      { body: { holdId: 'h1', appointmentId: 'appt-100' } },
      act1,
      (e) => { throw e; }
    );
    assert.equal(act1.statusCode, 200);
    assert.equal(pendingShare.status, 'ACTIVE');
    assert.equal(pendingShare.appointmentId, 'appt-100');
    assert.equal(saveCalls, 1);

    // Repeated activation is idempotent
    const act2 = mockRes();
    await activateSharesInternal(
      { body: { holdId: 'h1', appointmentId: 'appt-100' } },
      act2,
      (e) => { throw e; }
    );
    assert.equal(act2.statusCode, 200);
    assert.equal(saveCalls, 1);

    // Revoke share
    MedicalReportShare.findOne = async () => pendingShare;
    const revRes = mockRes();
    await revokeShare(
      { params: { id: shareId.toString() }, user: { userId: 'owner-1', role: 'patient' } },
      revRes,
      (e) => { throw e; }
    );
    assert.equal(revRes.statusCode, 200);
    assert.equal(pendingShare.status, 'REVOKED');
  });
});
