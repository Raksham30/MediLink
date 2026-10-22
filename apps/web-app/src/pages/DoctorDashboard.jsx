import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import CancellationModal from '../components/CancellationModal';
import {
  Building2,
  Calendar,
  Clock,
  User,
  MapPin,
  Stethoscope,
  AlertCircle,
  CheckCircle,
  RefreshCw,
  X,
} from 'lucide-react';

const HOSPITAL_API_URL = import.meta.env.VITE_HOSPITAL_API_URL || 'http://localhost:5002';
const APPOINTMENT_API_URL = import.meta.env.VITE_APPOINTMENT_API_URL || 'http://localhost:5003';

export default function DoctorDashboard() {
  const { user, accessToken } = useAuth();

  const [hospital, setHospital] = useState(null);
  const [appointments, setAppointments] = useState([]);
  const [loadingHospital, setLoadingHospital] = useState(true);
  const [loadingAppointments, setLoadingAppointments] = useState(true);
  const [hospitalError, setHospitalError] = useState(null);
  const [appointmentsError, setAppointmentsError] = useState(null);

  // Cancellation state
  const [cancellingAppointment, setCancellingAppointment] = useState(null);
  const [cancellationSuccess, setCancellationSuccess] = useState(null);

  const fetchHospital = async () => {
    try {
      setLoadingHospital(true);
      setHospitalError(null);
      const res = await fetch(`${HOSPITAL_API_URL}/api/hospitals/by-doctor/${user.id}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'No hospital assigned');
      }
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
      if (!res.ok) {
        throw new Error(data.message || 'Failed to load appointments');
      }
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

  const handleCancellationSuccess = (_cancelledAppt) => {
    setCancellationSuccess('Appointment successfully cancelled. The time slot has been released for patient rebooking.');
    fetchAppointments();
  };

  return (
    <div className="app-layout">
      <Navbar />

      <main className="main-content">
        <div className="page-header">
          <div>
            <h1 className="page-title">Doctor Portal</h1>
            <p className="page-subtitle">
              Welcome, Dr. {user?.name}. Manage your hospital assignment and clinical schedule.
            </p>
          </div>
        </div>

        {/* Assigned Hospital Information */}
        <div className="card" style={{ marginBottom: '1.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', marginBottom: '1rem' }}>
            <div className="stat-icon-wrapper" style={{ width: '38px', height: '38px' }}>
              <Building2 size={20} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--slate-900)' }}>
                Affiliated Hospital
              </h2>
              <p style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>
                Your current clinical facility assignment
              </p>
            </div>
          </div>

          {loadingHospital ? (
            <p style={{ color: 'var(--slate-500)' }}>Loading hospital affiliation...</p>
          ) : hospitalError ? (
            <div className="alert alert-warning" style={{ margin: 0 }}>
              <AlertCircle size={18} style={{ flexShrink: 0 }} />
              <div>
                <strong>Assignment Status:</strong> {hospitalError}
              </div>
            </div>
          ) : hospital ? (
            <div style={{
              backgroundColor: 'var(--slate-50)',
              border: '1px solid var(--slate-200)',
              borderRadius: 'var(--radius-md)',
              padding: '1.25rem',
            }}>
              <h3 style={{ fontSize: '1.125rem', fontWeight: 700, color: 'var(--primary-800)', marginBottom: '0.375rem' }}>
                {hospital.name}
              </h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--slate-600)', fontSize: '0.875rem', marginBottom: '0.75rem' }}>
                <MapPin size={15} style={{ flexShrink: 0 }} />
                <span>{hospital.address || 'Address not specified'}</span>
              </div>

              {hospital.departments && hospital.departments.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem' }}>
                  {hospital.departments.map((dept) => (
                    <span key={dept} className="badge department">
                      {dept}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p style={{ color: 'var(--slate-500)', margin: 0 }}>No hospital assigned.</p>
          )}
        </div>

        {/* Doctor's Appointments Schedule */}
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
              <div className="stat-icon-wrapper" style={{ width: '38px', height: '38px', backgroundColor: 'var(--info-50)', color: 'var(--info-700)' }}>
                <Calendar size={20} />
              </div>
              <div>
                <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--slate-900)' }}>
                  Upcoming Patient Appointments
                </h2>
                <p style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>
                  Scheduled consultations and medical visits
                </p>
              </div>
            </div>
            {appointments.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={fetchAppointments}
                style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}
              >
                <RefreshCw size={14} /> Refresh
              </button>
            )}
          </div>

          {cancellationSuccess && (
            <div
              className="alert alert-success"
              style={{
                marginBottom: '1rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <CheckCircle size={18} style={{ color: 'var(--success-600)', flexShrink: 0 }} />
                <span>{cancellationSuccess}</span>
              </div>
              <button
                type="button"
                onClick={() => setCancellationSuccess(null)}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--success-700)',
                  display: 'flex',
                  alignItems: 'center',
                  padding: '0.25rem',
                }}
                aria-label="Dismiss message"
              >
                <X size={16} />
              </button>
            </div>
          )}

          {loadingAppointments ? (
            <p style={{ color: 'var(--slate-500)' }}>Loading appointments schedule...</p>
          ) : appointmentsError ? (
            <div className="alert alert-error" style={{ margin: 0 }}>
              <AlertCircle size={18} style={{ flexShrink: 0 }} />
              <div>Failed to load appointments: {appointmentsError}</div>
            </div>
          ) : appointments.length === 0 ? (
            <div className="placeholder-box" style={{ minHeight: '180px' }}>
              <div className="placeholder-icon">
                <Calendar size={24} />
              </div>
              <div className="placeholder-title">No Appointments Booked Yet</div>
              <p className="placeholder-text">
                When patients schedule appointments with you at {hospital?.name || 'your hospital'}, they will appear in this list.
              </p>
            </div>
          ) : (
            <div className="table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date &amp; Time</th>
                    <th>Patient</th>
                    <th>Reason / Details</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {appointments.map((appt) => (
                    <tr key={appt._id}>
                      <td style={{ fontWeight: 600 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                          <Clock size={15} style={{ color: 'var(--slate-400)' }} />
                          <span>{new Date(appt.date).toLocaleString()}</span>
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, color: 'var(--slate-800)' }}>
                          {appt.patientName || 'Patient'}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--slate-400)' }}>
                          ID: <span className="code-chip" style={{ fontSize: '0.7rem' }}>{appt.patientId}</span>
                        </div>
                      </td>
                      <td>
                        {appt.issueDescription ? (
                          <div style={{ fontSize: '0.8125rem', color: 'var(--slate-700)' }}>
                            {appt.issueDescription}
                          </div>
                        ) : (
                          <span style={{ fontSize: '0.75rem', color: 'var(--slate-400)' }}>—</span>
                        )}
                      </td>
                      <td>
                        <div>
                          <span className={`badge status-${appt.status?.toLowerCase()}`}>
                            {appt.status}
                          </span>
                          {appt.status === 'cancelled' && appt.cancellationReason && (
                            <div
                              style={{
                                fontSize: '0.75rem',
                                color: 'var(--danger-700)',
                                marginTop: '0.35rem',
                                maxWidth: '240px',
                                lineHeight: 1.3,
                              }}
                              title={appt.cancellationReason}
                            >
                              <strong style={{ fontWeight: 600 }}>Reason:</strong> {appt.cancellationReason}
                            </div>
                          )}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {appt.status === 'scheduled' ? (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            style={{
                              padding: '0.25rem 0.625rem',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                            }}
                            onClick={() => setCancellingAppointment(appt)}
                          >
                            Cancel
                          </button>
                        ) : (
                          <span style={{ fontSize: '0.75rem', color: 'var(--slate-400)' }}>
                            —
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>

      {/* Appointment Cancellation Modal */}
      {cancellingAppointment && (
        <CancellationModal
          isOpen={!!cancellingAppointment}
          onClose={() => setCancellingAppointment(null)}
          appointment={cancellingAppointment}
          onSuccess={handleCancellationSuccess}
          role="doctor"
          user={user}
          token={accessToken}
        />
      )}
    </div>
  );
}
