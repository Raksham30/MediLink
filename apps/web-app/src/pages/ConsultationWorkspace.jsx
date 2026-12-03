import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import {
  getConsultationByAppointment,
  saveConsultationDraft,
  completeConsultation,
  amendConsultation,
  downloadPrescriptionPdf,
} from '../utils/consultationApi';
import {
  ArrowLeft,
  Save,
  CheckCircle,
  AlertCircle,
  User,
  Building2,
  Stethoscope,
  Calendar,
  Plus,
  Trash2,
  Pill,
  FlaskConical,
  HeartPulse,
  CalendarPlus,
  Loader2,
  Download,
  Edit3,
  Clock,
  X,
} from 'lucide-react';

const FREQUENCY_OPTIONS = [
  'Once daily',
  'Twice daily',
  'Three times daily',
  'Four times daily',
  'As needed',
  'Custom',
];

const MEAL_TIMING_OPTIONS = [
  'Before food',
  'After food',
  'With food',
  'Not applicable',
  'Custom',
];

const emptyMedicine = () => ({
  medicineName: '',
  strength: '',
  dosage: '',
  frequency: 'Twice daily',
  route: 'Oral',
  duration: '',
  mealTiming: 'After food',
  instructions: '',
});

const emptyTest = () => ({
  testName: '',
  instructions: '',
  notes: '',
});

function buildFormState(c) {
  return {
    symptoms: c.symptoms || '',
    diagnosis: c.diagnosis || '',
    diagnosisStatus: c.diagnosisStatus || 'PENDING',
    vitals: {
      temperature: c.vitals?.temperature ?? '',
      temperatureUnit: c.vitals?.temperatureUnit || 'F',
      bloodPressureSystolic: c.vitals?.bloodPressureSystolic ?? '',
      bloodPressureDiastolic: c.vitals?.bloodPressureDiastolic ?? '',
      heartRate: c.vitals?.heartRate ?? '',
      oxygenSaturation: c.vitals?.oxygenSaturation ?? '',
      weight: c.vitals?.weight ?? '',
      height: c.vitals?.height ?? '',
    },
    noMedicationPrescribed: Boolean(c.noMedicationPrescribed),
    prescriptions: Array.isArray(c.prescriptions) ? c.prescriptions : [],
    recommendedTests: Array.isArray(c.recommendedTests) ? c.recommendedTests : [],
    medicalAdvice: c.medicalAdvice || '',
    followUp: {
      required: Boolean(c.followUp?.required),
      revisitDate: c.followUp?.revisitDate || '',
      timezone: c.followUp?.timezone || 'Asia/Kolkata',
      reason: c.followUp?.reason || '',
      instructions: c.followUp?.instructions || '',
    },
  };
}

