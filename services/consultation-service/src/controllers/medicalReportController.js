const mongoose = require('mongoose');
const MedicalReport = require('../models/MedicalReport');
const { REPORT_CATEGORIES } = MedicalReport;
const MedicalReportShare = require('../models/MedicalReportShare');
const MedicalReportAuditLog = require('../models/MedicalReportAuditLog');
const { getStorageProvider } = require('../storage');
const authClient = require('../services/authClient');
const appointmentClient = require('../services/appointmentClient');
const {
  generateStoredFilename,
  getMaxUserStorageBytes,
  sanitizeOriginalFilename,
  validatePdfBuffer,
} = require('../utils/pdfValidation');

function serializeReport(doc) {
  return {
    id: String(doc._id),
    ownerUserId: doc.ownerUserId,
    patientType: doc.patientType,
    dependentId: doc.dependentId || null,
    title: doc.title,
    category: doc.category,
    description: doc.description || '',
    reportDate: doc.reportDate || null,
    hospitalName: doc.hospitalName || '',
    doctorName: doc.doctorName || '',
    source: doc.source,
    consultationId: doc.consultationId || null,
    appointmentId: doc.appointmentId || null,
    storage: {
      provider: doc.storage?.provider || 'gridfs',
      originalFileName: doc.storage?.originalFileName || 'report.pdf',
      mimeType: doc.storage?.mimeType || 'application/pdf',
      fileSize: doc.storage?.fileSize || 0,
      checksum: doc.storage?.checksum || '',
      pageCount: doc.storage?.pageCount || 1,
    },
    status: doc.status,
    createdAt: doc.createdAt || null,
    updatedAt: doc.updatedAt || null,
  };
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function getUserUsedStorageBytes(ownerUserId) {
  const agg = await MedicalReport.aggregate([
    { $match: { ownerUserId: String(ownerUserId), status: 'ACTIVE' } },
    { $group: { _id: null, totalBytes: { $sum: '$storage.fileSize' } } },
  ]);
  return Number(agg[0]?.totalBytes || 0);
}

/**
 * POST /api/medical-reports
 * Authenticated patient uploads a PDF report for SELF or an owned ACTIVE DEPENDENT.
 */
const uploadReport = async (req, res, next) => {
  try {
    const ownerUserId = req.user.userId;
    const {
      patientType = 'SELF',
      dependentId = null,
      title,
      category = 'Other',
      description = '',
      reportDate = null,
      hospitalName = '',
      doctorName = '',
    } = req.body || {};

    if (!req.file || !req.file.buffer) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'A PDF file is required.',
      });
    }

    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    if (!cleanTitle) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Report title is required.',
      });
    }

    const cleanCategory = REPORT_CATEGORIES.includes(category) ? category : 'Other';
    const normalizedType =
      typeof patientType === 'string' ? patientType.trim().toUpperCase() : 'SELF';
    if (normalizedType !== 'SELF' && normalizedType !== 'DEPENDENT') {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'patientType must be SELF or DEPENDENT.',
      });
    }

    let resolvedDependentId = null;
    if (normalizedType === 'DEPENDENT') {
      const cleanDep = typeof dependentId === 'string' ? dependentId.trim() : '';
      if (!cleanDep) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: 'dependentId is required for a family member report.',
        });
      }
      await authClient.validateDependentPatient(ownerUserId, cleanDep);
      resolvedDependentId = cleanDep;
    }

    // 1. Validate real PDF content (%PDF magic bytes + pdf-lib parse)
    const pdfCheck = await validatePdfBuffer(req.file.buffer);
    if (!pdfCheck.valid) {
      return res.status(pdfCheck.statusCode || 400).json({
        success: false,
        code: pdfCheck.statusCode || 400,
        message: pdfCheck.message,
      });
    }

    // 2. Enforce per-user storage quota
    const maxQuotaBytes = getMaxUserStorageBytes();
    const usedBytes = await getUserUsedStorageBytes(ownerUserId);
    if (usedBytes + pdfCheck.fileSize > maxQuotaBytes) {
      const maxMb = Math.round(maxQuotaBytes / (1024 * 1024));
      return res.status(413).json({
        success: false,
        code: 413,
        message: `Storage quota exceeded. Maximum allowed storage per account is ${maxMb} MB.`,
      });
    }

    let parsedReportDate = null;
    if (reportDate) {
      const dt = new Date(reportDate);
      if (Number.isNaN(dt.getTime())) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: 'Invalid reportDate format.',
        });
      }
      parsedReportDate = dt;
    }

    const storage = getStorageProvider();
    const safeOriginal = sanitizeOriginalFilename(req.file.originalname);
    const storedFilename = generateStoredFilename();

    const stored = await storage.uploadFile({
      buffer: req.file.buffer,
      filename: storedFilename,
      contentType: 'application/pdf',
      metadata: {
        ownerUserId,
        patientType: normalizedType,
        dependentId: resolvedDependentId,
        checksum: pdfCheck.checksum,
      },
    });

    let report;
    try {
      report = await MedicalReport.create({
        ownerUserId,
        patientType: normalizedType,
        dependentId: resolvedDependentId,
        title: cleanTitle,
        category: cleanCategory,
        description: typeof description === 'string' ? description.trim() : '',
        reportDate: parsedReportDate,
        hospitalName: typeof hospitalName === 'string' ? hospitalName.trim() : '',
        doctorName: typeof doctorName === 'string' ? doctorName.trim() : '',
        source: 'PATIENT_UPLOAD',
        storage: {
          provider: stored.provider,
          fileId: stored.fileId,
          originalFileName: safeOriginal,
          mimeType: 'application/pdf',
          fileSize: pdfCheck.fileSize,
          checksum: pdfCheck.checksum,
          pageCount: pdfCheck.pageCount,
        },
        uploadedBy: {
          userId: ownerUserId,
          role: req.user.role,
        },
        status: 'ACTIVE',
      });
    } catch (dbErr) {
      await storage.deleteFile(stored.fileId).catch(() => {});
      throw dbErr;
    }

    await MedicalReportAuditLog.create({
      reportId: report._id,
      actorUserId: ownerUserId,
      actorRole: req.user.role,
      action: 'created',
      note: 'Patient uploaded medical report',
    }).catch(() => {});

    return res.status(201).json({
      success: true,
      message: 'Medical report uploaded successfully.',
      data: {
        report: serializeReport(report),
      },
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        code: error.code || error.statusCode,
        message: error.message,
      });
    }
    next(error);
  }
};

