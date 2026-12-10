import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Calendar, Download, Eye, Plus, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import Navbar from '../components/Navbar.jsx';
import UploadReportModal from '../components/medical/UploadReportModal.jsx';
import PdfReportViewer from '../components/medical/PdfReportViewer.jsx';
import {
  fetchPrescriptionPdfUrl,
  getFamilyConsultations,
} from '../utils/consultationsApi.js';
import { formatFileSize } from '../utils/medicalReportsApi.js';

export default function FamilyMemberRecordsPage() {
  const { dependentId } = useParams();
  const { accessToken, refreshAccessToken } = useAuth();
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [viewerReport, setViewerReport] = useState(null);

  const loadRecords = useCallback(async () => {
    if (!dependentId || !accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await getFamilyConsultations(dependentId, {
        accessToken,
        refreshAccessToken,
      });
      setData(res);
    } catch (err) {
      setError(err?.message || 'Unable to load family member records.');
    } finally {
      setLoading(false);
    }
  }, [dependentId, accessToken, refreshAccessToken]);

  useEffect(() => {
    loadRecords();
  }, [loadRecords]);

  const handleOpenPrescription = async (consultationId) => {
    try {
      const url = await fetchPrescriptionPdfUrl(consultationId, {
        accessToken,
        refreshAccessToken,
      });
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err?.message || 'Unable to open prescription PDF.');
    }
  };

  const dependent = data?.dependent;
  const consultations = data?.consultations || [];
  const reports = data?.reports || [];
  const followUps = data?.followUpReminders || [];

  return (
    <div className="app-layout">
      <Navbar />

      <main className="main-content">
        <div style={{ marginBottom: '1rem' }}>
          <Link
            to="/patient/medical-records"
            className="btn btn-secondary btn-sm"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', textDecoration: 'none' }}
          >
            <ArrowLeft size={16} />
            <span>Back to Medical Records</span>
          </Link>
        </div>

        {loading ? (
          <div className="card" style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--slate-500)' }}>
            Loading family member records...
          </div>
        ) : error ? (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        ) : (
          <>
            <div className="card" style={{ marginBottom: '1.25rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
                <div>
                  <h1 className="page-title" style={{ marginBottom: '0.25rem' }}>
                    {dependent?.fullName || 'Family Member'} — Medical Records
                  </h1>
                  <p style={{ color: 'var(--slate-600)', margin: 0 }}>
                    Relationship: <strong>{dependent?.relationship}</strong> • Contact: {dependent?.phoneNumber}
                  </p>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.45rem', fontSize: '0.8rem', color: 'var(--primary-800)', background: 'var(--primary-50)', padding: '0.3rem 0.6rem', borderRadius: '6px' }}>
                    <ShieldCheck size={14} />
                    <span>
                      Caregiver Authorization: {data?.caregiverAuthorization?.status || 'OWNER_AUTHORIZED'} —{' '}
                      {data?.caregiverAuthorization?.note}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setUploadOpen(true)}
                >
                  <Plus size={15} />
                  <span>Upload Report</span>
                </button>
              </div>
            </div>

            {/* Upcoming Follow-Ups */}
            {followUps.length > 0 && (
              <section className="card" style={{ marginBottom: '1.25rem' }}>
                <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '0.75rem' }}>
                  Upcoming Follow-Ups
                </h2>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  {followUps.map((rem) => (
                    <div
                      key={rem._id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '0.65rem',
                        padding: '0.75rem',
                        background: 'var(--primary-50)',
                        border: '1px solid var(--primary-200)',
                        borderRadius: 'var(--radius-md)',
                      }}
                    >
                      <div style={{ fontSize: '0.875rem' }}>
                        <div style={{ fontWeight: 700, color: 'var(--primary-900)' }}>
                          <Calendar size={14} style={{ display: 'inline', marginRight: '0.3rem' }} />
                          {rem.doctorName} ({rem.hospitalName})
                        </div>
                        <div style={{ color: 'var(--primary-800)' }}>
                          Recommended Date: {new Date(rem.recommendedDate).toLocaleDateString()}
                          {rem.notes ? ` • ${rem.notes}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() =>
                          navigate('/patient', {
                            state: {
                              preselectedDependent: {
                                id: dependent.dependentId || dependentId,
                                fullName: dependent.fullName,
                                relationship: dependent.relationship,
                              },
                              preselectedFollowUp: {
                                doctorId: rem.doctorId,
                                hospitalId: rem.hospitalId,
                                recommendedDate: rem.recommendedDate,
                              },
                            },
                          })
                        }
                      >
                        Book Follow-Up
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Consultation History */}
            <section className="card" style={{ marginBottom: '1.25rem' }}>
              <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '0.75rem' }}>
                Consultation History ({consultations.length})
              </h2>
              {consultations.length === 0 ? (
                <div style={{ color: 'var(--slate-500)', fontSize: '0.9rem' }}>
                  No finalized consultations for this family member yet.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {consultations.map((c) => (
                    <div
                      key={c.id}
                      style={{ border: '1px solid var(--slate-200)', borderRadius: 'var(--radius-md)', padding: '0.85rem' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <div>
                          <div style={{ fontWeight: 700 }}>{c.doctorSnapshot?.name || 'Doctor'}</div>
                          <div style={{ fontSize: '0.8rem', color: 'var(--slate-500)' }}>
                            {c.hospitalSnapshot?.name} •{' '}
                            {c.finalizedAt ? new Date(c.finalizedAt).toLocaleString() : '—'}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-outline-primary btn-sm"
                          onClick={() => handleOpenPrescription(c.id)}
                        >
                          <Download size={14} />
                          <span>Prescription PDF</span>
                        </button>
                      </div>
                      {c.symptoms && (
                        <p style={{ margin: '0.4rem 0 0', fontSize: '0.85rem' }}>
                          <strong>Symptoms:</strong> {c.symptoms}
                        </p>
                      )}
                      {c.assessment && (
                        <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem' }}>
                          <strong>Assessment:</strong> {c.assessment}
                        </p>
                      )}
                      {c.additionalRemarks && (
                        <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem' }}>
                          <strong>Remarks:</strong> {c.additionalRemarks}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Reports (Patient & Doctor Uploaded) */}
            <section className="card">
              <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '0.75rem' }}>
                Medical Reports ({reports.length})
              </h2>
              {reports.length === 0 ? (
                <div style={{ color: 'var(--slate-500)', fontSize: '0.9rem' }}>
                  No reports uploaded for {dependent?.fullName} yet.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {reports.map((rep) => (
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
                        <div style={{ fontWeight: 700 }}>
                          {rep.title}{' '}
                          <span className="badge department">
                            {rep.source === 'DOCTOR_UPLOAD' ? 'Doctor Uploaded' : 'Patient Uploaded'}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--slate-500)' }}>
                          {rep.category} • {formatFileSize(rep.storage?.fileSize)}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setViewerReport(rep)}
                      >
                        <Eye size={14} />
                        <span>View</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <UploadReportModal
        isOpen={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={loadRecords}
        familyMembers={
          dependent
            ? [{ id: dependent.dependentId || dependentId, fullName: dependent.fullName, relationship: dependent.relationship }]
            : []
        }
        defaultPatientType="DEPENDENT"
        defaultDependentId={dependentId}
      />

      <PdfReportViewer
        isOpen={Boolean(viewerReport)}
        onClose={() => setViewerReport(null)}
        report={viewerReport}
      />
    </div>
  );
}
