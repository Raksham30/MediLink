import React, { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import { DoctorReviewsSection } from '../components/DoctorReviews';
import CancellationModal from '../components/CancellationModal';
import {
  checkInAppointment,
  markAppointmentNoShow,
  downloadPrescriptionPdf,
} from '../utils/consultationApi';
import {
  Building2,
  Calendar,
  Clock,
  MapPin,
  Stethoscope,
  AlertCircle,
  CheckCircle,
  RefreshCw,
  X,
  Search,
  Play,
  FileText,
  Download,
  UserX,
  Eye,
  Loader2,
  Activity,
} from 'lucide-react';

const HOSPITAL_API_URL = import.meta.env.VITE_HOSPITAL_API_URL || 'http://localhost:5002';
const APPOINTMENT_API_URL = import.meta.env.VITE_APPOINTMENT_API_URL || 'http://localhost:5003';

const GRACE_MINUTES = 60;
const SLOT_DURATION_MS = 30 * 60 * 1000;

function formatUtcDate(dateVal) {
  const d = new Date(dateVal);
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function formatSlotWindow(dateVal) {
  const start = new Date(dateVal);
  const end = new Date(start.getTime() + SLOT_DURATION_MS);
  const opts = { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'UTC' };
  return `${start.toLocaleTimeString('en-US', opts)} – ${end.toLocaleTimeString('en-US', opts)}`;
}

function getTodayUtcDateStr() {
  return new Date().toISOString().split('T')[0];
}

export default function DoctorDashboard() {
  const { user, accessToken, refreshAccessToken } = useAuth();
  const navigate = useNavigate();

  const [hospital, setHospital] = useState(null);
  const [appointments, setAppointments] = useState([]);
  const [activeTab, setActiveTab] = useState('today'); // 'today' | 'upcoming' | 'in_progress' | 'completed' | 'cancelled' | 'no_show' | 'all'
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [hospitalFilter, setHospitalFilter] = useState('');

  const [loadingHospital, setLoadingHospital] = useState(true);
  const [loadingAppointments, setLoadingAppointments] = useState(true);
  const [hospitalError, setHospitalError] = useState(null);
  const [appointmentsError, setAppointmentsError] = useState(null);

  const [actionBusyId, setActionBusyId] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [actionSuccess, setActionSuccess] = useState(null);

  const [cancellingAppointment, setCancellingAppointment] = useState(null);
  const [detailAppointment, setDetailAppointment] = useState(null);
  const [noShowConfirmAppt, setNoShowConfirmAppt] = useState(null);

  const authCtx = { accessToken, refreshAccessToken };

  const fetchHospital = async () => {
    try {
      setLoadingHospital(true);
      setHospitalError(null);
      const res = await fetch(`${HOSPITAL_API_URL}/api/hospitals/by-doctor/${user.id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'No hospital assigned');
      setHospital(data.data);
    } catch (err) {
      setHospitalError(err.message);
    } finally {
      setLoadingHospital(false);
    }
  };

  const fetchAppointments = async () => {
    try {
      setLoadingAppointments(true);
      setAppointmentsError(null);
      const res = await fetch(`${APPOINTMENT_API_URL}/api/appointments/doctor/${user.id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to load appointments');
      setAppointments(data.data || []);
    } catch (err) {
      setAppointmentsError(err.message);
    } finally {
      setLoadingAppointments(false);
    }
  };

  useEffect(() => {
    if (user?.id) {
      fetchHospital();
      fetchAppointments();
    }
  }, [user?.id]);

  const doctorProfile = useMemo(() => {
    if (!hospital?.doctors) return null;
    return hospital.doctors.find((d) => String(d.doctorId) === String(user?.id)) || null;
  }, [hospital, user?.id]);

  const hospitalIdsInAppointments = useMemo(() => {
    return Array.from(new Set(appointments.map((a) => a.hospitalId).filter(Boolean)));
  }, [appointments]);

  const nowMs = Date.now();
  const todayStr = getTodayUtcDateStr();

  const stats = useMemo(() => {
    let todayCount = 0;
    let upcomingCount = 0;
    let inProgressCount = 0;
    let completedCount = 0;
    let cancelledCount = 0;

    appointments.forEach((a) => {
      const apptDateStr = new Date(a.date).toISOString().split('T')[0];
      if (apptDateStr === todayStr && a.status !== 'cancelled') todayCount += 1;
      if (a.status === 'scheduled' && new Date(a.date).getTime() >= nowMs) upcomingCount += 1;
      if (a.status === 'in_progress') inProgressCount += 1;
      if (a.status === 'completed') completedCount += 1;
      if (a.status === 'cancelled') cancelledCount += 1;
    });

    return {
      todayCount,
      upcomingCount,
      inProgressCount,
      completedCount,
      cancelledCount,
    };
  }, [appointments, todayStr, nowMs]);

  const getEligibility = (appt) => {
    const startMs = new Date(appt.date).getTime();
    const endMs = startMs + SLOT_DURATION_MS;
    const graceEndMs = endMs + GRACE_MINUTES * 60 * 1000;
    const isPaidOrFree = appt.amount === 0 || !appt.amount || appt.paymentStatus === 'paid';

    const canStart =
      appt.status === 'scheduled' &&
      isPaidOrFree &&
      nowMs >= startMs &&
      nowMs <= graceEndMs;

    const isFuture = appt.status === 'scheduled' && nowMs < startMs;
    const isMissed = appt.status === 'scheduled' && nowMs > graceEndMs;
    const canMarkNoShow = appt.status === 'scheduled' && nowMs >= startMs;

    return { canStart, isFuture, isMissed, canMarkNoShow, isPaidOrFree };
  };

  const filteredAppointments = useMemo(() => {
    return appointments
      .filter((a) => {
        const apptDateStr = new Date(a.date).toISOString().split('T')[0];
        if (activeTab === 'today') {
          if (apptDateStr !== todayStr) return false;
        } else if (activeTab === 'upcoming') {
          if (!(a.status === 'scheduled' && new Date(a.date).getTime() >= nowMs)) return false;
        } else if (activeTab === 'in_progress') {
          if (a.status !== 'in_progress') return false;
        } else if (activeTab === 'completed') {
          if (a.status !== 'completed') return false;
        } else if (activeTab === 'cancelled') {
          if (a.status !== 'cancelled') return false;
        } else if (activeTab === 'no_show') {
          if (a.status !== 'no_show') return false;
        }

        if (statusFilter && a.status !== statusFilter) return false;
        if (dateFilter && apptDateStr !== dateFilter) return false;
        if (hospitalFilter && a.hospitalId !== hospitalFilter) return false;

        if (searchQuery.trim()) {
          const q = searchQuery.trim().toLowerCase();
          const nameMatch = (a.patientName || '').toLowerCase().includes(q);
          const idMatch = (a._id || '').toLowerCase().includes(q);
          const patIdMatch = (a.patientId || '').toLowerCase().includes(q);
          if (!nameMatch && !idMatch && !patIdMatch) return false;
        }

        return true;
      })
      .sort((a, b) => new Date(a.date) - new Date(b.date));
  }, [
    appointments,
    activeTab,
    todayStr,
    nowMs,
    statusFilter,
    dateFilter,
    hospitalFilter,
    searchQuery,
  ]);

  const handleStartOrResumeConsultation = async (appt) => {
    setActionError(null);
    setActionSuccess(null);

    if (appt.status === 'in_progress' && appt.consultationId) {
      navigate(`/doctor/appointments/${appt._id}/consultation`);
      return;
    }

    try {
      setActionBusyId(appt._id);
      await checkInAppointment(appt._id, authCtx);
      navigate(`/doctor/appointments/${appt._id}/consultation`);
    } catch (err) {
      setActionError(err.message);
    } finally {
      setActionBusyId(null);
    }
  };

  const handleConfirmNoShow = async () => {
    if (!noShowConfirmAppt) return;
    setActionError(null);
    setActionSuccess(null);

    try {
      setActionBusyId(noShowConfirmAppt._id);
      await markAppointmentNoShow(noShowConfirmAppt._id, authCtx);
      setActionSuccess(
        `Appointment for ${noShowConfirmAppt.patientName || 'patient'} marked as No Show.`
      );
      setNoShowConfirmAppt(null);
      await fetchAppointments();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setActionBusyId(null);
    }
  };

  const handleDownloadPdf = async (appt) => {
    if (!appt.consultationId) return;
    setActionError(null);
    try {
      setActionBusyId(appt._id);
      await downloadPrescriptionPdf(appt.consultationId, authCtx);
    } catch (err) {
      setActionError(err.message);
    } finally {
      setActionBusyId(null);
    }
  };

  const tabs = [
    { id: 'today', label: 'Today', count: stats.todayCount },
    { id: 'upcoming', label: 'Upcoming', count: stats.upcomingCount },
    { id: 'in_progress', label: 'In Progress', count: stats.inProgressCount },
    { id: 'completed', label: 'Completed', count: stats.completedCount },
    { id: 'cancelled', label: 'Cancelled', count: stats.cancelledCount },
    {
      id: 'no_show',
      label: 'No Show',
      count: appointments.filter((a) => a.status === 'no_show').length,
    },
    { id: 'all', label: 'All', count: appointments.length },
  ];

  const todayFormatted = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  return (
    <div className="app-layout">
      <Navbar />

      <main className="main-content" style={{ maxWidth: '1320px' }}>
        {/* Dashboard Header */}
        <div className="page-header" style={{ marginBottom: '1.5rem' }}>
          <div>
            <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--primary-700)', marginBottom: '0.25rem' }}>
              {todayFormatted}
            </div>
            <h1 className="page-title">Appointment Management</h1>
            <p className="page-subtitle">
              Dr. {user?.name}
              {doctorProfile?.specialization ? ` • ${doctorProfile.specialization}` : ''}
              {hospital?.name ? ` • ${hospital.name}` : ''}
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            {!loadingHospital && hospital && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  backgroundColor: '#ffffff',
                  border: '1px solid var(--slate-200)',
                  padding: '0.5rem 0.875rem',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '0.8125rem',
                  color: 'var(--slate-700)',
                }}
              >
                <Building2 size={16} style={{ color: 'var(--primary-600)' }} />
                <span style={{ fontWeight: 600 }}>{hospital.name}</span>
                {hospital.address && (
                  <span style={{ color: 'var(--slate-400)', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                    <MapPin size={12} /> {hospital.address}
                  </span>
                )}
              </div>
            )}

            <button
              type="button"
              className="btn btn-secondary"
              onClick={fetchAppointments}
              disabled={loadingAppointments}
            >
              <RefreshCw size={15} className={loadingAppointments ? 'spin' : ''} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {hospitalError && (
          <div className="alert alert-warning" style={{ marginBottom: '1.25rem' }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <div>
              <strong>Hospital Affiliation:</strong> {hospitalError}
            </div>
          </div>
        )}

        {/* Summary Cards */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '1rem',
            marginBottom: '1.75rem',
          }}
        >
          <div className="stat-card">
            <div className="stat-info">
              <span className="stat-value">{loadingAppointments ? '—' : stats.todayCount}</span>
              <span className="stat-label">Today's Appointments</span>
            </div>
            <div className="stat-icon-wrapper">
              <Calendar size={22} />
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-info">
              <span className="stat-value">{loadingAppointments ? '—' : stats.upcomingCount}</span>
              <span className="stat-label">Upcoming Confirmed</span>
            </div>
            <div className="stat-icon-wrapper" style={{ backgroundColor: 'var(--info-50)', color: 'var(--info-700)' }}>
              <Clock size={22} />
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-info">
              <span className="stat-value">{loadingAppointments ? '—' : stats.inProgressCount}</span>
              <span className="stat-label">In Progress</span>
            </div>
            <div className="stat-icon-wrapper" style={{ backgroundColor: 'var(--warning-50)', color: 'var(--warning-700)' }}>
              <Activity size={22} />
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-info">
              <span className="stat-value">{loadingAppointments ? '—' : stats.completedCount}</span>
              <span className="stat-label">Completed</span>
            </div>
            <div className="stat-icon-wrapper" style={{ backgroundColor: 'var(--primary-50)', color: 'var(--primary-700)' }}>
              <CheckCircle size={22} />
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-info">
              <span className="stat-value">{loadingAppointments ? '—' : stats.cancelledCount}</span>
              <span className="stat-label">Cancelled</span>
            </div>
            <div className="stat-icon-wrapper" style={{ backgroundColor: 'var(--danger-50)', color: 'var(--danger-600)' }}>
              <X size={22} />
            </div>
          </div>
        </div>

        {/* Action Feedback Banners */}
        {actionSuccess && (
          <div className="alert alert-success" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <CheckCircle size={18} />
              <span>{actionSuccess}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionSuccess(null)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}
            >
              <X size={16} />
            </button>
          </div>
        )}

        {actionError && (
          <div className="alert alert-error" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <AlertCircle size={18} />
              <span>{actionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError(null)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}
            >
              <X size={16} />
            </button>
          </div>
        )}

        {/* Main Appointment Workspace Card */}
        <div className="card">
          {/* Navigation Tabs */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '0.5rem',
              borderBottom: '1px solid var(--slate-200)',
              paddingBottom: '0.875rem',
              marginBottom: '1.25rem',
            }}
          >
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  style={{
                    background: isActive ? 'var(--primary-50)' : 'transparent',
                    color: isActive ? 'var(--primary-800)' : 'var(--slate-600)',
                    border: isActive ? '1px solid var(--primary-200)' : '1px solid transparent',
                    borderRadius: 'var(--radius-sm)',
                    padding: '0.45rem 0.85rem',
                    fontSize: '0.8125rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                  }}
                >
                  <span>{tab.label}</span>
                  <span
                    style={{
                      background: isActive ? 'var(--primary-200)' : 'var(--slate-100)',
                      color: isActive ? 'var(--primary-900)' : 'var(--slate-600)',
                      fontSize: '0.7rem',
                      padding: '0.1rem 0.45rem',
                      borderRadius: '999px',
                    }}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search & Filters Bar */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '0.75rem',
              marginBottom: '1.25rem',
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
                placeholder="Search patient name or ID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <input
              type="date"
              className="form-input"
              style={{ fontSize: '0.875rem' }}
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="Filter by appointment date"
            />

            <select
              className="form-select"
              style={{ fontSize: '0.875rem' }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
            >
              <option value="">All Statuses</option>
              <option value="scheduled">Confirmed / Scheduled</option>
              <option value="in_progress">In Progress</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
              <option value="no_show">No Show</option>
            </select>

            {hospitalIdsInAppointments.length > 1 && (
              <select
                className="form-select"
                style={{ fontSize: '0.875rem' }}
                value={hospitalFilter}
                onChange={(e) => setHospitalFilter(e.target.value)}
                aria-label="Filter by hospital"
              >
                <option value="">All Hospitals</option>
                {hospitalIdsInAppointments.map((hId) => (
                  <option key={hId} value={hId}>
                    {hospital && hospital._id === hId ? hospital.name : hId}
                  </option>
                ))}
              </select>
            )}

            {(searchQuery || dateFilter || statusFilter || hospitalFilter) && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setSearchQuery('');
                  setDateFilter('');
                  setStatusFilter('');
                  setHospitalFilter('');
                }}
              >
                Clear Filters
              </button>
            )}
          </div>

          {/* Appointment List */}
          {loadingAppointments ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  style={{
                    height: '72px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--slate-100)',
                  }}
                />
              ))}
            </div>
          ) : appointmentsError ? (
            <div className="alert alert-error" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <AlertCircle size={18} />
                <span>Failed to load appointments: {appointmentsError}</span>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={fetchAppointments}>
                Retry
              </button>
            </div>
          ) : filteredAppointments.length === 0 ? (
            <div className="placeholder-box" style={{ minHeight: '180px' }}>
              <div className="placeholder-icon">
                <Calendar size={24} />
              </div>
              <div className="placeholder-title">No Appointments Found</div>
              <p className="placeholder-text">
                No appointments match the selected tab and filter criteria.
              </p>
            </div>
          ) : (
            <div className="table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Patient &amp; Reference</th>
                    <th>Date &amp; Time Slot</th>
                    <th>Hospital &amp; Details</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAppointments.map((appt) => {
                    const { canStart, isFuture, canMarkNoShow } = getEligibility(appt);
                    const isBusy = actionBusyId === appt._id;

                    return (
                      <tr key={appt._id}>
                        <td>
                          <div style={{ fontWeight: 700, color: 'var(--slate-900)' }}>
                            {appt.patientName || 'Patient'}
                          </div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--slate-500)', marginTop: '0.15rem' }}>
                            Appt: <span className="code-chip" style={{ fontSize: '0.7rem' }}>{appt._id.slice(-8)}</span>
                          </div>
                        </td>

                        <td>
                          <div style={{ fontWeight: 600, color: 'var(--slate-800)' }}>
                            {formatUtcDate(appt.date)}
                          </div>
                          <div style={{ fontSize: '0.8125rem', color: 'var(--primary-700)', fontWeight: 600 }}>
                            {formatSlotWindow(appt.date)}
                          </div>
                        </td>

                        <td>
                          <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--slate-700)' }}>
                            {hospital && hospital._id === appt.hospitalId
                              ? hospital.name
                              : appt.hospitalId}
                          </div>
                          {appt.issueDescription && (
                            <div
                              style={{
                                fontSize: '0.75rem',
                                color: 'var(--slate-500)',
                                maxWidth: '240px',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={appt.issueDescription}
                            >
                              {appt.issueDescription}
                            </div>
                          )}
                        </td>

                        <td>
                          <span
                            className={`badge ${
                              appt.status === 'completed'
                                ? 'status-completed'
                                : appt.status === 'in_progress'
                                ? 'status-pending'
                                : appt.status === 'cancelled' || appt.status === 'no_show'
                                ? 'status-cancelled'
                                : 'status-scheduled'
                            }`}
                          >
                            {appt.status === 'scheduled'
                              ? 'Confirmed'
                              : appt.status.replace('_', ' ')}
                          </span>
                          {appt.status === 'cancelled' && appt.cancellationReason && (
                            <div style={{ fontSize: '0.75rem', color: 'var(--danger-700)', marginTop: '0.25rem' }}>
                              {appt.cancellationReason}
                            </div>
                          )}
                        </td>

                        <td style={{ textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', gap: '0.4rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                            {canStart && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={isBusy}
                                onClick={() => handleStartOrResumeConsultation(appt)}
                              >
                                {isBusy ? <Loader2 size={14} className="spin" /> : <Play size={14} />}
                                <span>Start Consultation</span>
                              </button>
                            )}

                            {appt.status === 'in_progress' && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={isBusy}
                                onClick={() => handleStartOrResumeConsultation(appt)}
                              >
                                <Stethoscope size={14} />
                                <span>Resume Consultation</span>
                              </button>
                            )}

                            {appt.status === 'completed' && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-outline-primary btn-sm"
                                  onClick={() => navigate(`/doctor/appointments/${appt._id}/consultation`)}
                                >
                                  <FileText size={14} />
                                  <span>View Record</span>
                                </button>
                                {appt.consultationId && (
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    disabled={isBusy}
                                    onClick={() => handleDownloadPdf(appt)}
                                  >
                                    <Download size={14} />
                                    <span>Prescription</span>
                                  </button>
                                )}
                              </>
                            )}

                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setDetailAppointment(appt)}
                            >
                              <Eye size={14} />
                              <span>View Details</span>
                            </button>

                            {canMarkNoShow && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                disabled={isBusy}
                                onClick={() => setNoShowConfirmAppt(appt)}
                                title="Mark patient as no-show"
                              >
                                <UserX size={14} />
                                <span>No Show</span>
                              </button>
                            )}

                            {(isFuture || appt.status === 'scheduled') && (
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                disabled={isBusy}
                                onClick={() => setCancellingAppointment(appt)}
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        {user?.id && <DoctorReviewsSection doctorId={user.id} />}
      </main>

      {/* Appointment Details Modal */}
      {detailAppointment && (
        <div className="modal-overlay" onClick={() => setDetailAppointment(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '520px' }}>
            <div className="modal-header">
              <h3 className="modal-title">Appointment Details</h3>
              <button
                type="button"
                onClick={() => setDetailAppointment(null)}
                className="btn btn-secondary btn-sm"
                style={{ border: 'none', background: 'transparent' }}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--slate-500)', fontWeight: 600 }}>APPOINTMENT ID</div>
                <div className="code-chip">{detailAppointment._id}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--slate-500)', fontWeight: 600 }}>PATIENT</div>
                <div style={{ fontWeight: 700 }}>{detailAppointment.patientName || detailAppointment.patientId}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--slate-500)', fontWeight: 600 }}>DATE &amp; SLOT</div>
                <div>{formatUtcDate(detailAppointment.date)} • {formatSlotWindow(detailAppointment.date)}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--slate-500)', fontWeight: 600 }}>BOOKING NOTES</div>
                <div>{detailAppointment.issueDescription || 'Not Provided'}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--slate-500)', fontWeight: 600 }}>STATUS</div>
                <div style={{ fontWeight: 600 }}>{detailAppointment.status}</div>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setDetailAppointment(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* No-Show Confirmation Modal */}
      {noShowConfirmAppt && (
        <div className="modal-overlay" onClick={() => setNoShowConfirmAppt(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '460px' }}>
            <div className="modal-header">
              <h3 className="modal-title">Confirm No-Show</h3>
              <button
                type="button"
                onClick={() => setNoShowConfirmAppt(null)}
                className="btn btn-secondary btn-sm"
                style={{ border: 'none', background: 'transparent' }}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <p style={{ color: 'var(--slate-700)', fontSize: '0.9375rem' }}>
                Mark the appointment for <strong>{noShowConfirmAppt.patientName || 'this patient'}</strong> on{' '}
                <strong>{formatUtcDate(noShowConfirmAppt.date)}</strong> as <strong>No Show</strong>?
              </p>
              <p style={{ color: 'var(--slate-500)', fontSize: '0.8125rem', marginTop: '0.5rem' }}>
                Once marked as No Show, a consultation cannot be started for this appointment.
              </p>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setNoShowConfirmAppt(null)}
                disabled={actionBusyId === noShowConfirmAppt._id}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleConfirmNoShow}
                disabled={actionBusyId === noShowConfirmAppt._id}
              >
                {actionBusyId === noShowConfirmAppt._id ? 'Updating...' : 'Confirm No Show'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancellation Modal */}
      {cancellingAppointment && (
        <CancellationModal
          isOpen={!!cancellingAppointment}
          onClose={() => setCancellingAppointment(null)}
          appointment={cancellingAppointment}
          onSuccess={() => {
            setActionSuccess('Appointment cancelled successfully.');
            fetchAppointments();
          }}
          role="doctor"
          user={user}
          token={accessToken}
        />
      )}
    </div>
  );
}