/**
 * GET /api/medical-reports
 * Lists ACTIVE reports owned by req.user.userId with filters & sorting.
 */
const listReports = async (req, res, next) => {
  try {
    const ownerUserId = req.user.userId;
    const {
      patientType,
      dependentId,
      category,
      q,
      from,
      to,
      sort = 'newest',
    } = req.query || {};

    const filter = {
      ownerUserId,
      status: 'ACTIVE',
      isPublished: { $ne: false },
    };

    if (patientType === 'SELF') {
      filter.patientType = 'SELF';
    } else if (patientType === 'DEPENDENT') {
      filter.patientType = 'DEPENDENT';
    }

    if (dependentId) {
      filter.dependentId = String(dependentId).trim();
    }

    if (category && REPORT_CATEGORIES.includes(category)) {
      filter.category = category;
    }

    if (from || to) {
      filter.reportDate = {};
      if (from) {
        const dFrom = new Date(from);
        if (!Number.isNaN(dFrom.getTime())) filter.reportDate.$gte = dFrom;
      }
      if (to) {
        const dTo = new Date(to);
        if (!Number.isNaN(dTo.getTime())) filter.reportDate.$lte = dTo;
      }
      if (Object.keys(filter.reportDate).length === 0) {
        delete filter.reportDate;
      }
    }

    if (typeof q === 'string' && q.trim()) {
      const rx = new RegExp(escapeRegex(q.trim()), 'i');
      filter.$or = [
        { title: rx },
        { description: rx },
        { hospitalName: rx },
        { doctorName: rx },
      ];
    }

    let sortSpec = { createdAt: -1, _id: -1 };
    if (sort === 'oldest') sortSpec = { createdAt: 1, _id: 1 };
    else if (sort === 'title') sortSpec = { title: 1 };
    else if (sort === 'size') sortSpec = { 'storage.fileSize': -1 };
    else if (sort === 'reportDate') sortSpec = { reportDate: -1, createdAt: -1 };

    const [reports, usedBytes, activeShares] = await Promise.all([
      MedicalReport.find(filter).sort(sortSpec).lean(),
      getUserUsedStorageBytes(ownerUserId),
      MedicalReportShare.find({
        ownerUserId,
        status: 'ACTIVE',
      })
        .select('reportId')
        .lean(),
    ]);

    const sharedCountMap = new Map();
    for (const s of activeShares) {
      const key = String(s.reportId);
      sharedCountMap.set(key, (sharedCountMap.get(key) || 0) + 1);
    }

    return res.status(200).json({
      success: true,
      data: {
        reports: reports.map((r) => ({
          ...serializeReport(r),
          activeShareCount: sharedCountMap.get(String(r._id)) || 0,
        })),
        summary: {
          totalCount: reports.length,
          totalSizeBytes: usedBytes,
          maxStorageBytes: getMaxUserStorageBytes(),
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/medical-reports/family/:dependentId
 */
const listFamilyReports = async (req, res, next) => {
  try {
    const ownerUserId = req.user.userId;
    const { dependentId } = req.params;

    const reports = await MedicalReport.find({
      ownerUserId,
      patientType: 'DEPENDENT',
      dependentId: String(dependentId).trim(),
      status: 'ACTIVE',
      isPublished: { $ne: false },
    })
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      data: {
        reports: reports.map(serializeReport),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/medical-reports/:id
 * Generic 404 when missing or not owned (never reveals existence).
 */
const getReportById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Report not found.',
      });
    }

    const report = await MedicalReport.findOne({
      _id: id,
      ownerUserId: req.user.userId,
      status: 'ACTIVE',
    }).lean();

    if (!report) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Report not found.',
      });
    }

    return res.status(200).json({
      success: true,
      data: { report: serializeReport(report) },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/medical-reports/:id
 */
const updateReportMetadata = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Report not found.',
      });
    }

    const report = await MedicalReport.findOne({
      _id: id,
      ownerUserId: req.user.userId,
      status: 'ACTIVE',
    });

    if (!report) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Report not found.',
      });
    }

    const { title, category, description, reportDate, hospitalName, doctorName } =
      req.body || {};

    if (title !== undefined) {
      const cleanTitle = typeof title === 'string' ? title.trim() : '';
      if (!cleanTitle) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: 'Title cannot be empty.',
        });
      }
      report.title = cleanTitle;
    }

    if (category !== undefined) {
      if (!REPORT_CATEGORIES.includes(category)) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: 'Invalid report category.',
        });
      }
      report.category = category;
    }

    if (description !== undefined) {
      report.description = typeof description === 'string' ? description.trim() : '';
    }

    if (reportDate !== undefined) {
      if (!reportDate) {
        report.reportDate = null;
      } else {
        const dt = new Date(reportDate);
        if (Number.isNaN(dt.getTime())) {
          return res.status(400).json({
            success: false,
            code: 400,
            message: 'Invalid reportDate.',
          });
        }
        report.reportDate = dt;
      }
    }

    if (hospitalName !== undefined) {
      report.hospitalName =
        typeof hospitalName === 'string' ? hospitalName.trim() : '';
    }

    if (doctorName !== undefined) {
      report.doctorName = typeof doctorName === 'string' ? doctorName.trim() : '';
    }

    await report.save();

    return res.status(200).json({
      success: true,
      message: 'Report details updated.',
      data: { report: serializeReport(report) },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/medical-reports/:id
 * Soft-deletes report, revokes all active/pending shares, and removes binary if
 * not tied to a finalized doctor clinical record.
 */
const deleteReport = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Report not found.',
      });
    }

    const report = await MedicalReport.findOne({
      _id: id,
      ownerUserId: req.user.userId,
      status: 'ACTIVE',
    });

    if (!report) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Report not found.',
      });
    }

    if (report.source === 'DOCTOR_UPLOAD' && report.consultationId) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Finalized clinical documents uploaded by a doctor cannot be deleted.',
      });
    }

    const now = new Date();
    const retentionDays = Number(process.env.MEDICAL_REPORT_RETENTION_DAYS || 30);
    const purgeAt = new Date(
      now.getTime() + (Number.isFinite(retentionDays) ? retentionDays : 30) * 86400000
    );

    report.status = 'DELETED';
    report.deletedAt = now;
    report.retentionPurgeAt = purgeAt;
    await report.save();

    // Revoke all pending/active shares for this report
    await MedicalReportShare.updateMany(
      { reportId: report._id, status: { $in: ['PENDING', 'ACTIVE'] } },
      { $set: { status: 'REVOKED', revokedAt: now, revokedBy: req.user.userId } }
    );

    // Delete binary from storage for patient-uploaded reports
    const storage = getStorageProvider();
    await storage.deleteFile(report.storage.fileId).catch(() => {});

    await MedicalReportAuditLog.create({
      reportId: report._id,
      actorUserId: req.user.userId,
      actorRole: req.user.role,
      action: 'deleted',
      note: 'Report deleted and active shares revoked',
    }).catch(() => {});

    return res.status(200).json({
      success: true,
      message: 'Medical report deleted and all active shares revoked.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Shared streaming handler for /preview (inline) and /download (attachment).
 * Enforces owner-only access for patients, and strict active-share + appointment
 * eligibility verification for doctors.
 */
async function handleStreamReport(req, res, next, dispositionType) {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Report not found.',
      });
    }

    const report = await MedicalReport.findOne({
      _id: id,
      status: 'ACTIVE',
    }).lean();

    if (!report) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Report not found.',
      });
    }

    let shareId = null;
    let appointmentId = null;

    if (req.user.role === 'patient') {
      if (String(report.ownerUserId) !== String(req.user.userId)) {
        return res.status(404).json({
          success: false,
          code: 404,
          message: 'Report not found.',
        });
      }
    } else if (req.user.role === 'doctor') {
      appointmentId =
        typeof req.query.appointmentId === 'string'
          ? req.query.appointmentId.trim()
          : '';
      if (!appointmentId) {
        return res.status(404).json({
          success: false,
          code: 404,
          message: 'Report not found.',
        });
      }

      const now = new Date();
      const share = await MedicalReportShare.findOne({
        reportId: report._id,
        appointmentId,
        doctorId: req.user.userId,
        status: 'ACTIVE',
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
      }).lean();

      if (!share) {
        return res.status(404).json({
          success: false,
          code: 404,
          message: 'Report not found.',
        });
      }

      const apptEligibility = await appointmentClient.getShareEligibility(appointmentId);
      if (
        !apptEligibility ||
        !apptEligibility.shareEligible ||
        String(apptEligibility.doctorId) !== String(req.user.userId)
      ) {
        return res.status(404).json({
          success: false,
          code: 404,
          message: 'Report not found.',
        });
      }

      // Verify report belongs to the actual patient of that appointment
      const sameOwner =
        String(report.ownerUserId) === String(apptEligibility.bookedByUserId);
      const sameType = report.patientType === apptEligibility.patientType;
      const sameDep =
        report.patientType !== 'DEPENDENT' ||
        String(report.dependentId || '') === String(apptEligibility.dependentId || '');

      if (!sameOwner || !sameType || !sameDep) {
        return res.status(404).json({
          success: false,
          code: 404,
          message: 'Report not found.',
        });
      }

      shareId = share._id;
    } else {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Report not found.',
      });
    }

    const storage = getStorageProvider();
    const downloadStream = storage.getFile(report.storage.fileId);
    const safeName = sanitizeOriginalFilename(report.storage.originalFileName);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `${dispositionType}; filename="${safeName}"`
    );

    await MedicalReportAuditLog.create({
      reportId: report._id,
      shareId,
      appointmentId,
      actorUserId: req.user.userId,
      actorRole: req.user.role,
      action: dispositionType === 'attachment' ? 'downloaded' : 'viewed',
    }).catch(() => {});

    downloadStream.on('error', () => {
      if (!res.headersSent) {
        res.status(404).json({
          success: false,
          code: 404,
          message: 'Report file not found.',
        });
      } else {
        res.end();
      }
    });

    downloadStream.pipe(res);
  } catch (error) {
    if (error.statusCode) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Report not found.',
      });
    }
    next(error);
  }
}

const previewReport = (req, res, next) => handleStreamReport(req, res, next, 'inline');
const downloadReport = (req, res, next) => handleStreamReport(req, res, next, 'attachment');

module.exports = {
  uploadReport,
  listReports,
  listFamilyReports,
  getReportById,
  updateReportMetadata,
  deleteReport,
  previewReport,
  downloadReport,
  serializeReport,
};