export default function ConsultationWorkspace() {
  const { appointmentId } = useParams();
  const navigate = useNavigate();
  const { user, accessToken, refreshAccessToken } = useAuth();

  const [consultation, setConsultation] = useState(null);
  const [form, setForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState(null);

  const [completing, setCompleting] = useState(false);
  const [showCompleteDialog, setShowCompleteDialog] = useState(false);
  const [validationErrors, setValidationErrors] = useState([]);
  const [statusBanner, setStatusBanner] = useState(null);

  // Amendment modal state (for COMPLETED records)
  const [showAmendModal, setShowAmendModal] = useState(false);
  const [amendReason, setAmendReason] = useState('');
  const [amending, setAmending] = useState(false);

  const versionRef = useRef(1);
  const autosaveTimerRef = useRef(null);
  const authCtx = { accessToken, refreshAccessToken };

  const loadConsultation = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const data = await getConsultationByAppointment(appointmentId, authCtx);
      setConsultation(data);
      setForm(buildFormState(data));
      versionRef.current = data.version || 1;
      setLastSavedAt(data.updatedAt ? new Date(data.updatedAt) : null);
      setHasUnsavedChanges(false);
    } catch (err) {
      setLoadError(err.message);
    } finally {
      setLoading(false);
    }
  }, [appointmentId, accessToken]);

  useEffect(() => {
    if (appointmentId && accessToken) {
      loadConsultation();
    }
  }, [appointmentId, accessToken, loadConsultation]);

  const isReadOnly = consultation?.status === 'COMPLETED' || consultation?.status === 'FINALIZING';

  const performSaveDraft = useCallback(
    async (currentForm, { manual = false } = {}) => {
      if (!consultation?._id || isReadOnly) return null;

      try {
        setSaving(true);
        setSaveError(null);
        const updated = await saveConsultationDraft(
          consultation._id,
          { ...currentForm, version: versionRef.current },
          authCtx
        );
        versionRef.current = updated.version;
        setConsultation(updated);
        setLastSavedAt(new Date(updated.updatedAt || Date.now()));
        setHasUnsavedChanges(false);
        if (manual) {
          setStatusBanner({ type: 'success', text: 'Consultation draft saved.' });
        }
        return updated;
      } catch (err) {
        setSaveError(err.message);
        if (err.code === 'VERSION_CONFLICT') {
          setStatusBanner({
            type: 'error',
            text: 'Draft version conflict detected. Please reload the latest draft.',
          });
        }
        return null;
      } finally {
        setSaving(false);
      }
    },
    [consultation?._id, isReadOnly, accessToken, refreshAccessToken]
  );

  // Debounced 3-second autosave when editing DRAFT
  useEffect(() => {
    if (!form || !hasUnsavedChanges || isReadOnly) return;

    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
    }

    autosaveTimerRef.current = setTimeout(() => {
      performSaveDraft(form, { manual: false });
    }, 3000);

    return () => {
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
      }
    };
  }, [form, hasUnsavedChanges, isReadOnly, performSaveDraft]);

  const updateForm = (updater) => {
    if (isReadOnly && !showAmendModal) return;
    setForm((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : { ...prev, ...updater };
      return next;
    });
    setHasUnsavedChanges(true);
    setValidationErrors([]);
  };

  // Validate form locally before opening Complete Consultation confirmation dialog
  const handleOpenCompleteDialog = () => {
    const errs = [];
    if (!form.symptoms || !form.symptoms.trim()) {
      errs.push('Symptoms and chief complaints are required before completion.');
    }

    if (!form.noMedicationPrescribed && form.prescriptions.length > 0) {
      form.prescriptions.forEach((m, i) => {
        if (!m.medicineName?.trim() || !m.dosage?.trim() || !m.frequency?.trim() || !m.duration?.trim()) {
          errs.push(
            `Medicine #${i + 1} requires medicine name, dosage, frequency, and duration.`
          );
        }
      });
    }

    if (form.followUp.required) {
      if (!form.followUp.revisitDate) {
        errs.push('Revisit date is required when follow-up visit is enabled.');
      } else {
        const todayStr = new Date().toISOString().split('T')[0];
        if (form.followUp.revisitDate < todayStr) {
          errs.push('Follow-up revisit date cannot be in the past.');
        }
      }
    }

    if (errs.length > 0) {
      setValidationErrors(errs);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setValidationErrors([]);
    setShowCompleteDialog(true);
  };

  const handleConfirmComplete = async () => {
    if (completing) return;
    setCompleting(true);
    setStatusBanner(null);

    try {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
      const res = await completeConsultation(consultation._id, form, authCtx);
      setConsultation(res.data);
      setForm(buildFormState(res.data));
      versionRef.current = res.data.version;
      setHasUnsavedChanges(false);
      setShowCompleteDialog(false);
      setStatusBanner({
        type: res.pendingSync ? 'warning' : 'success',
        text: res.message,
      });
    } catch (err) {
      setStatusBanner({ type: 'error', text: err.message });
      setShowCompleteDialog(false);
    } finally {
      setCompleting(false);
    }
  };

  const handleConfirmAmendment = async (e) => {
    e.preventDefault();
    if (!amendReason.trim() || amendReason.trim().length < 5) {
      setStatusBanner({
        type: 'error',
        text: 'Please provide an amendment reason of at least 5 characters.',
      });
      return;
    }
    try {
      setAmending(true);
      const updated = await amendConsultation(
        consultation._id,
        { reason: amendReason.trim(), ...form },
        authCtx
      );
      setConsultation(updated);
      setForm(buildFormState(updated));
      versionRef.current = updated.version;
      setHasUnsavedChanges(false);
      setShowAmendModal(false);
      setAmendReason('');
      setStatusBanner({
        type: 'success',
        text: `Record amended successfully (now v${updated.version}).`,
      });
    } catch (err) {
      setStatusBanner({ type: 'error', text: err.message });
    } finally {
      setAmending(false);
    }
  };

  const tomorrowDateStr = new Date(Date.now() + 86400000).toISOString().split('T')[0];

  if (loading) {
    return (
      <div className="app-layout">
        <Navbar />
        <main className="main-content">
          <div className="card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--slate-500)' }}>
            <Loader2 size={28} className="spin" style={{ margin: '0 auto 0.75rem' }} />
            <div>Loading consultation workspace...</div>
          </div>
        </main>
      </div>
    );
  }

  if (loadError || !consultation || !form) {
    return (
      <div className="app-layout">
        <Navbar />
        <main className="main-content" style={{ maxWidth: '680px' }}>
          <div className="alert alert-error">
            <AlertCircle size={18} />
            <div>{loadError || 'Unable to load consultation record.'}</div>
          </div>
          <Link to="/doctor" className="btn btn-secondary">
            <ArrowLeft size={16} />
            <span>Back to Appointments</span>
          </Link>
        </main>
      </div>
    );
  }

  const snap = consultation.appointmentSnapshot || {};
  const formEditable = !isReadOnly || showAmendModal;

  return (
    <div className="app-layout">
      <Navbar />

      {/* Sticky Consultation Action Header */}
      <div
        style={{
          position: 'sticky',
          top: '61px',
          zIndex: 30,
          backgroundColor: '#ffffff',
          borderBottom: '1px solid var(--slate-200)',
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        <div
          style={{
            maxWidth: '1320px',
            margin: '0 auto',
            padding: '0.875rem 1.5rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.875rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => navigate('/doctor')}
            >
              <ArrowLeft size={15} />
              <span>Back to Appointments</span>
            </button>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h1 style={{ fontSize: '1.125rem', fontWeight: 800, color: 'var(--slate-900)', margin: 0 }}>
                  Clinical Consultation Workspace
                </h1>
                <span
                  className={`badge ${
                    consultation.status === 'COMPLETED'
                      ? 'status-confirmed'
                      : consultation.status === 'FINALIZING'
                      ? 'status-pending'
                      : 'status-pending'
                  }`}
                >
                  {consultation.status} (v{consultation.version})
                </span>
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--slate-500)', display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.15rem' }}>
                <span>Appointment: <code className="code-chip" style={{ fontSize: '0.7rem' }}>{consultation.appointmentId}</code></span>
                {lastSavedAt && (
                  <span>• Last saved {lastSavedAt.toLocaleTimeString()}</span>
                )}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', flexWrap: 'wrap' }}>
            {!isReadOnly && (
              <>
                <span style={{ fontSize: '0.75rem', color: saveError ? 'var(--danger-600)' : hasUnsavedChanges ? 'var(--warning-700)' : 'var(--primary-700)', fontWeight: 600 }}>
                  {saving
                    ? 'Saving draft...'
                    : saveError
                    ? 'Save failed'
                    : hasUnsavedChanges
                    ? 'Unsaved changes'
                    : 'All changes saved'}
                </span>

                {saveError && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => performSaveDraft(form, { manual: true })}
                    disabled={saving}
                  >
                    Retry Save
                  </button>
                )}

                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => performSaveDraft(form, { manual: true })}
                  disabled={saving || completing}
                >
                  <Save size={15} />
                  <span>{saving ? 'Saving...' : 'Save Draft'}</span>
                </button>

                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleOpenCompleteDialog}
                  disabled={saving || completing}
                >
                  <CheckCircle size={15} />
                  <span>{completing ? 'Completing...' : 'Complete Consultation'}</span>
                </button>
              </>
            )}

            {consultation.status === 'COMPLETED' && (
              <>
                <button
                  type="button"
                  className="btn btn-outline-primary btn-sm"
                  onClick={() => downloadPrescriptionPdf(consultation._id, authCtx)}
                >
                  <Download size={15} />
                  <span>Download Prescription PDF</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setShowAmendModal(true)}
                >
                  <Edit3 size={15} />
                  <span>Amend Record</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <main className="main-content" style={{ maxWidth: '1320px' }}>
        {statusBanner && (
          <div
            className={`alert ${
              statusBanner.type === 'error'
                ? 'alert-error'
                : statusBanner.type === 'warning'
                ? 'alert-warning'
                : 'alert-success'
            }`}
            style={{ justifyContent: 'space-between', alignItems: 'center' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <AlertCircle size={18} />
              <span>{statusBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}
            >
              <X size={16} />
            </button>
          </div>
        )}

        {validationErrors.length > 0 && (
          <div className="alert alert-error" style={{ flexDirection: 'column', gap: '0.35rem' }}>
            <strong>Please resolve the following before completing the consultation:</strong>
            <ul style={{ margin: '0.25rem 0 0 1.25rem' }}>
              {validationErrors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Two-column desktop layout */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: '1.5rem',
            alignItems: 'start',
          }}
        >
          {/* Left Sidebar: Patient & Appointment Info */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', maxWidth: '380px', width: '100%' }}>
            <div className="card">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', paddingBottom: '0.75rem', marginBottom: '1rem', borderBottom: '1px solid var(--slate-200)' }}>
                <div className="stat-icon-wrapper" style={{ width: '34px', height: '34px' }}>
                  <User size={18} />
                </div>
                <h2 style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>Patient Information</h2>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', fontSize: '0.875rem' }}>
                <div>
                  <span style={{ fontSize: '0.7rem', color: 'var(--slate-500)', fontWeight: 700, textTransform: 'uppercase' }}>Patient Name</span>
                  <div style={{ fontWeight: 700, color: 'var(--slate-900)' }}>{snap.patientName || 'Not Provided'}</div>
                </div>
                <div>
                  <span style={{ fontSize: '0.7rem', color: 'var(--slate-500)', fontWeight: 700, textTransform: 'uppercase' }}>Patient ID</span>
                  <div><span className="code-chip">{consultation.patientId}</span></div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  <div>
                    <span style={{ fontSize: '0.7rem', color: 'var(--slate-500)', fontWeight: 700, textTransform: 'uppercase' }}>Age / DOB</span>
                    <div style={{ color: 'var(--slate-600)' }}>Not Provided</div>
                  </div>
                  <div>
                    <span style={{ fontSize: '0.7rem', color: 'var(--slate-500)', fontWeight: 700, textTransform: 'uppercase' }}>Gender</span>
                    <div style={{ color: 'var(--slate-600)' }}>Not Provided</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="card">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', paddingBottom: '0.75rem', marginBottom: '1rem', borderBottom: '1px solid var(--slate-200)' }}>
                <div className="stat-icon-wrapper" style={{ width: '34px', height: '34px', backgroundColor: 'var(--info-50)', color: 'var(--info-700)' }}>
                  <Calendar size={18} />
                </div>
                <h2 style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>Appointment Details</h2>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', fontSize: '0.875rem' }}>
                <div>
                  <span style={{ fontSize: '0.7rem', color: 'var(--slate-500)', fontWeight: 700, textTransform: 'uppercase' }}>Hospital</span>
                  <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Building2 size={14} style={{ color: 'var(--primary-600)' }} />
                    <span>{snap.hospitalName || consultation.hospitalId}</span>
                  </div>
                </div>
                <div>
                  <span style={{ fontSize: '0.7rem', color: 'var(--slate-500)', fontWeight: 700, textTransform: 'uppercase' }}>Assigned Doctor</span>
                  <div style={{ fontWeight: 600 }}>Dr. {snap.doctorName || user?.name}</div>
                </div>
                <div>
                  <span style={{ fontSize: '0.7rem', color: 'var(--slate-500)', fontWeight: 700, textTransform: 'uppercase' }}>Medical Category</span>
                  <div><span className="badge department">{snap.categoryName || consultation.categoryId || 'General Medicine'}</span></div>
                </div>
                <div>
                  <span style={{ fontSize: '0.7rem', color: 'var(--slate-500)', fontWeight: 700, textTransform: 'uppercase' }}>Scheduled Date &amp; Time</span>
                  <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Clock size={14} style={{ color: 'var(--slate-500)' }} />
                    <span>
                      {snap.appointmentStartAt
                        ? new Date(snap.appointmentStartAt).toLocaleString('en-US', { timeZone: 'UTC' })
                        : 'N/A'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {consultation.amendments && consultation.amendments.length > 0 && (
              <div className="card">
                <h3 style={{ fontSize: '0.9375rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                  Amendment History ({consultation.amendments.length})
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.8125rem' }}>
                  {consultation.amendments.map((a, idx) => (
                    <div key={idx} style={{ padding: '0.5rem', backgroundColor: 'var(--slate-50)', borderRadius: '6px', border: '1px solid var(--slate-200)' }}>
                      <div style={{ fontWeight: 600 }}>Prior v{a.version} • {new Date(a.amendedAt).toLocaleString()}</div>
                      <div style={{ color: 'var(--slate-600)' }}>Reason: {a.reason}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Main Clinical Form */}
          <div style={{ gridColumn: 'span 2', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {/* Section A: Symptoms */}
            <div className="card">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.875rem' }}>
                <Stethoscope size={18} style={{ color: 'var(--primary-600)' }} />
                <h2 style={{ fontSize: '1.0625rem', fontWeight: 700, margin: 0 }}>
                  A. Symptoms &amp; Chief Complaints <span style={{ color: 'var(--danger-600)' }}>*</span>
                </h2>
              </div>
              <textarea
                className="form-input"
                rows={4}
                disabled={!formEditable}
                value={form.symptoms}
                onChange={(e) => updateForm({ symptoms: e.target.value })}
                placeholder="Record symptoms reported by the patient, duration, chief complaints, and relevant observations..."
              />
            </div>

            {/* Section B: Diagnosis & Clinical Assessment */}
            <div className="card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.875rem' }}>
                <h2 style={{ fontSize: '1.0625rem', fontWeight: 700, margin: 0 }}>
                  B. Diagnosis &amp; Clinical Assessment
                </h2>
                <select
                  className="form-select"
                  style={{ width: 'auto', fontSize: '0.8125rem', padding: '0.375rem 0.75rem' }}
                  disabled={!formEditable}
                  value={form.diagnosisStatus}
                  onChange={(e) => updateForm({ diagnosisStatus: e.target.value })}
                >
                  <option value="PENDING">Diagnosis Pending / Not Established</option>
                  <option value="PROVISIONAL">Provisional Diagnosis</option>
                  <option value="CONFIRMED">Confirmed Diagnosis</option>
                </select>
              </div>
              <textarea
                className="form-input"
                rows={4}
                disabled={!formEditable}
                value={form.diagnosis}
                onChange={(e) => updateForm({ diagnosis: e.target.value })}
                placeholder="Enter provisional or confirmed diagnosis, clinical assessment, and observations (leave blank if pending investigation)..."
              />
            </div>

            {/* Section C: Vital Signs (Optional) */}
            <div className="card">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.875rem' }}>
                <HeartPulse size={18} style={{ color: 'var(--primary-600)' }} />
                <h2 style={{ fontSize: '1.0625rem', fontWeight: 700, margin: 0 }}>
                  C. Vital Signs <span style={{ fontSize: '0.8125rem', fontWeight: 400, color: 'var(--slate-500)' }}>(Optional)</span>
                </h2>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.875rem' }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.75rem' }}>
                    Temperature (°{form.vitals.temperatureUnit})
                  </label>
                  <div style={{ display: 'flex', gap: '0.35rem' }}>
                    <input
                      type="number"
                      step="0.1"
                      className="form-input"
                      disabled={!formEditable}
                      value={form.vitals.temperature}
                      onChange={(e) =>
                        updateForm((p) => ({ ...p, vitals: { ...p.vitals, temperature: e.target.value } }))
                      }
                      placeholder={form.vitals.temperatureUnit === 'F' ? '98.6' : '37.0'}
                    />
                    <select
                      className="form-select"
                      style={{ width: '64px', padding: '0.35rem' }}
                      disabled={!formEditable}
                      value={form.vitals.temperatureUnit}
                      onChange={(e) =>
                        updateForm((p) => ({ ...p, vitals: { ...p.vitals, temperatureUnit: e.target.value } }))
                      }
                    >
                      <option value="F">°F</option>
                      <option value="C">°C</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="form-label" style={{ fontSize: '0.75rem' }}>BP Systolic (mmHg)</label>
                  <input
                    type="number"
                    className="form-input"
                    disabled={!formEditable}
                    value={form.vitals.bloodPressureSystolic}
                    onChange={(e) =>
                      updateForm((p) => ({ ...p, vitals: { ...p.vitals, bloodPressureSystolic: e.target.value } }))
                    }
                    placeholder="120"
                  />
                </div>

                <div>
                  <label className="form-label" style={{ fontSize: '0.75rem' }}>BP Diastolic (mmHg)</label>
                  <input
                    type="number"
                    className="form-input"
                    disabled={!formEditable}
                    value={form.vitals.bloodPressureDiastolic}
                    onChange={(e) =>
                      updateForm((p) => ({ ...p, vitals: { ...p.vitals, bloodPressureDiastolic: e.target.value } }))
                    }
                    placeholder="80"
                  />
                </div>

                <div>
                  <label className="form-label" style={{ fontSize: '0.75rem' }}>Heart Rate (bpm)</label>
                  <input
                    type="number"
                    className="form-input"
                    disabled={!formEditable}
                    value={form.vitals.heartRate}
                    onChange={(e) =>
                      updateForm((p) => ({ ...p, vitals: { ...p.vitals, heartRate: e.target.value } }))
                    }
                    placeholder="72"
                  />
                </div>

                <div>
                  <label className="form-label" style={{ fontSize: '0.75rem' }}>SpO2 (%)</label>
                  <input
                    type="number"
                    className="form-input"
                    disabled={!formEditable}
                    value={form.vitals.oxygenSaturation}
                    onChange={(e) =>
                      updateForm((p) => ({ ...p, vitals: { ...p.vitals, oxygenSaturation: e.target.value } }))
                    }
                    placeholder="98"
                  />
                </div>

                <div>
                  <label className="form-label" style={{ fontSize: '0.75rem' }}>Weight (kg)</label>
                  <input
                    type="number"
                    step="0.1"
                    className="form-input"
                    disabled={!formEditable}
                    value={form.vitals.weight}
                    onChange={(e) =>
                      updateForm((p) => ({ ...p, vitals: { ...p.vitals, weight: e.target.value } }))
                    }
                    placeholder="70"
                  />
                </div>

                <div>
                  <label className="form-label" style={{ fontSize: '0.75rem' }}>Height (cm)</label>
                  <input
                    type="number"
                    step="0.1"
                    className="form-input"
                    disabled={!formEditable}
                    value={form.vitals.height}
                    onChange={(e) =>
                      updateForm((p) => ({ ...p, vitals: { ...p.vitals, height: e.target.value } }))
                    }
                    placeholder="172"
                  />
                </div>
              </div>
            </div>

            {/* Section D: Recommended Medical Tests */}
            <div className="card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.875rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <FlaskConical size={18} style={{ color: 'var(--primary-600)' }} />
                  <h2 style={{ fontSize: '1.0625rem', fontWeight: 700, margin: 0 }}>
                    D. Recommended Medical Tests
                  </h2>
                </div>
                {formEditable && (
                  <button
                    type="button"
                    className="btn btn-outline-primary btn-sm"
                    onClick={() =>
                      updateForm((p) => ({
                        ...p,
                        recommendedTests: [...p.recommendedTests, emptyTest()],
                      }))
                    }
                  >
                    <Plus size={14} />
                    <span>Add Test</span>
                  </button>
                )}
              </div>

              {form.recommendedTests.length === 0 ? (
                <p style={{ fontSize: '0.875rem', color: 'var(--slate-500)', margin: 0 }}>
                  No medical tests recommended. Click "Add Test" if investigations are needed.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {form.recommendedTests.map((t, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                        gap: '0.625rem',
                        padding: '0.875rem',
                        backgroundColor: 'var(--slate-50)',
                        border: '1px solid var(--slate-200)',
                        borderRadius: 'var(--radius-md)',
                        alignItems: 'end',
                      }}
                    >
                      <div>
                        <label className="form-label" style={{ fontSize: '0.75rem' }}>Test Name</label>
                        <input
                          type="text"
                          className="form-input"
                          disabled={!formEditable}
                          value={t.testName}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateForm((p) => ({
                              ...p,
                              recommendedTests: p.recommendedTests.map((row, i) =>
                                i === idx ? { ...row, testName: val } : row
                              ),
                            }));
                          }}
                          placeholder="e.g. Blood test, X-ray"
                        />
                      </div>
                      <div>
                        <label className="form-label" style={{ fontSize: '0.75rem' }}>Instructions</label>
                        <input
                          type="text"
                          className="form-input"
                          disabled={!formEditable}
                          value={t.instructions}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateForm((p) => ({
                              ...p,
                              recommendedTests: p.recommendedTests.map((row, i) =>
                                i === idx ? { ...row, instructions: val } : row
                              ),
                            }));
                          }}
                          placeholder="e.g. Fasting 8 hours"
                        />
                      </div>
                      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'end' }}>
                        <div style={{ flex: 1 }}>
                          <label className="form-label" style={{ fontSize: '0.75rem' }}>Notes</label>
                          <input
                            type="text"
                            className="form-input"
                            disabled={!formEditable}
                            value={t.notes}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateForm((p) => ({
                                ...p,
                                recommendedTests: p.recommendedTests.map((row, i) =>
                                  i === idx ? { ...row, notes: val } : row
                                ),
                              }));
                            }}
                            placeholder="Optional notes"
                          />
                        </div>
                        {formEditable && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() =>
                              updateForm((p) => ({
                                ...p,
                                recommendedTests: p.recommendedTests.filter((_, i) => i !== idx),
                              }))
                            }
                            title="Remove test"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Section E: Digital Prescription Builder */}
            <div className="card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.875rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Pill size={18} style={{ color: 'var(--primary-600)' }} />
                  <h2 style={{ fontSize: '1.0625rem', fontWeight: 700, margin: 0 }}>
                    E. Digital Prescription Builder
                  </h2>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.875rem', fontWeight: 600, cursor: formEditable ? 'pointer' : 'default' }}>
                    <input
                      type="checkbox"
                      disabled={!formEditable}
                      checked={form.noMedicationPrescribed}
                      onChange={(e) =>
                        updateForm({
                          noMedicationPrescribed: e.target.checked,
                        })
                      }
                    />
                    <span>No Medication Prescribed</span>
                  </label>

                  {formEditable && !form.noMedicationPrescribed && (
                    <button
                      type="button"
                      className="btn btn-outline-primary btn-sm"
                      onClick={() =>
                        updateForm((p) => ({
                          ...p,
                          prescriptions: [...p.prescriptions, emptyMedicine()],
                        }))
                      }
                    >
                      <Plus size={14} />
                      <span>Add Medicine</span>
                    </button>
                  )}
                </div>
              </div>

              {form.noMedicationPrescribed ? (
                <div className="alert alert-info" style={{ margin: 0 }}>
                  <span>Marked as <strong>No Medication Prescribed</strong> for this consultation.</span>
                </div>
              ) : form.prescriptions.length === 0 ? (
                <p style={{ fontSize: '0.875rem', color: 'var(--slate-500)', margin: 0 }}>
                  No medicines added yet. Click "Add Medicine" or select "No Medication Prescribed".
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
                  {form.prescriptions.map((med, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: '1rem',
                        backgroundColor: 'var(--slate-50)',
                        border: '1px solid var(--slate-200)',
                        borderRadius: 'var(--radius-md)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.75rem',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong style={{ fontSize: '0.875rem', color: 'var(--slate-800)' }}>
                          Medicine #{idx + 1}
                        </strong>
                        {formEditable && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() =>
                              updateForm((p) => ({
                                ...p,
                                prescriptions: p.prescriptions.filter((_, i) => i !== idx),
                              }))
                            }
                          >
                            <Trash2 size={14} />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.625rem' }}>
                        <div>
                          <label className="form-label" style={{ fontSize: '0.75rem' }}>Medicine Name *</label>
                          <input
                            type="text"
                            className="form-input"
                            disabled={!formEditable}
                            value={med.medicineName}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateForm((p) => ({
                                ...p,
                                prescriptions: p.prescriptions.map((m, i) =>
                                  i === idx ? { ...m, medicineName: val } : m
                                ),
                              }));
                            }}
                            placeholder="e.g. Paracetamol"
                          />
                        </div>
                        <div>
                          <label className="form-label" style={{ fontSize: '0.75rem' }}>Strength</label>
                          <input
                            type="text"
                            className="form-input"
                            disabled={!formEditable}
                            value={med.strength}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateForm((p) => ({
                                ...p,
                                prescriptions: p.prescriptions.map((m, i) =>
                                  i === idx ? { ...m, strength: val } : m
                                ),
                              }));
                            }}
                            placeholder="e.g. 500 mg"
                          />
                        </div>
                        <div>
                          <label className="form-label" style={{ fontSize: '0.75rem' }}>Dosage *</label>
                          <input
                            type="text"
                            className="form-input"
                            disabled={!formEditable}
                            value={med.dosage}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateForm((p) => ({
                                ...p,
                                prescriptions: p.prescriptions.map((m, i) =>
                                  i === idx ? { ...m, dosage: val } : m
                                ),
                              }));
                            }}
                            placeholder="e.g. 1 tablet"
                          />
                        </div>
                        <div>
                          <label className="form-label" style={{ fontSize: '0.75rem' }}>Frequency *</label>
                          <select
                            className="form-select"
                            disabled={!formEditable}
                            value={FREQUENCY_OPTIONS.includes(med.frequency) ? med.frequency : 'Custom'}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateForm((p) => ({
                                ...p,
                                prescriptions: p.prescriptions.map((m, i) =>
                                  i === idx ? { ...m, frequency: val === 'Custom' ? '' : val } : m
                                ),
                              }));
                            }}
                          >
                            {FREQUENCY_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>
                          {!FREQUENCY_OPTIONS.slice(0, -1).includes(med.frequency) && (
                            <input
                              type="text"
                              className="form-input"
                              style={{ marginTop: '0.35rem' }}
                              disabled={!formEditable}
                              value={med.frequency}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateForm((p) => ({
                                  ...p,
                                  prescriptions: p.prescriptions.map((m, i) =>
                                    i === idx ? { ...m, frequency: val } : m
                                  ),
                                }));
                              }}
                              placeholder="Custom frequency"
                            />
                          )}
                        </div>
                        <div>
                          <label className="form-label" style={{ fontSize: '0.75rem' }}>Route</label>
                          <input
                            type="text"
                            className="form-input"
                            disabled={!formEditable}
                            value={med.route}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateForm((p) => ({
                                ...p,
                                prescriptions: p.prescriptions.map((m, i) =>
                                  i === idx ? { ...m, route: val } : m
                                ),
                              }));
                            }}
                            placeholder="Oral"
                          />
                        </div>
                        <div>
                          <label className="form-label" style={{ fontSize: '0.75rem' }}>Duration *</label>
                          <input
                            type="text"
                            className="form-input"
                            disabled={!formEditable}
                            value={med.duration}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateForm((p) => ({
                                ...p,
                                prescriptions: p.prescriptions.map((m, i) =>
                                  i === idx ? { ...m, duration: val } : m
                                ),
                              }));
                            }}
                            placeholder="e.g. 5 days"
                          />
                        </div>
                        <div>
                          <label className="form-label" style={{ fontSize: '0.75rem' }}>Meal Timing</label>
                          <select
                            className="form-select"
                            disabled={!formEditable}
                            value={MEAL_TIMING_OPTIONS.includes(med.mealTiming) ? med.mealTiming : 'Custom'}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateForm((p) => ({
                                ...p,
                                prescriptions: p.prescriptions.map((m, i) =>
                                  i === idx ? { ...m, mealTiming: val === 'Custom' ? '' : val } : m
                                ),
                              }));
                            }}
                          >
                            {MEAL_TIMING_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="form-label" style={{ fontSize: '0.75rem' }}>Additional Instructions</label>
                          <input
                            type="text"
                            className="form-input"
                            disabled={!formEditable}
                            value={med.instructions}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateForm((p) => ({
                                ...p,
                                prescriptions: p.prescriptions.map((m, i) =>
                                  i === idx ? { ...m, instructions: val } : m
                                ),
                              }));
                            }}
                            placeholder="Optional notes"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Section F: Medical Advice */}
            <div className="card">
              <h2 style={{ fontSize: '1.0625rem', fontWeight: 700, marginBottom: '0.875rem' }}>
                F. Medical Advice &amp; Care Instructions
              </h2>
              <textarea
                className="form-input"
                rows={3}
                disabled={!formEditable}
                value={form.medicalAdvice}
                onChange={(e) => updateForm({ medicalAdvice: e.target.value })}
                placeholder="Precautions, lifestyle recommendations, dietary instructions, and general care advice..."
              />
            </div>

            {/* Section G: Follow-Up & Revisit Scheduling */}
            <div className="card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.875rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <CalendarPlus size={18} style={{ color: 'var(--primary-600)' }} />
                  <h2 style={{ fontSize: '1.0625rem', fontWeight: 700, margin: 0 }}>
                    G. Follow-Up &amp; Revisit Recommendation
                  </h2>
                </div>

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.875rem', cursor: formEditable ? 'pointer' : 'default' }}>
                  <input
                    type="checkbox"
                    disabled={!formEditable}
                    checked={form.followUp.required}
                    onChange={(e) =>
                      updateForm((p) => ({
                        ...p,
                        followUp: {
                          ...p.followUp,
                          required: e.target.checked,
                          revisitDate: e.target.checked ? p.followUp.revisitDate : '',
                        },
                      }))
                    }
                  />
                  <span>Follow-up visit required</span>
                </label>
              </div>

              {form.followUp.required ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
                  <div className="alert alert-info" style={{ margin: 0 }}>
                    <span>A reminder will be sent to the patient on the selected revisit date.</span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.875rem' }}>
                    <div>
                      <label className="form-label" style={{ fontSize: '0.8125rem' }}>
                        Revisit Date <span style={{ color: 'var(--danger-600)' }}>*</span>
                      </label>
                      <input
                        type="date"
                        className="form-input"
                        min={tomorrowDateStr}
                        disabled={!formEditable}
                        value={form.followUp.revisitDate}
                        onChange={(e) =>
                          updateForm((p) => ({
                            ...p,
                            followUp: { ...p.followUp, revisitDate: e.target.value },
                          }))
                        }
                      />
                    </div>
                    <div>
                      <label className="form-label" style={{ fontSize: '0.8125rem' }}>Follow-Up Reason</label>
                      <input
                        type="text"
                        className="form-input"
                        disabled={!formEditable}
                        value={form.followUp.reason}
                        onChange={(e) =>
                          updateForm((p) => ({
                            ...p,
                            followUp: { ...p.followUp, reason: e.target.value },
                          }))
                        }
                        placeholder="e.g. Review test results"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="form-label" style={{ fontSize: '0.8125rem' }}>Additional Follow-Up Instructions</label>
                    <textarea
                      className="form-input"
                      rows={2}
                      disabled={!formEditable}
                      value={form.followUp.instructions}
                      onChange={(e) =>
                        updateForm((p) => ({
                          ...p,
                          followUp: { ...p.followUp, instructions: e.target.value },
                        }))
                      }
                      placeholder="Any preparation or notes for the follow-up visit..."
                    />
                  </div>
                </div>
              ) : (
                <p style={{ fontSize: '0.875rem', color: 'var(--slate-500)', margin: 0 }}>
                  Enable "Follow-up visit required" to recommend a revisit date and schedule an in-app patient reminder.
                </p>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Complete Consultation Confirmation Dialog */}
      {showCompleteDialog && (
        <div className="modal-overlay" onClick={() => !completing && setShowCompleteDialog(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <h3 className="modal-title">Complete Consultation</h3>
              <button
                type="button"
                onClick={() => !completing && setShowCompleteDialog(false)}
                className="btn btn-secondary btn-sm"
                style={{ border: 'none', background: 'transparent' }}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <p style={{ color: 'var(--slate-700)', fontSize: '0.9375rem' }}>
                Are you sure you want to finalize and publish this consultation record for{' '}
                <strong>{snap.patientName || 'this patient'}</strong>?
              </p>
              <ul style={{ margin: '0.75rem 0 0 1.25rem', fontSize: '0.8125rem', color: 'var(--slate-600)' }}>
                <li>The appointment status will transition to <strong>COMPLETED</strong>.</li>
                <li>The consultation record and prescription PDF will be published to the patient.</li>
                {form.followUp.required && form.followUp.revisitDate && (
                  <li>An in-app follow-up reminder will be scheduled for <strong>{form.followUp.revisitDate}</strong>.</li>
                )}
              </ul>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={completing}
                onClick={() => setShowCompleteDialog(false)}
              >
                Review Draft
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={completing}
                onClick={handleConfirmComplete}
              >
                {completing ? 'Finalizing...' : 'Confirm & Publish Record'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Controlled Amendment Modal */}
      {showAmendModal && (
        <div className="modal-overlay" onClick={() => !amending && setShowAmendModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '540px' }}>
            <div className="modal-header">
              <h3 className="modal-title">Amend Completed Consultation</h3>
              <button
                type="button"
                onClick={() => !amending && setShowAmendModal(false)}
                className="btn btn-secondary btn-sm"
                style={{ border: 'none', background: 'transparent' }}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleConfirmAmendment}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <p style={{ fontSize: '0.875rem', color: 'var(--slate-600)', margin: 0 }}>
                  Completed medical records preserve prior versions. Provide a reason for this correction and update any clinical fields below.
                </p>
                <div>
                  <label className="form-label">Amendment Reason *</label>
                  <input
                    type="text"
                    required
                    className="form-input"
                    value={amendReason}
                    onChange={(e) => setAmendReason(e.target.value)}
                    placeholder="e.g. Updated dosage clarification after lab confirmation"
                  />
                </div>
                <div>
                  <label className="form-label">Diagnosis</label>
                  <textarea
                    className="form-input"
                    rows={2}
                    value={form.diagnosis}
                    onChange={(e) => setForm((p) => ({ ...p, diagnosis: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="form-label">Medical Advice</label>
                  <textarea
                    className="form-input"
                    rows={2}
                    value={form.medicalAdvice}
                    onChange={(e) => setForm((p) => ({ ...p, medicalAdvice: e.target.value }))}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={amending}
                  onClick={() => setShowAmendModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={amending}>
                  {amending ? 'Saving Amendment...' : 'Save Amendment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
