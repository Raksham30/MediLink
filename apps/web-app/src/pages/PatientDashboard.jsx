import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import {
  User,
  Calendar,
  HeartPulse,
  Building2,
  MapPin,
  Stethoscope,
  ArrowLeft,
  Clock,
  CheckCircle,
  AlertCircle,
} from 'lucide-react';

const HOSPITAL_API_URL = import.meta.env.VITE_HOSPITAL_API_URL || 'http://localhost:5002';
const APPOINTMENT_API_URL = import.meta.env.VITE_APPOINTMENT_API_URL || 'http://localhost:5003';

// Booking wizard steps, in order:
//   hospitals -> categories -> doctors -> booking
const STEP = {
  HOSPITALS: 'hospitals',
  CATEGORIES: 'categories',
  DOCTORS: 'doctors',
  BOOKING: 'booking',
};

export default function PatientDashboard() {
  const { user } = useAuth();

  // ── Hospital / category / doctor browsing state ─────────────
  const [step, setStep] = useState(STEP.HOSPITALS);
  const [hospitals, setHospitals] = useState([]);
  const [loadingHospitals, setLoadingHospitals] = useState(true);
  const [hospitalsError, setHospitalsError] = useState(null);

  const [selectedHospital, setSelectedHospital] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [selectedDoctor, setSelectedDoctor] = useState(null);

  // ── Booking form state ──────────────────────────────────────
  const [bookingDate, setBookingDate] = useState('');
  const [bookingTime, setBookingTime] = useState('');
  const [booking, setBooking] = useState(false);
  const [bookingError, setBookingError] = useState(null);
  const [bookingSuccess, setBookingSuccess] = useState(null);

  // ── This patient's existing appointments ────────────────────
  const [appointments, setAppointments] = useState([]);
  const [loadingAppointments, setLoadingAppointments] = useState(true);
  const [appointmentsError, setAppointmentsError] = useState(null);

  // Fetch hospitals from the real backend (patient-safe endpoint — no
  // hardcoded frontend data, and adminId is never sent to the patient).
  const fetchHospitals = async () => {
    try {
      setLoadingHospitals(true);
      setHospitalsError(null);

      const res = await fetch(`${HOSPITAL_API_URL}/api/hospitals/public`);
      let data;
      try {
        data = await res.json();
      } catch {
        throw new Error('Hospital service returned an unreadable response.');
      }

      if (!res.ok) {
        throw new Error(data.message || `Hospital service error (HTTP ${res.status})`);
      }

      setHospitals(data.data || []);
    } catch (err) {
      if (err instanceof TypeError) {
        setHospitalsError('Could not reach the Hospital service. Please check your connection or try again shortly.');
      } else {
        setHospitalsError(err.message);
      }
    } finally {
      setLoadingHospitals(false);
    }
  };

  const fetchAppointments = async () => {
    if (!user?.id) return;
    try {
      setLoadingAppointments(true);
      setAppointmentsError(null);

      const res = await fetch(`${APPOINTMENT_API_URL}/api/appointments/patient/${user.id}`);
      let data;
      try {
        data = await res.json();
      } catch {
        throw new Error('Appointment service returned an unreadable response.');
      }

      if (!res.ok) {
        throw new Error(data.message || `Appointment service error (HTTP ${res.status})`);
      }

      setAppointments(data.data || []);
    } catch (err) {
      if (err instanceof TypeError) {
        setAppointmentsError('Could not reach the Appointment service. Please check your connection or try again shortly.');
      } else {
        setAppointmentsError(err.message);
      }
    } finally {
      setLoadingAppointments(false);
    }
  };

  useEffect(() => {
    fetchHospitals();
  }, []);

  useEffect(() => {
    if (user?.id) fetchAppointments();
  }, [user?.id]);

  // ── Navigation helpers ───────────────────────────────────────
  const chooseHospital = (hospital) => {
    setSelectedHospital(hospital);
    setSelectedCategory(null);
    setSelectedDoctor(null);
    setStep(STEP.CATEGORIES);
  };

  const chooseCategory = (category) => {
    setSelectedCategory(category);
    setSelectedDoctor(null);
    setStep(STEP.DOCTORS);
  };

  const chooseDoctor = (doctor) => {
    setSelectedDoctor(doctor);
    setBookingDate('');
    setBookingTime('');
    setBookingError(null);
    setBookingSuccess(null);
    setStep(STEP.BOOKING);
  };

  const backTo = (target) => {
    setBookingError(null);
    setBookingSuccess(null);
    setStep(target);
  };

  const doctorsInCategory = (selectedHospital?.doctors || []).filter(
    (d) => (d.specialization || 'General Medicine') === selectedCategory
  );

  // ── Submit booking ───────────────────────────────────────────
  const handleBookAppointment = async (e) => {
    e.preventDefault();
    if (!bookingDate || !bookingTime) {
      setBookingError('Please choose both a date and a time.');
      return;
    }

    const isoDate = new Date(`${bookingDate}T${bookingTime}`);
    if (Number.isNaN(isoDate.getTime())) {
      setBookingError('That date/time is invalid.');
      return;
    }

    setBooking(true);
    setBookingError(null);
    setBookingSuccess(null);

    try {
      const res = await fetch(`${APPOINTMENT_API_URL}/api/appointments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientId: user.id,
          doctorId: selectedDoctor.doctorId,
          hospitalId: selectedHospital._id,
          date: isoDate.toISOString(),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || 'Failed to book appointment');
      }

      setBookingSuccess(
        `Appointment booked with ${selectedDoctor.name} (${selectedDoctor.specialization}) at ${selectedHospital.name} on ${isoDate.toLocaleString()}.`
      );
      fetchAppointments();
    } catch (err) {
      if (err instanceof TypeError) {
        setBookingError('Could not reach the Appointment service. Please try again shortly.');
      } else {
        setBookingError(err.message);
      }
    } finally {
      setBooking(false);
    }
  };

  return (
    <div className="app-layout">
      <Navbar />

      <main className="main-content">
        <div className="page-header">
          <div>
            <h1 className="page-title">Patient Portal</h1>
            <p className="page-subtitle">
              Welcome back, {user?.name}. Your personal healthcare hub.
            </p>
          </div>
        </div>

        {/* Patient Profile Card */}
        <div className="card" style={{ marginBottom: '1.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.25rem' }}>
            <div className="stat-icon-wrapper" style={{ backgroundColor: 'var(--info-50)', color: 'var(--info-700)', width: '40px', height: '40px' }}>
              <User size={22} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--slate-900)' }}>
                Account Information
              </h2>
              <p style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>
                Registered MediLink Patient Profile
              </p>
            </div>
          </div>

          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '1rem',
            backgroundColor: 'var(--slate-50)',
            padding: '1.25rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--slate-200)',
          }}>
            <div>
              <span style={{ fontSize: '0.75rem', color: 'var(--slate-500)', fontWeight: 600, textTransform: 'uppercase' }}>
                Full Name
              </span>
              <div style={{ fontWeight: 700, color: 'var(--slate-800)', marginTop: '0.2rem' }}>
                {user?.name}
              </div>
            </div>

            <div>
              <span style={{ fontSize: '0.75rem', color: 'var(--slate-500)', fontWeight: 600, textTransform: 'uppercase' }}>
                Email Address
              </span>
              <div style={{ fontWeight: 600, color: 'var(--slate-800)', marginTop: '0.2rem' }}>
                {user?.email}
              </div>
            </div>

            <div>
              <span style={{ fontSize: '0.75rem', color: 'var(--slate-500)', fontWeight: 600, textTransform: 'uppercase' }}>
                Patient ID
              </span>
              <div style={{ marginTop: '0.2rem' }}>
                <span className="code-chip">{user?.id}</span>
              </div>
            </div>
          </div>
        </div>

        {/* My Appointments */}
        <div className="card" style={{ marginBottom: '1.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.25rem' }}>
            <div className="stat-icon-wrapper" style={{ width: '40px', height: '40px' }}>
              <Calendar size={22} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--slate-900)' }}>
                My Appointments
              </h2>
              <p style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>
                Your scheduled and past visits
              </p>
            </div>
          </div>

          {loadingAppointments ? (
            <p style={{ color: 'var(--slate-500)' }}>Loading your appointments...</p>
          ) : appointmentsError ? (
            <div className="alert alert-error" style={{ margin: 0 }}>
              <AlertCircle size={18} style={{ flexShrink: 0 }} />
              <div>{appointmentsError}</div>
            </div>
          ) : appointments.length === 0 ? (
            <div className="placeholder-box" style={{ minHeight: '140px' }}>
              <div className="placeholder-icon">
                <Calendar size={24} />
              </div>
              <div className="placeholder-title">No Appointments Yet</div>
              <p className="placeholder-text">
                Book your first appointment below to see it appear here.
              </p>
            </div>
          ) : (
            <div className="table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date &amp; Time</th>
                    <th>Doctor</th>
                    <th>Status</th>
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
                        <span className="code-chip">{appt.doctorId}</span>
                      </td>
                      <td>
                        <span className={`badge status-${appt.status?.toLowerCase()}`}>
                          {appt.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Book an Appointment — Hospital -> Category -> Doctor -> Booking */}
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.25rem' }}>
            <div className="stat-icon-wrapper" style={{ width: '40px', height: '40px' }}>
              <HeartPulse size={22} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--slate-900)' }}>
                Book an Appointment
              </h2>
              <p style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>
                Choose a hospital, category, and doctor to schedule a visit
              </p>
            </div>
          </div>

          {/* Step: Hospitals */}
          {step === STEP.HOSPITALS && (
            <>
              {loadingHospitals ? (
                <p style={{ color: 'var(--slate-500)' }}>Loading available hospitals...</p>
              ) : hospitalsError ? (
                <div className="alert alert-error" style={{ margin: 0 }}>
                  <AlertCircle size={18} style={{ flexShrink: 0 }} />
                  <div>{hospitalsError}</div>
                </div>
              ) : hospitals.length === 0 ? (
                <div className="placeholder-box" style={{ minHeight: '160px' }}>
                  <div className="placeholder-icon">
                    <Building2 size={24} />
                  </div>
                  <div className="placeholder-title">No Hospitals Available</div>
                  <p className="placeholder-text">
                    There are no hospitals on the platform yet. Please check back later.
                  </p>
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '1.25rem' }}>
                  {hospitals.map((hospital) => (
                    <div
                      key={hospital._id}
                      className="card card-clickable"
                      onClick={() => chooseHospital(hospital)}
                      style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}
                    >
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', marginBottom: '0.75rem' }}>
                          <h3 style={{ fontSize: '1.0625rem', fontWeight: 700, color: 'var(--slate-900)' }}>
                            {hospital.name}
                          </h3>
                          <span className="badge doctor" style={{ whiteSpace: 'nowrap' }}>
                            {hospital.doctors?.length || 0} Doctor{hospital.doctors?.length !== 1 ? 's' : ''}
                          </span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--slate-500)', fontSize: '0.875rem', marginBottom: '1rem' }}>
                          <MapPin size={16} style={{ flexShrink: 0 }} />
                          <span>{hospital.address || 'Address not specified'}</span>
                        </div>

                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem' }}>
                          {(hospital.departments || []).map((dept) => (
                            <span key={dept} className="badge department">{dept}</span>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* Step: Categories */}
          {step === STEP.CATEGORIES && selectedHospital && (
            <>
              <BackBar onBack={() => backTo(STEP.HOSPITALS)} label="Back to Hospitals" />
              <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--slate-800)', marginBottom: '1rem' }}>
                {selectedHospital.name} — Choose a Category
              </h3>

              {(selectedHospital.departments || []).length === 0 ? (
                <p style={{ color: 'var(--slate-500)' }}>This hospital has no listed departments yet.</p>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '1rem' }}>
                  {selectedHospital.departments.map((dept) => {
                    const count = (selectedHospital.doctors || []).filter(
                      (d) => (d.specialization || 'General Medicine') === dept
                    ).length;
                    return (
                      <div
                        key={dept}
                        className="card card-clickable"
                        onClick={() => chooseCategory(dept)}
                        style={{ textAlign: 'center', padding: '1.5rem 1rem' }}
                      >
                        <Stethoscope size={26} style={{ color: 'var(--primary-600)', margin: '0 auto 0.625rem' }} />
                        <div style={{ fontWeight: 700, color: 'var(--slate-900)' }}>{dept}</div>
                        <div style={{ fontSize: '0.8125rem', color: 'var(--slate-500)', marginTop: '0.25rem' }}>
                          {count} doctor{count !== 1 ? 's' : ''} available
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* Step: Doctors */}
          {step === STEP.DOCTORS && selectedHospital && selectedCategory && (
            <>
              <BackBar onBack={() => backTo(STEP.CATEGORIES)} label="Back to Categories" />
              <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--slate-800)', marginBottom: '1rem' }}>
                {selectedCategory} — Choose a Doctor
              </h3>

              {doctorsInCategory.length === 0 ? (
                <div className="placeholder-box" style={{ minHeight: '140px' }}>
                  <div className="placeholder-icon">
                    <Stethoscope size={24} />
                  </div>
                  <div className="placeholder-title">No Doctors in This Category</div>
                  <p className="placeholder-text">
                    There are currently no doctors assigned to {selectedCategory} at {selectedHospital.name}.
                  </p>
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '1rem' }}>
                  {doctorsInCategory.map((doctor) => (
                    <div
                      key={doctor.doctorId}
                      className="card card-clickable"
                      onClick={() => chooseDoctor(doctor)}
                      style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}
                    >
                      <div style={{
                        width: '40px', height: '40px', borderRadius: '50%',
                        backgroundColor: 'var(--primary-100)', color: 'var(--primary-800)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontWeight: 700, flexShrink: 0,
                      }}>
                        {doctor.name ? doctor.name.charAt(0) : 'D'}
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, color: 'var(--slate-900)' }}>{doctor.name}</div>
                        <div style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>{doctor.specialization}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* Step: Booking */}
          {step === STEP.BOOKING && selectedHospital && selectedDoctor && (
            <>
              <BackBar onBack={() => backTo(STEP.DOCTORS)} label="Back to Doctors" />

              <div style={{
                backgroundColor: 'var(--slate-50)',
                border: '1px solid var(--slate-200)',
                borderRadius: 'var(--radius-md)',
                padding: '1.25rem',
                marginBottom: '1.25rem',
              }}>
                <div style={{ fontWeight: 700, color: 'var(--slate-900)' }}>{selectedDoctor.name}</div>
                <div style={{ fontSize: '0.875rem', color: 'var(--primary-700)', marginBottom: '0.375rem' }}>{selectedDoctor.specialization}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--slate-500)', fontSize: '0.875rem' }}>
                  <Building2 size={15} />
                  <span>{selectedHospital.name}</span>
                </div>
              </div>

              {bookingSuccess ? (
                <div className="alert alert-success">
                  <CheckCircle size={18} style={{ flexShrink: 0 }} />
                  <div>{bookingSuccess}</div>
                </div>
              ) : (
                <form onSubmit={handleBookAppointment}>
                  {bookingError && (
                    <div className="alert alert-error">
                      <AlertCircle size={18} style={{ flexShrink: 0 }} />
                      <div>{bookingError}</div>
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label className="form-label" htmlFor="booking-date">Date</label>
                      <input
                        id="booking-date"
                        type="date"
                        className="form-input"
                        min={new Date().toISOString().split('T')[0]}
                        value={bookingDate}
                        onChange={(e) => setBookingDate(e.target.value)}
                        required
                      />
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label className="form-label" htmlFor="booking-time">Time</label>
                      <input
                        id="booking-time"
                        type="time"
                        className="form-input"
                        value={bookingTime}
                        onChange={(e) => setBookingTime(e.target.value)}
                        required
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="btn btn-primary btn-lg"
                    style={{ width: '100%', marginTop: '1.25rem' }}
                    disabled={booking}
                  >
                    {booking ? 'Booking...' : 'Confirm Appointment'}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

function BackBar({ onBack, label }) {
  return (
    <button
      type="button"
      onClick={onBack}
      className="btn btn-secondary btn-sm"
      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', marginBottom: '1.25rem' }}
    >
      <ArrowLeft size={16} />
      <span>{label}</span>
    </button>
  );
}
