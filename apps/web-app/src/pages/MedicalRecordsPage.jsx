import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import {
  getMyMedicalRecords,
  downloadPrescriptionPdf,
} from '../utils/consultationApi';
import {
  FileText,
  Search,
  Calendar,
  Stethoscope,
  Building2,
  Download,
  Eye,
  CalendarPlus,
  AlertCircle,
  RefreshCw,
  Pill,
  Clock,
} from 'lucide-react';

export default function MedicalRecordsPage() {
  const { accessToken, refreshAccessToken } = useAuth();
  const navigate = useNavigate();

  const [records, setRecords] = useState([]);
  const [summary, setSummary] = useState({
    totalConsultations: 0,
    upcomingFollowUps: 0,
    latestConsultationAt: null,
    availablePrescriptions: 0,
  });
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [downloadingId, setDownloadingId] = useState(null);

  const authCtx = { accessToken, refreshAccessToken };

  const fetchRecords = useCallback(async () => {
    if (!accessToken) return;
    try {
      setLoading(true);
      setError(null);
      const res = await getMyMedicalRecords(
        { page, limit: 10, search, category, fromDate, toDate },
        authCtx
      );
      setRecords(res.data || []);
      if (res.summary) setSummary(res.summary);
      setPages(res.pages || 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [accessToken, page, search, category, fromDate, toDate]);

  useEffect(() => {
    fetchRecords();
  }, [fetchRecords]);

  const handleDownload = async (consultationId) => {
    try {
      setDownloadingId(consultationId);
      await downloadPrescriptionPdf(consultationId, authCtx);
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingId(null);
    }
  };

  const handleBookFollowUp = (record) => {
    navigate('/patient', {
      state: {
        preselectFollowUp: {
          hospitalId: record.hospitalId,
          doctorId: record.doctorId,
          categoryName:
            record.appointmentSnapshot?.categoryName || record.categoryId,
        },
      },
    });
  };

  return (
    <div className="app-layout">
      <Navbar />

      <main className="main-content" style={{ maxWidth: '1240px' }}>
        <div className="page-header" style={{ marginBottom: '1.5rem' }}>
          <div>
            <h1 className="page-title">My Medical Records</h1>
            <p className="page-subtitle">
              Completed consultation reports, prescriptions, and follow-up recommendations
            </p>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={fetchRecords}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>

        {/* Summary Cards */}
        <div className="stats-grid" style={{ marginBottom: '1.75rem' }}>
          <div className="stat-card">
            <div className="stat-info">
              <span className="stat-value">{summary.totalConsultations}</span>
              <span className="stat-label">Total Consultations</span>
            </div>
            <div className="stat-icon-wrapper">
              <FileText size={22} />
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-info">
              <span className="stat-value">{summary.upcomingFollowUps}</span>
              <span className="stat-label">Upcoming Follow-Ups</span>
            </div>
            <div className="stat-icon-wrapper" style={{ backgroundColor: 'var(--info-50)', color: 'var(--info-700)' }}>
              <CalendarPlus size={22} />
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-info">
              <span className="stat-value" style={{ fontSize: '1.125rem' }}>
                {summary.latestConsultationAt
                  ? new Date(summary.latestConsultationAt).toLocaleDateString()
                  : 'None'}
              </span>
              <span className="stat-label">Latest Consultation</span>
            </div>
            <div className="stat-icon-wrapper" style={{ backgroundColor: 'var(--warning-50)', color: 'var(--warning-700)' }}>
              <Clock size={22} />
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-info">
              <span className="stat-value">{summary.availablePrescriptions}</span>
              <span className="stat-label">Available Prescriptions</span>
            </div>
            <div className="stat-icon-wrapper" style={{ backgroundColor: 'var(--primary-50)', color: 'var(--primary-700)' }}>
              <Pill size={22} />
            </div>
          </div>
        </div>

        {error && (
          <div className="alert alert-error" style={{ marginBottom: '1.25rem' }}>
            <AlertCircle size={18} />
            <div>{error}</div>
          </div>
        )}

        {/* Filters */}
        <div className="card" style={{ marginBottom: '1.5rem' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '0.75rem',
            }}
          >
            <div style={{ position: 'relative' }}>
              <Search
                size={15}
                style={{
                  position: 'absolute',
                  left: '0.75rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--slate-400)',
                }}
              />
              <input
                type="text"
                className="form-input"
                style={{ paddingLeft: '2.25rem', fontSize: '0.875rem' }}
                placeholder="Search doctor or hospital..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>

            <input
              type="text"
              className="form-input"
              style={{ fontSize: '0.875rem' }}
              placeholder="Filter by category (e.g. Cardiology)"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
            />

            <input
              type="date"
              className="form-input"
              style={{ fontSize: '0.875rem' }}
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              aria-label="From date"
            />

            <input
              type="date"
              className="form-input"
              style={{ fontSize: '0.875rem' }}
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              aria-label="To date"
            />
          </div>
        </div>

        {/* Records List */}
        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="card"
                style={{ height: '120px', backgroundColor: 'var(--slate-100)' }}
              />
            ))}
          </div>
        ) : records.length === 0 ? (
          <div className="card">
            <div className="placeholder-box" style={{ minHeight: '180px' }}>
              <div className="placeholder-icon">
                <FileText size={24} />
              </div>
              <div className="placeholder-title">No Medical Records Found</div>
              <p className="placeholder-text">
                Completed consultations and digital prescriptions published by your doctors will appear here.
              </p>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {records.map((rec) => {
              const snap = rec.appointmentSnapshot || {};
              const hasPrescription =
                !rec.noMedicationPrescribed && (rec.prescriptions || []).length > 0;
              const consultDate = rec.completedAt || rec.publishedAt || rec.createdAt;

              return (
                <div key={rec._id} className="card">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      flexWrap: 'wrap',
                      gap: '1rem',
                    }}
                  >
                    <div style={{ flex: 1, minWidth: '260px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.375rem' }}>
                        <span className="badge status-confirmed">Completed</span>
                        <span className="badge department">
                          {snap.categoryName || rec.categoryId || 'General Medicine'}
                        </span>
                        {rec.version > 1 && (
                          <span className="badge status-pending">Amended (v{rec.version})</span>
                        )}
                        {hasPrescription && (
                          <span className="badge doctor">
                            {rec.prescriptions.length} Medicine{rec.prescriptions.length !== 1 ? 's' : ''}
                          </span>
                        )}
                      </div>

                      <h3 style={{ fontSize: '1.0625rem', fontWeight: 700, color: 'var(--slate-900)', margin: '0 0 0.25rem' }}>
                        {snap.doctorName || rec.doctorId}
                        {snap.doctorSpecialization ? ` — ${snap.doctorSpecialization}` : ''}
                      </h3>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', fontSize: '0.8125rem', color: 'var(--slate-600)', marginBottom: '0.5rem' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                          <Building2 size={14} style={{ color: 'var(--primary-600)' }} />
                          {snap.hospitalName || rec.hospitalId}
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                          <Calendar size={14} style={{ color: 'var(--slate-500)' }} />
                          {new Date(consultDate).toLocaleString()}
                        </span>
                      </div>

                      <p style={{ fontSize: '0.875rem', color: 'var(--slate-700)', margin: 0 }}>
                        <strong>Assessment:</strong>{' '}
                        {rec.diagnosis?.trim()
                          ? rec.diagnosis
                          : rec.diagnosisStatus === 'PENDING'
                          ? 'Diagnosis pending / under evaluation'
                          : rec.symptoms?.slice(0, 140) || 'Consultation completed'}
                      </p>

                      {rec.followUp?.required && rec.followUp?.revisitDate && (
                        <div style={{ marginTop: '0.5rem', fontSize: '0.8125rem', color: 'var(--primary-700)', fontWeight: 600 }}>
                          Recommended Follow-Up: {rec.followUp.revisitDate}
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => navigate(`/patient/medical-records/${rec._id}`)}
                      >
                        <Eye size={14} />
                        <span>View Medical Record</span>
                      </button>

                      {hasPrescription && (
                        <button
                          type="button"
                          className="btn btn-outline-primary btn-sm"
                          disabled={downloadingId === rec._id}
                          onClick={() => handleDownload(rec._id)}
                        >
                          <Download size={14} />
                          <span>
                            {downloadingId === rec._id ? 'Downloading...' : 'Download Prescription'}
                          </span>
                        </button>
                      )}

                      {rec.followUp?.required && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleBookFollowUp(rec)}
                        >
                          <CalendarPlus size={14} />
                          <span>Book Follow-Up</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {pages > 1 && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <span style={{ fontSize: '0.8125rem', color: 'var(--slate-600)' }}>
                  Page {page} of {pages}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page >= pages}
                  onClick={() => setPage((p) => Math.min(pages, p + 1))}
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
