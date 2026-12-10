import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle,
  Download,
  Eye,
  FileText,
  Paperclip,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import Navbar from '../components/Navbar.jsx';
import PdfReportViewer from '../components/medical/PdfReportViewer.jsx';
import {
  CONSULTATION_ATTACHMENT_CATEGORIES,
  amendConsultation,
  completeConsultation,
  deleteDraftAttachment,
  fetchPrescriptionPdfUrl,
  getOrCreateConsultation,
  getSharedReportsForConsultation,
  saveConsultationDraft,
  uploadConsultationAttachment,
} from '../utils/consultationsApi.js';
import {
  fetchReportBlobUrl,
  formatFileSize,
} from '../utils/medicalReportsApi.js';

export default function ConsultationWorkspacePage() {
  const { appointmentId } = useParams();
  const { accessToken, refreshAccessToken, loading: authLoading } = useAuth();

  const [consultation, setConsultation] = useState(null);
  const [appointment, setAppointment] = useState(null);
  const [sharedReports, setSharedReports] = useState([]);

  const [symptoms, setSymptoms] = useState('');
  const [assessment, setAssessment] = useState('');
  const [prescriptions, setPrescriptions] = useState([]);
  const [testsText, setTestsText] = useState('');
  const [additionalRemarks, setAdditionalRemarks] = useState('');
  const [followUpRecommended, setFollowUpRecommended] = useState(false);
  const [followUpDate, setFollowUpDate] = useState('');
  const [followUpNotes, setFollowUpNotes] = useState('');

  const [attFile, setAttFile] = useState(null);
  const [attTitle, setAttTitle] = useState('');
  const [attCategory, setAttCategory] = useState(
    CONSULTATION_ATTACHMENT_CATEGORIES[0]
  );
  const [attDesc, setAttDesc] = useState('');
  const [uploadingAtt, setUploadingAtt] = useState(false);

  const [amendReason, setAmendReason] = useState('');
  const [amendNotes, setAmendNotes] = useState('');
  const [amending, setAmending] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);

  const [previewReport, setPreviewReport] = useState(null);

  const loadWorkspace = useCallback(async () => {
    if (!appointmentId) {
      setError('Invalid appointment link.');
      setLoading(false);
      return;
    }
    if (authLoading) return;
    if (!accessToken) {
      setError('Your session is not active. Please sign in again.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await getOrCreateConsultation(appointmentId, {
        accessToken,
        refreshAccessToken,
      });
      const c = data.consultation;
      setConsultation(c);
      setAppointment(data.appointment);
      setSymptoms(c.symptoms || '');
      setAssessment(c.assessment || '');
      setPrescriptions(c.prescriptions || []);
      setTestsText((c.testsRecommended || []).join(', '));
      setAdditionalRemarks(c.additionalRemarks || '');
      setFollowUpRecommended(Boolean(c.followUp?.recommended));
      setFollowUpDate(
        c.followUp?.recommendedDate
          ? new Date(c.followUp.recommendedDate).toISOString().split('T')[0]
          : ''
      );
      setFollowUpNotes(c.followUp?.notes || '');

      try {
        const sharedRes = await getSharedReportsForConsultation(c.id, {
          accessToken,
          refreshAccessToken,
        });
        setSharedReports(sharedRes?.reports || []);
      } catch {
        setSharedReports([]);
      }
    } catch (err) {
      setError(err?.message || 'Unable to load consultation workspace.');
    } finally {
      setLoading(false);
    }
  }, [appointmentId, accessToken, refreshAccessToken, authLoading]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const refreshSharedReports = async () => {
    if (!consultation?.id) return;
    try {
      const sharedRes = await getSharedReportsForConsultation(consultation.id, {
        accessToken,
        refreshAccessToken,
      });
      setSharedReports(sharedRes?.reports || []);
    } catch {
      // ignore
    }
  };

  const buildDraftPayload = () => ({
    symptoms,
    assessment,
    prescriptions: prescriptions.filter((p) => p.medication?.trim()),
    testsRecommended: testsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    additionalRemarks,
    followUp: {
      recommended: followUpRecommended,
      recommendedDate: followUpRecommended && followUpDate ? followUpDate : null,
      notes: followUpNotes,
    },
  });

  const handleSaveDraft = async () => {
    if (!consultation || consultation.status === 'FINALIZED' || saving) return;
    setSaving(true);
    setError(null);
    setToast(null);
    try {
      const res = await saveConsultationDraft(
        appointmentId,
        buildDraftPayload(),
        { accessToken, refreshAccessToken }
      );
      setConsultation(res.consultation);
      setToast('Draft saved.');
    } catch (err) {
      setError(err?.message || 'Failed to save draft.');
    } finally {
      setSaving(false);
    }
  };

  const handleComplete = async () => {
    if (!consultation || consultation.status === 'FINALIZED' || completing) return;
    setCompleting(true);
    setError(null);
    setToast(null);
    try {
      await saveConsultationDraft(appointmentId, buildDraftPayload(), {
        accessToken,
        refreshAccessToken,
      });
      const res = await completeConsultation(consultation.id, {
        accessToken,
        refreshAccessToken,
      });
      setConsultation(res.consultation);
      setToast('Consultation finalized and records published.');
      await refreshSharedReports();
    } catch (err) {
      setError(err?.message || 'Failed to finalize consultation.');
    } finally {
      setCompleting(false);
    }
  };

  const handleUploadAttachment = async (e) => {
    e.preventDefault();
    if (!consultation || !attFile || !attTitle.trim() || uploadingAtt) return;
    setUploadingAtt(true);
    setError(null);
    try {
      const res = await uploadConsultationAttachment(
        consultation.id,
        {
          file: attFile,
          title: attTitle.trim(),
          category: attCategory,
          description: attDesc.trim(),
        },
        { accessToken }
      );
      setConsultation((prev) => ({
        ...prev,
        attachments: [...(prev?.attachments || []), res.attachment],
      }));
      setAttFile(null);
      setAttTitle('');
      setAttDesc('');
      setToast('Attachment added to consultation draft.');
    } catch (err) {
      setError(err?.message || 'Failed to upload attachment.');
    } finally {
      setUploadingAtt(false);
    }
  };

  const handleRemoveDraftAttachment = async (reportId) => {
    if (!consultation || consultation.status === 'FINALIZED') return;
    try {
      await deleteDraftAttachment(consultation.id, reportId, {
        accessToken,
        refreshAccessToken,
      });
      setConsultation((prev) => ({
        ...prev,
        attachments: (prev?.attachments || []).filter((a) => a.reportId !== reportId),
      }));
      setToast('Draft attachment removed.');
    } catch (err) {
      setError(err?.message || 'Could not remove attachment.');
    }
  };

  const handleOpenSharedReport = async (report) => {
    // Re-check share validity on every open; if revoked mid-consultation, refresh & block
    try {
      const sharedRes = await getSharedReportsForConsultation(consultation.id, {
        accessToken,
        refreshAccessToken,
      });
      const activeList = sharedRes?.reports || [];
      setSharedReports(activeList);
      if (!activeList.some((r) => r.id === report.id)) {
        setError('Access to this report was revoked by the patient.');
        return;
      }
      setPreviewReport(report);
    } catch (err) {
      setError(err?.message || 'Unable to verify report access.');
    }
  };

  const handleDownloadSharedReport = async (report) => {
    try {
      const { blobUrl } = await fetchReportBlobUrl(
        report.id,
        { mode: 'download', appointmentId },
        { accessToken, refreshAccessToken }
      );
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = report.storage?.originalFileName || `${report.title}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    } catch {
      await refreshSharedReports();
      setError('Report access was revoked or is no longer available.');
    }
  };

  const handleDownloadPrescription = async () => {
    if (!consultation?.id) return;
    try {
      const url = await fetchPrescriptionPdfUrl(consultation.id, {
        accessToken,
        refreshAccessToken,
      });
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err?.message || 'Unable to download prescription PDF.');
    }
  };

  const handleAmend = async (e) => {
    e.preventDefault();
    if (!consultation || amending) return;
    setAmending(true);
    setError(null);
    try {
      const res = await amendConsultation(
        consultation.id,
        { reason: amendReason, notes: amendNotes },
        { accessToken, refreshAccessToken }
      );
      setConsultation(res.consultation);
      setAmendReason('');
      setAmendNotes('');
      setToast('Consultation amendment recorded.');
    } catch (err) {
      setError(err?.message || 'Failed to record amendment.');
    } finally {
      setAmending(false);
    }
  };

  const isFinalized = consultation?.status === 'FINALIZED';
  const patientName =
    consultation?.patientSnapshot?.fullName ||
    appointment?.patientSnapshot?.fullName ||
    'Patient';

  return (
    <div className="app-layout">
      <Navbar />

      <main className="main-content">
        <div style={{ marginBottom: '1rem' }}>
          <Link
            to="/doctor"
            className="btn btn-secondary btn-sm"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', textDecoration: 'none' }}
          >
            <ArrowLeft size={16} />
            <span>Back to Doctor Portal</span>
          </Link>
        </div>

        {loading ? (
          <div className="card" style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--slate-500)' }}>
            Loading consultation workspace...
          </div>
        ) : !consultation ? (
          <div className="card" style={{ padding: '1.75rem' }}>
            <div className="alert alert-error" style={{ marginBottom: '1rem' }} role="alert">
              {error || 'Unable to load consultation workspace.'}
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={loadWorkspace}
            >
              <RefreshCw size={14} />
              <span>Retry</span>
            </button>
          </div>
        ) : (
          <>
            <div className="card" style={{ marginBottom: '1.25rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
                <div>
                  <h1 className="page-title" style={{ marginBottom: '0.25rem' }}>
                    Consultation Workspace
                  </h1>
                  {consultation?.patientType === 'DEPENDENT' ? (
                    <p style={{ color: 'var(--primary-800)', fontWeight: 600, margin: 0 }}>
                      Patient: {patientName} / Booked by: Account {consultation.bookedByUserId?.slice(-6)} / Relationship:{' '}
                      {consultation.patientSnapshot?.relationship || 'Family'}
                    </p>
                  ) : (
                    <p style={{ color: 'var(--slate-700)', fontWeight: 600, margin: 0 }}>
                      Patient: {patientName} (Self Booking)
                    </p>
                  )}
                  <p style={{ fontSize: '0.82rem', color: 'var(--slate-500)', marginTop: '0.3rem' }}>
                    Status: <strong>{consultation?.status}</strong> • Version {consultation?.version || 1}
                    {appointment?.date ? ` • Scheduled: ${new Date(appointment.date).toLocaleString()}` : ''}
                  </p>
                </div>

                {isFinalized && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleDownloadPrescription}
                  >
                    <Download size={15} />
                    <span>Prescription PDF</span>
                  </button>
                )}
              </div>
            </div>

            {toast && (
              <div className="alert alert-success" style={{ marginBottom: '1rem' }} role="status">
                {toast}
              </div>
            )}
            {error && (
              <div className="alert alert-error" style={{ marginBottom: '1rem' }} role="alert">
                {error}
              </div>
            )}

            {/* Shared Medical Reports Panel */}
            <div className="card" style={{ marginBottom: '1.25rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <FileText size={18} style={{ color: 'var(--primary-600)' }} />
                  <h2 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0 }}>
                    Shared Medical Reports ({sharedReports.length})
                  </h2>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={refreshSharedReports}
                >
                  <RefreshCw size={14} />
                  <span>Refresh</span>
                </button>
              </div>

              {sharedReports.length === 0 ? (
                <div style={{ padding: '1rem', background: 'var(--slate-50)', borderRadius: 'var(--radius-md)', color: 'var(--slate-500)', fontSize: '0.875rem' }}>
                  The patient has not shared any medical reports for this appointment.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {sharedReports.map((rep) => (
                    <div
                      key={rep.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '0.65rem 0.85rem',
                        border: '1px solid var(--slate-200)',
                        borderRadius: 'var(--radius-md)',
                        flexWrap: 'wrap',
                        gap: '0.5rem',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{rep.title}</div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--slate-500)' }}>
                          {rep.category} • {formatFileSize(rep.storage?.fileSize)}
                          {rep.reportDate ? ` • ${new Date(rep.reportDate).toLocaleDateString()}` : ''}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '0.4rem' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleOpenSharedReport(rep)}
                        >
                          <Eye size={14} />
                          <span>View</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-primary btn-sm"
                          onClick={() => handleDownloadSharedReport(rep)}
                        >
                          <Download size={14} />
                          <span>Download</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Clinical Notes & Prescriptions */}
            <div className="card" style={{ marginBottom: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <h2 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0 }}>
                Clinical Notes &amp; Prescription
              </h2>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Symptoms</label>
                <textarea
                  className="form-input"
                  rows={2}
                  value={symptoms}
                  onChange={(e) => setSymptoms(e.target.value)}
                  disabled={isFinalized}
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Clinical Assessment</label>
                <textarea
                  className="form-input"
                  rows={3}
                  value={assessment}
                  onChange={(e) => setAssessment(e.target.value)}
                  disabled={isFinalized}
                />
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <label className="form-label" style={{ margin: 0 }}>Prescriptions</label>
                  {!isFinalized && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        setPrescriptions((prev) => [
                          ...prev,
                          { medication: '', dosage: '', frequency: '', duration: '', instructions: '' },
                        ])
                      }
                    >
                      <Plus size={14} />
                      <span>Add Medication</span>
                    </button>
                  )}
                </div>
                {prescriptions.map((item, idx) => (
                  <div
                    key={idx}
                    style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr auto', gap: '0.45rem', marginBottom: '0.45rem' }}
                  >
                    <input
                      className="form-input"
                      placeholder="Medication"
                      value={item.medication}
                      disabled={isFinalized}
                      onChange={(e) => {
                        const next = [...prescriptions];
                        next[idx] = { ...next[idx], medication: e.target.value };
                        setPrescriptions(next);
                      }}
                    />
                    <input
                      className="form-input"
                      placeholder="Dosage"
                      value={item.dosage}
                      disabled={isFinalized}
                      onChange={(e) => {
                        const next = [...prescriptions];
                        next[idx] = { ...next[idx], dosage: e.target.value };
                        setPrescriptions(next);
                      }}
                    />
                    <input
                      className="form-input"
                      placeholder="Frequency"
                      value={item.frequency}
                      disabled={isFinalized}
                      onChange={(e) => {
                        const next = [...prescriptions];
                        next[idx] = { ...next[idx], frequency: e.target.value };
                        setPrescriptions(next);
                      }}
                    />
                    <input
                      className="form-input"
                      placeholder="Duration"
                      value={item.duration}
                      disabled={isFinalized}
                      onChange={(e) => {
                        const next = [...prescriptions];
                        next[idx] = { ...next[idx], duration: e.target.value };
                        setPrescriptions(next);
                      }}
                    />
                    {!isFinalized && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() =>
                          setPrescriptions((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Recommended Tests (comma-separated)</label>
                <input
                  type="text"
                  className="form-input"
                  value={testsText}
                  onChange={(e) => setTestsText(e.target.value)}
                  disabled={isFinalized}
                  placeholder="e.g. CBC, HbA1c"
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Additional Remarks</label>
                <textarea
                  className="form-input"
                  rows={2}
                  value={additionalRemarks}
                  onChange={(e) => setAdditionalRemarks(e.target.value)}
                  disabled={isFinalized}
                  placeholder="Caregiver guidance, precautions, or extra notes..."
                />
              </div>

              <div style={{ background: 'var(--slate-50)', padding: '0.85rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--slate-200)' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 600, cursor: isFinalized ? 'default' : 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={followUpRecommended}
                    onChange={(e) => setFollowUpRecommended(e.target.checked)}
                    disabled={isFinalized}
                  />
                  <span>Recommend Follow-Up Consultation</span>
                </label>
                {followUpRecommended && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '0.65rem', marginTop: '0.6rem' }}>
                    <input
                      type="date"
                      className="form-input"
                      value={followUpDate}
                      onChange={(e) => setFollowUpDate(e.target.value)}
                      disabled={isFinalized}
                    />
                    <input
                      type="text"
                      className="form-input"
                      placeholder="Follow-up notes"
                      value={followUpNotes}
                      onChange={(e) => setFollowUpNotes(e.target.value)}
                      disabled={isFinalized}
                    />
                  </div>
                )}
              </div>

              {!isFinalized && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
                  <button type="button" className="btn btn-secondary" onClick={handleSaveDraft} disabled={saving}>
                    <Save size={15} />
                    <span>{saving ? 'Saving...' : 'Save Draft'}</span>
                  </button>
                  <button type="button" className="btn btn-primary" onClick={handleComplete} disabled={completing}>
                    <CheckCircle size={15} />
                    <span>{completing ? 'Finalizing...' : 'Complete Consultation'}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Consultation Reports & Attachments */}
            <div className="card" style={{ marginBottom: '1.25rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
                <Paperclip size={18} style={{ color: 'var(--primary-600)' }} />
                <h2 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0 }}>
                  Consultation Reports &amp; Attachments ({consultation?.attachments?.length || 0})
                </h2>
              </div>

              {(consultation?.attachments || []).length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', marginBottom: '0.85rem' }}>
                  {consultation.attachments.map((att) => (
                    <div
                      key={att.reportId}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '0.55rem 0.75rem',
                        border: '1px solid var(--slate-200)',
                        borderRadius: '8px',
                      }}
                    >
                      <div>
                        <strong>{att.title}</strong>{' '}
                        <span className="badge department">{att.category}</span>
                      </div>
                      {!isFinalized && (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => handleRemoveDraftAttachment(att.reportId)}
                        >
                          <Trash2 size={14} />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {!isFinalized && (
                <form onSubmit={handleUploadAttachment} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: '0.5rem', alignItems: 'center' }}>
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => setAttFile(e.target.files?.[0] || null)}
                    required
                  />
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Attachment Title *"
                    value={attTitle}
                    onChange={(e) => setAttTitle(e.target.value)}
                    required
                  />
                  <select
                    className="form-select"
                    value={attCategory}
                    onChange={(e) => setAttCategory(e.target.value)}
                  >
                    {CONSULTATION_ATTACHMENT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <button type="submit" className="btn btn-outline-primary btn-sm" disabled={uploadingAtt}>
                    {uploadingAtt ? 'Uploading...' : 'Upload PDF'}
                  </button>
                </form>
              )}
            </div>

            {/* Amendments (only when FINALIZED) */}
            {isFinalized && (
              <div className="card">
                <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '0.75rem' }}>
                  Amendments ({consultation?.amendments?.length || 0})
                </h2>
                {(consultation?.amendments || []).map((am) => (
                  <div
                    key={am.version}
                    style={{ padding: '0.65rem', background: 'var(--slate-50)', borderRadius: '8px', marginBottom: '0.5rem' }}
                  >
                    <strong>v{am.version}</strong> — {am.reason} ({new Date(am.amendedAt).toLocaleString()})
                    <div style={{ fontSize: '0.875rem', marginTop: '0.2rem' }}>{am.notes}</div>
                  </div>
                ))}
                <form onSubmit={handleAmend} style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.75rem' }}>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Amendment reason *"
                    value={amendReason}
                    onChange={(e) => setAmendReason(e.target.value)}
                    required
                  />
                  <textarea
                    className="form-input"
                    rows={2}
                    placeholder="Amendment clinical notes *"
                    value={amendNotes}
                    onChange={(e) => setAmendNotes(e.target.value)}
                    required
                  />
                  <div>
                    <button type="submit" className="btn btn-outline-primary btn-sm" disabled={amending}>
                      {amending ? 'Saving Amendment...' : 'Add Amendment'}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </>
        )}
      </main>

      <PdfReportViewer
        isOpen={Boolean(previewReport)}
        onClose={() => setPreviewReport(null)}
        report={previewReport}
        appointmentId={appointmentId}
      />
    </div>
  );
}
