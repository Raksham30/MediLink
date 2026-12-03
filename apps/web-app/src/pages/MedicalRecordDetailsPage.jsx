import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import {
  getMyMedicalRecordById,
  downloadPrescriptionPdf,
} from '../utils/consultationApi';
import {
  ArrowLeft,
  Download,
  CalendarPlus,
  AlertCircle,
  FileText,
  Building2,
  Stethoscope,
  User,
  Pill,
  FlaskConical,
  HeartPulse,
  Loader2,
} from 'lucide-react';

export default function MedicalRecordDetailsPage() {
  const { consultationId } = useParams();
  const navigate = useNavigate();
  const { accessToken, refreshAccessToken } = useAuth();

  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [downloading, setDownloading] = useState(false);

  const authCtx = { accessToken, refreshAccessToken };

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        setError(null);
        const data = await getMyMedicalRecordById(consultationId, authCtx);
        setRecord(data);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    if (consultationId && accessToken) {
      load();
    }
  }, [consultationId, accessToken]);

  const handleDownload = async () => {
    if (!record) return;
    try {
      setDownloading(true);
      await downloadPrescriptionPdf(record._id, authCtx);
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading(false);
    }
  };

  const handleBookFollowUp = () => {
    if (!record) return;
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

  if (loading) {
    return (
      <div className="app-layout">
        <Navbar />
        <main className="main-content">
          <div className="card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--slate-500)' }}>
            <Loader2 size={28} className="spin" style={{ margin: '0 auto 0.75rem' }} />
            <div>Loading medical record...</div>
          </div>
        </main>
      </div>
    );
  }

  if (error || !record) {
    return (
      <div className="app-layout">
        <Navbar />
        <main className="main-content" style={{ maxWidth: '720px' }}>
          <div className="alert alert-error">
            <AlertCircle size={18} />
            <div>{error || 'Medical record not found.'}</div>
          </div>
          <Link to="/patient/medical-records" className="btn btn-secondary">
            <ArrowLeft size={16} />
            <span>Back to Medical Records</span>
          </Link>
        </main>
      </div>
    );
  }

  const snap = record.appointmentSnapshot || {};
  const vitals = record.vitals || {};
  const hasVitals =
    vitals.temperature != null ||
    vitals.bloodPressureSystolic != null ||
    vitals.bloodPressureDiastolic != null ||
    vitals.heartRate != null ||
    vitals.oxygenSaturation != null ||
    vitals.weight != null ||
    vitals.height != null;

  const hasPrescription =
    !record.noMedicationPrescribed && (record.prescriptions || []).length > 0;

  return (
    <div className="app-layout">
      <Navbar />

      <main className="main-content" style={{ maxWidth: '1040px' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
            marginBottom: '1.5rem',
          }}
        >
          <Link to="/patient/medical-records" className="btn btn-secondary btn-sm">
            <ArrowLeft size={15} />
            <span>Back to Medical Records</span>
          </Link>

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {hasPrescription && (
              <button
                type="button"
                className="btn btn-outline-primary btn-sm"
                disabled={downloading}
                onClick={handleDownload}
              >
                <Download size={15} />
                <span>{downloading ? 'Generating PDF...' : 'Download Prescription'}</span>
              </button>
            )}

            {record.followUp?.required && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleBookFollowUp}
              >
                <CalendarPlus size={15} />
                <span>Book Follow-Up</span>
              </button>
            )}
          </div>
        </div>

        {/* Clinical Report Header Card */}
        <div className="card" style={{ marginBottom: '1.5rem', borderTop: '4px solid var(--primary-600)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', marginBottom: '1rem' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.35rem' }}>
                <FileText size={20} style={{ color: 'var(--primary-600)' }} />
                <h1 style={{ fontSize: '1.375rem', fontWeight: 800, margin: 0 }}>
                  Consultation Medical Record
                </h1>
                <span className="badge status-confirmed">Published v{record.version}</span>
              </div>
              <div style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>
                Consultation ID: <code className="code-chip">{record._id}</code> • Published{' '}
                {record.publishedAt ? new Date(record.publishedAt).toLocaleString() : 'N/A'}
              </div>
            </div>
          </div>

          {record.amendments && record.amendments.length > 0 && (
            <div className="alert alert-info" style={{ marginBottom: '1rem' }}>
              <div>
                <strong>Record Amended (v{record.version}):</strong> This clinical record was updated on{' '}
                {new Date(record.amendments[record.amendments.length - 1].amendedAt).toLocaleString()}.
                Reason: {record.amendments[record.amendments.length - 1].reason}
              </div>
            </div>
          )}

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '1rem',
              backgroundColor: 'var(--slate-50)',
              padding: '1rem',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--slate-200)',
              fontSize: '0.875rem',
            }}
          >
            <div>
              <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--slate-500)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                <User size={12} /> Patient
              </div>
              <div style={{ fontWeight: 700, marginTop: '0.2rem' }}>{snap.patientName || 'Not Provided'}</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--slate-500)' }}>ID: {record.patientId}</div>
            </div>

            <div>
              <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--slate-500)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                <Stethoscope size={12} /> Doctor
              </div>
              <div style={{ fontWeight: 700, marginTop: '0.2rem' }}>{snap.doctorName || record.doctorId}</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--primary-700)', fontWeight: 600 }}>
                {snap.doctorSpecialization || snap.categoryName || 'General Medicine'}
              </div>
            </div>

            <div>
              <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--slate-500)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                <Building2 size={12} /> Hospital
              </div>
              <div style={{ fontWeight: 700, marginTop: '0.2rem' }}>{snap.hospitalName || record.hospitalId}</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--slate-500)' }}>
                {record.completedAt ? new Date(record.completedAt).toLocaleString() : 'N/A'}
              </div>
            </div>
          </div>
        </div>

        {/* Clinical Details */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div className="card">
            <h2 style={{ fontSize: '1.0625rem', fontWeight: 700, marginBottom: '0.5rem' }}>
              Symptoms &amp; Chief Complaints
            </h2>
            <p style={{ margin: 0, color: 'var(--slate-700)', whiteSpace: 'pre-wrap' }}>
              {record.symptoms || 'No symptoms recorded.'}
            </p>
          </div>

          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
              <h2 style={{ fontSize: '1.0625rem', fontWeight: 700, margin: 0 }}>
                Diagnosis &amp; Clinical Assessment
              </h2>
              <span className="badge department">{record.diagnosisStatus || 'PENDING'}</span>
            </div>
            <p style={{ margin: 0, color: 'var(--slate-700)', whiteSpace: 'pre-wrap' }}>
              {record.diagnosis?.trim() ? record.diagnosis : 'No diagnosis recorded.'}
            </p>
          </div>

          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
              <HeartPulse size={18} style={{ color: 'var(--primary-600)' }} />
              <h2 style={{ fontSize: '1.0625rem', fontWeight: 700, margin: 0 }}>Vital Signs</h2>
            </div>
            {!hasVitals ? (
              <p style={{ margin: 0, color: 'var(--slate-500)' }}>No vital signs recorded during this consultation.</p>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.75rem', fontSize: '0.875rem' }}>
                {vitals.temperature != null && (
                  <div><strong>Temp:</strong> {vitals.temperature} °{vitals.temperatureUnit || 'F'}</div>
                )}
                {(vitals.bloodPressureSystolic != null || vitals.bloodPressureDiastolic != null) && (
                  <div><strong>BP:</strong> {vitals.bloodPressureSystolic ?? '—'}/{vitals.bloodPressureDiastolic ?? '—'} mmHg</div>
                )}
                {vitals.heartRate != null && <div><strong>Heart Rate:</strong> {vitals.heartRate} bpm</div>}
                {vitals.oxygenSaturation != null && <div><strong>SpO2:</strong> {vitals.oxygenSaturation}%</div>}
                {vitals.weight != null && <div><strong>Weight:</strong> {vitals.weight} kg</div>}
                {vitals.height != null && <div><strong>Height:</strong> {vitals.height} cm</div>}
              </div>
            )}
          </div>

          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
              <Pill size={18} style={{ color: 'var(--primary-600)' }} />
              <h2 style={{ fontSize: '1.0625rem', fontWeight: 700, margin: 0 }}>Prescribed Medications</h2>
            </div>
            {!hasPrescription ? (
              <p style={{ margin: 0, color: 'var(--slate-500)' }}>No medication prescribed.</p>
            ) : (
              <div className="table-container">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Medicine</th>
                      <th>Strength</th>
                      <th>Dosage</th>
                      <th>Frequency &amp; Route</th>
                      <th>Duration</th>
                      <th>Meal Timing &amp; Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {record.prescriptions.map((m, idx) => (
                      <tr key={idx}>
                        <td style={{ fontWeight: 700 }}>{m.medicineName}</td>
                        <td>{m.strength || '—'}</td>
                        <td>{m.dosage}</td>
                        <td>{m.frequency} ({m.route || 'Oral'})</td>
                        <td>{m.duration}</td>
                        <td>{[m.mealTiming, m.instructions].filter(Boolean).join(' • ') || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
              <FlaskConical size={18} style={{ color: 'var(--primary-600)' }} />
              <h2 style={{ fontSize: '1.0625rem', fontWeight: 700, margin: 0 }}>Recommended Medical Tests</h2>
            </div>
            {!record.recommendedTests || record.recommendedTests.length === 0 ? (
              <p style={{ margin: 0, color: 'var(--slate-500)' }}>No medical tests recommended.</p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                {record.recommendedTests.map((t, idx) => (
                  <li key={idx}>
                    <strong>{t.testName}</strong>
                    {t.instructions ? ` — ${t.instructions}` : ''}
                    {t.notes ? ` (${t.notes})` : ''}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card">
            <h2 style={{ fontSize: '1.0625rem', fontWeight: 700, marginBottom: '0.5rem' }}>Medical Advice</h2>
            <p style={{ margin: 0, color: 'var(--slate-700)', whiteSpace: 'pre-wrap' }}>
              {record.medicalAdvice?.trim() ? record.medicalAdvice : 'No additional medical advice recorded.'}
            </p>
          </div>

          <div className="card">
            <h2 style={{ fontSize: '1.0625rem', fontWeight: 700, marginBottom: '0.5rem' }}>
              Follow-Up Recommendation
            </h2>
            {record.followUp?.required ? (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                <div>
                  <div style={{ fontWeight: 700, color: 'var(--primary-700)' }}>
                    Recommended Revisit Date: {record.followUp.revisitDate} ({record.followUp.timezone || 'Asia/Kolkata'})
                  </div>
                  {record.followUp.reason && (
                    <div style={{ fontSize: '0.875rem', color: 'var(--slate-700)', marginTop: '0.25rem' }}>
                      <strong>Reason:</strong> {record.followUp.reason}
                    </div>
                  )}
                  {record.followUp.instructions && (
                    <div style={{ fontSize: '0.875rem', color: 'var(--slate-600)', marginTop: '0.2rem' }}>
                      <strong>Instructions:</strong> {record.followUp.instructions}
                    </div>
                  )}
                </div>

                <button type="button" className="btn btn-primary btn-sm" onClick={handleBookFollowUp}>
                  <CalendarPlus size={15} />
                  <span>Book Follow-Up</span>
                </button>
              </div>
            ) : (
              <p style={{ margin: 0, color: 'var(--slate-500)' }}>No follow-up visit recommended.</p>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
