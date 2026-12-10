const mongoose = require('mongoose');
const MedicalReport = require('../models/MedicalReport');
const MedicalReportShare = require('../models/MedicalReportShare');
const MedicalReportAuditLog = require('../models/MedicalReportAuditLog');
const { serializeReport } = require('./medicalReportController');

function serializeShare(share, reportDoc = null) {
  return {
    id: String(share._id),
    reportId: String(share.reportId),
    ownerUserId: share.ownerUserId,
    patientType: share.patientType,
    dependentId: share.dependentId || null,
    appointmentId: share.appointmentId,
    holdId: share.holdId || null,
    doctorId: share.doctorId,
    hospitalId: share.hospitalId,
    status: share.status,
    consentGivenAt: share.consentGivenAt || null,
    activatedAt: share.activatedAt || null,
    expiresAt: share.expiresAt || null,
    revokedAt: share.revokedAt || null,
    revokedBy: share.revokedBy || null,
    createdAt: share.createdAt || null,
    report: reportDoc ? serializeReport(reportDoc) : undefined,
  };
}

/**
 * GET /api/medical-reports/:id/shares
 */
const getReportShares = async (req, res, next) => {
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

    const shares = await MedicalReportShare.find({
      reportId: report._id,
      ownerUserId: req.user.userId,
    })
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      data: {
        report: serializeReport(report),
        shares: shares.map((s) => serializeShare(s)),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/medical-report-shares/me
 */
const getMyShares = async (req, res, next) => {
  try {
    const ownerUserId = req.user.userId;
    const shares = await MedicalReportShare.find({ ownerUserId })
      .sort({ createdAt: -1 })
      .lean();

    const reportIds = Array.from(new Set(shares.map((s) => String(s.reportId))));
    const reports = await MedicalReport.find({ _id: { $in: reportIds } }).lean();
    const reportMap = new Map(reports.map((r) => [String(r._id), r]));

    return res.status(200).json({
      success: true,
      data: {
        shares: shares.map((s) =>
          serializeShare(s, reportMap.get(String(s.reportId)) || null)
        ),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/medical-report-shares/:id/revoke
 */
const revokeShare = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Share record not found.',
      });
    }

    const share = await MedicalReportShare.findOne({
      _id: id,
      ownerUserId: req.user.userId,
    });

    if (!share) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Share record not found.',
      });
    }

    if (share.status !== 'REVOKED') {
      share.status = 'REVOKED';
      share.revokedAt = new Date();
      share.revokedBy = req.user.userId;
      await share.save();

      await MedicalReportAuditLog.create({
        reportId: share.reportId,
        shareId: share._id,
        appointmentId: share.appointmentId,
        actorUserId: req.user.userId,
        actorRole: req.user.role,
        action: 'revoked',
        note: 'Share revoked by patient owner',
      }).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      message: 'Report sharing revoked.',
      data: {
        share: serializeShare(share),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Internal helper: validates that every reportId belongs to the actual patient
 * (ownerUserId + patientType + dependentId) and is ACTIVE.
 */
async function validateReportsForPatient({
  reportIds = [],
  ownerUserId,
  patientType = 'SELF',
  dependentId = null,
}) {
  const uniqueIds = Array.from(
    new Set(
      (Array.isArray(reportIds) ? reportIds : [])
        .map((id) => String(id).trim())
        .filter(Boolean)
    )
  );

  if (uniqueIds.length === 0) {
    return { valid: true, reports: [] };
  }

  for (const id of uniqueIds) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return {
        valid: false,
        statusCode: 400,
        message: 'One or more selected medical reports are invalid.',
      };
    }
  }

  const reports = await MedicalReport.find({
    _id: { $in: uniqueIds },
    ownerUserId: String(ownerUserId),
    patientType: patientType === 'DEPENDENT' ? 'DEPENDENT' : 'SELF',
    dependentId: patientType === 'DEPENDENT' ? String(dependentId) : null,
    status: 'ACTIVE',
  }).lean();

  if (reports.length !== uniqueIds.length) {
    return {
      valid: false,
      statusCode: 403,
      message:
        'Selected medical reports must belong to the patient receiving this consultation.',
    };
  }

  return { valid: true, reports };
}

/**
 * POST /internal/medical-reports/validate-ownership
 */
const validateOwnershipInternal = async (req, res, next) => {
  try {
    const { reportIds, ownerUserId, patientType, dependentId } = req.body || {};
    const check = await validateReportsForPatient({
      reportIds,
      ownerUserId,
      patientType,
      dependentId,
    });

    if (!check.valid) {
      return res.status(check.statusCode).json({
        success: false,
        code: check.statusCode,
        message: check.message,
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        valid: true,
        reports: check.reports.map((r) => ({
          id: String(r._id),
          title: r.title,
          category: r.category,
        })),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /internal/medical-reports/shares/pending
 * Creates PENDING shares at slot hold / checkout time (never ACTIVE before confirmation).
 */
const createPendingSharesInternal = async (req, res, next) => {
  try {
    const {
      reportIds = [],
      ownerUserId,
      patientType = 'SELF',
      dependentId = null,
      holdId,
      doctorId,
      hospitalId,
      consentGivenAt,
    } = req.body || {};

    const check = await validateReportsForPatient({
      reportIds,
      ownerUserId,
      patientType,
      dependentId,
    });

    if (!check.valid) {
      return res.status(check.statusCode).json({
        success: false,
        code: check.statusCode,
        message: check.message,
      });
    }

    const tempAppointmentKey = `hold:${String(holdId)}`;
    const now = consentGivenAt ? new Date(consentGivenAt) : new Date();

    // Remove any stale PENDING shares on this holdId that were deselected
    const validIds = check.reports.map((r) => r._id);
    await MedicalReportShare.deleteMany({
      holdId: String(holdId),
      status: 'PENDING',
      reportId: { $nin: validIds },
    });

    const createdShares = [];
    for (const report of check.reports) {
      const share = await MedicalReportShare.findOneAndUpdate(
        { reportId: report._id, appointmentId: tempAppointmentKey },
        {
          $set: {
            ownerUserId: String(ownerUserId),
            patientType: patientType === 'DEPENDENT' ? 'DEPENDENT' : 'SELF',
            dependentId: patientType === 'DEPENDENT' ? String(dependentId) : null,
            holdId: String(holdId),
            doctorId: String(doctorId),
            hospitalId: String(hospitalId),
            status: 'PENDING',
            consentGivenAt: now,
          },
        },
        { new: true, upsert: true, setDefaultsOnInsert: true }
      );
      createdShares.push(serializeShare(share));
    }

    return res.status(200).json({
      success: true,
      data: { shares: createdShares },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /internal/medical-reports/shares/activate
 * Idempotently activates PENDING shares to ACTIVE after confirmed payment or free booking.
 */
const activateSharesInternal = async (req, res, next) => {
  try {
    const {
      holdId,
      appointmentId,
      reportIds = [],
      ownerUserId,
      patientType = 'SELF',
      dependentId = null,
      doctorId,
      hospitalId,
      consentGivenAt,
    } = req.body || {};

    if (!appointmentId) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'appointmentId is required.',
      });
    }

    const now = new Date();
    const cleanApptId = String(appointmentId);
    const tempKey = holdId ? `hold:${String(holdId)}` : null;

    // 1. Activate any PENDING shares created during hold/checkout
    if (tempKey) {
      const pendingShares = await MedicalReportShare.find({
        $or: [{ holdId: String(holdId) }, { appointmentId: tempKey }],
        status: 'PENDING',
      });

      for (const share of pendingShares) {
        try {
          share.appointmentId = cleanApptId;
          share.status = 'ACTIVE';
          share.activatedAt = now;
          await share.save();

          await MedicalReportAuditLog.create({
            reportId: share.reportId,
            shareId: share._id,
            appointmentId: cleanApptId,
            actorUserId: share.ownerUserId,
            actorRole: 'patient',
            action: 'activated',
            note: 'Share activated on appointment confirmation',
          }).catch(() => {});
        } catch (err) {
          // Idempotent on duplicate (reportId, appointmentId)
          if (err.code !== 11000) throw err;
        }
      }
    }

    // 2. Also ensure any explicitly passed reportIds are activated idempotently
    if (Array.isArray(reportIds) && reportIds.length > 0 && ownerUserId) {
      const check = await validateReportsForPatient({
        reportIds,
        ownerUserId,
        patientType,
        dependentId,
      });

      if (!check.valid) {
        return res.status(check.statusCode).json({
          success: false,
          code: check.statusCode,
          message: check.message,
        });
      }

      for (const report of check.reports) {
        const existing = await MedicalReportShare.findOne({
          reportId: report._id,
          appointmentId: cleanApptId,
        });

        if (existing) {
          if (existing.status === 'PENDING') {
            existing.status = 'ACTIVE';
            existing.activatedAt = now;
            await existing.save();
          }
          continue;
        }

        const created = await MedicalReportShare.create({
          reportId: report._id,
          ownerUserId: String(ownerUserId),
          patientType: patientType === 'DEPENDENT' ? 'DEPENDENT' : 'SELF',
          dependentId: patientType === 'DEPENDENT' ? String(dependentId) : null,
          appointmentId: cleanApptId,
          holdId: holdId ? String(holdId) : null,
          doctorId: String(doctorId),
          hospitalId: String(hospitalId),
          status: 'ACTIVE',
          consentGivenAt: consentGivenAt ? new Date(consentGivenAt) : now,
          activatedAt: now,
        });

        await MedicalReportAuditLog.create({
          reportId: report._id,
          shareId: created._id,
          appointmentId: cleanApptId,
          actorUserId: String(ownerUserId),
          actorRole: 'patient',
          action: 'activated',
          note: 'Share activated on appointment confirmation',
        }).catch(() => {});
      }
    }

    const activeShares = await MedicalReportShare.find({
      appointmentId: cleanApptId,
      status: 'ACTIVE',
    }).lean();

    return res.status(200).json({
      success: true,
      data: {
        shares: activeShares.map((s) => serializeShare(s)),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /internal/medical-reports/shares/revoke-appointment
 * Revokes or expires shares when an appointment is cancelled or completed.
 */
const revokeAppointmentSharesInternal = async (req, res, next) => {
  try {
    const { appointmentId, reason = 'cancelled', actorUserId = 'system' } =
      req.body || {};
    if (!appointmentId) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'appointmentId is required.',
      });
    }

    const targetStatus = reason === 'completed' ? 'EXPIRED' : 'REVOKED';
    const now = new Date();

    const shares = await MedicalReportShare.find({
      appointmentId: String(appointmentId),
      status: { $in: ['PENDING', 'ACTIVE'] },
    });

    for (const share of shares) {
      share.status = targetStatus;
      if (targetStatus === 'EXPIRED') {
        share.expiresAt = now;
      } else {
        share.revokedAt = now;
        share.revokedBy = String(actorUserId);
      }
      await share.save();

      await MedicalReportAuditLog.create({
        reportId: share.reportId,
        shareId: share._id,
        appointmentId: share.appointmentId,
        actorUserId: String(actorUserId),
        actorRole: 'system',
        action: targetStatus === 'EXPIRED' ? 'expired' : 'revoked',
        note: `Appointment ${reason}`,
      }).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      data: { updatedCount: shares.length, status: targetStatus },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getReportShares,
  getMyShares,
  revokeShare,
  validateReportsForPatient,
  validateOwnershipInternal,
  createPendingSharesInternal,
  activateSharesInternal,
  revokeAppointmentSharesInternal,
  serializeShare,
};
