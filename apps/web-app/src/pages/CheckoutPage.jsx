import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import {
  Calendar,
  Clock,
  Building2,
  Stethoscope,
  User,
  AlertCircle,
  CheckCircle,
  ArrowLeft,
  ShieldCheck,
  CreditCard,
  Info,
  FileText,
  Check,
  ChevronRight,
  ExternalLink,
  Sparkles,
} from 'lucide-react';

const APPOINTMENT_API_URL =
  import.meta.env.VITE_APPOINTMENT_API_URL || 'http://localhost:5003';

export default function CheckoutPage() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  // Load checkout session from router location state or sessionStorage fallback
  const [checkoutData, setCheckoutData] = useState(() => {
    if (location.state?.hold) {
      return location.state;
    }
    try {
      const cached = sessionStorage.getItem('medilink_checkout_data');
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (e) {
      console.warn('Failed to parse cached checkout data:', e);
    }
    return null;
  });

  const [timeLeft, setTimeLeft] = useState(600);
  const [submitting, setSubmitting] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [error, setError] = useState(null);
  const [bookingSuccess, setBookingSuccess] = useState(null);

  // Expiration calculation & countdown timer
  useEffect(() => {
    const expiresAt =
      checkoutData?.expiresAt || checkoutData?.hold?.expiresAt;
    if (!expiresAt) return;

    const calculateRemaining = () => {
      const expiresMs = new Date(expiresAt).getTime();
      const diffSec = Math.max(0, Math.ceil((expiresMs - Date.now()) / 1000));
      return diffSec;
    };

    const initial = calculateRemaining();
    setTimeLeft(initial);

    if (initial <= 0) return;

    const interval = setInterval(() => {
      const remaining = calculateRemaining();
      setTimeLeft(remaining);
      if (remaining <= 0) {
        clearInterval(interval);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [checkoutData?.expiresAt, checkoutData?.hold?.expiresAt]);

  const isExpired = timeLeft <= 0;
  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const formattedTime = `${String(minutes).padStart(2, '0')}:${String(
    seconds
  ).padStart(2, '0')}`;

  // Handle slot hold release and return to patient dashboard
  const handleCancelAndRelease = async () => {
    const holdId =
      checkoutData?.hold?.holdId || checkoutData?.hold?._id;
    try {
      setReleasing(true);
      if (holdId) {
        await fetch(
          `${APPOINTMENT_API_URL}/api/appointments/slots/hold/${holdId}/release`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ patientId: user?.id }),
          }
        );
      }
    } catch (err) {
      console.warn('Could not cleanly release hold:', err);
    } finally {
      try {
        sessionStorage.removeItem('medilink_checkout_data');
      } catch (e) {
        // ignore
      }
      setReleasing(false);
      navigate('/patient');
    }
  };

  // Handle Confirm Free Booking
  const handleConfirmFreeBooking = async () => {
    setError(null);

    if (isExpired) {
      setError(
        'Your 10-minute hold has expired. The slot has been released back to availability. Please select a slot again.'
      );
      return;
    }

    if (!checkoutData || !checkoutData.hold) {
      setError('Checkout session information is missing. Please select a slot again.');
      return;
    }

    const holdId =
      checkoutData.hold.holdId || checkoutData.hold._id;
    const doctorId =
      checkoutData.doctor?.doctorId || checkoutData.hold.doctorId;
    const hospitalId =
      checkoutData.hospital?._id || checkoutData.hold.hospitalId;
    const date = checkoutData.hold.date;
    const patientId = checkoutData.patient?.id || user?.id;
    const patientName =
      checkoutData.patientName || checkoutData.hold.patientName || user?.name;
    const issueDescription =
      checkoutData.issueDescription || checkoutData.hold.issueDescription || '';

    setSubmitting(true);

    try {
      // Call existing backend appointment creation endpoint
      const res = await fetch(`${APPOINTMENT_API_URL}/api/appointments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientId,
          doctorId,
          hospitalId,
          date,
          holdId,
          patientName,
          issueDescription,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(
          data.message || 'Failed to complete free booking. Please try again.'
        );
      }

      // Successful booking
      try {
        sessionStorage.removeItem('medilink_checkout_data');
      } catch (e) {
        // ignore
      }

      setBookingSuccess(data.data);
    } catch (err) {
      if (err instanceof TypeError) {
        setError(
          'Could not reach the Appointment Service. Please check your connection and try again.'
        );
      } else {
        setError(err.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  // If no active checkout data and no success state, show friendly placeholder
  if (!checkoutData && !bookingSuccess) {
    return (
      <div className="app-layout">
        <Navbar />
        <main className="main-content" style={{ maxWidth: '640px' }}>
          <div
            className="card"
            style={{
              padding: '2.5rem',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '1.25rem',
            }}
          >
            <div
              className="stat-icon-wrapper"
              style={{
                width: '56px',
                height: '56px',
                borderRadius: '50%',
                backgroundColor: 'var(--slate-100)',
                color: 'var(--slate-600)',
                margin: '0 auto',
              }}
            >
              <CreditCard size={28} />
            </div>
            <div>
              <h2
                style={{
                  fontSize: '1.375rem',
                  fontWeight: 700,
                  color: 'var(--slate-900)',
                  marginBottom: '0.5rem',
                }}
              >
                No Active Checkout Session
              </h2>
              <p
                style={{
                  color: 'var(--slate-500)',
                  fontSize: '0.9375rem',
                  lineHeight: 1.5,
                  maxWidth: '460px',
                }}
              >
                There is currently no appointment slot in checkout. Please visit
                the doctor appointment schedule to select an available slot.
              </p>
            </div>
            <Link
              to="/patient"
              className="btn btn-primary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
            >
              <ArrowLeft size={16} />
              <span>Go to Doctor Schedule</span>
            </Link>
          </div>
        </main>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────
  // SUCCESS VIEW: Shown ONLY after appointment booking succeeds
  // ─────────────────────────────────────────────────────────────
  if (bookingSuccess) {
    const apptDateObj = new Date(bookingSuccess.date);
    const formattedApptDate = apptDateObj.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    });
    const formattedApptTime = apptDateObj.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'UTC',
    });

    const doctorName =
      checkoutData?.doctor?.name || 'Assigned Doctor';
    const specialization =
      checkoutData?.doctor?.specialization || 'General Medicine';
    const hospitalName =
      checkoutData?.hospital?.name || 'Selected Hospital';
    const hospitalAddress = checkoutData?.hospital?.address;

    return (
      <div className="app-layout">
        <Navbar />
        <main className="main-content" style={{ maxWidth: '780px' }}>
          <div
            className="card"
            style={{
              padding: '2.5rem',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: '1.5rem',
              border: '1px solid var(--primary-200)',
              backgroundColor: '#ffffff',
              boxShadow: 'var(--shadow-lg)',
            }}
          >
            {/* Success Icon */}
            <div
              style={{
                width: '68px',
                height: '68px',
                borderRadius: '50%',
                backgroundColor: 'var(--primary-100)',
                color: 'var(--primary-700)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 0 0 8px var(--primary-50)',
              }}
            >
              <CheckCircle size={38} strokeWidth={2.5} />
            </div>

            <div>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.375rem',
                  backgroundColor: 'var(--primary-50)',
                  color: 'var(--primary-800)',
                  border: '1px solid var(--primary-200)',
                  padding: '0.25rem 0.75rem',
                  borderRadius: '9999px',
                  fontSize: '0.8125rem',
                  fontWeight: 700,
                  marginBottom: '0.75rem',
                }}
              >
                <Sparkles size={14} />
                <span>Free Booking Confirmed</span>
              </div>
              <h1
                style={{
                  fontSize: '1.75rem',
                  fontWeight: 800,
                  color: 'var(--slate-900)',
                  marginBottom: '0.5rem',
                  letterSpacing: '-0.02em',
                }}
              >
                Appointment Booked Successfully!
              </h1>
              <p
                style={{
                  color: 'var(--slate-600)',
                  fontSize: '0.9375rem',
                  maxWidth: '520px',
                  margin: '0 auto',
                  lineHeight: 1.5,
                }}
              >
                Your consultation has been officially scheduled with{' '}
                <strong>{doctorName}</strong> at{' '}
                <strong>{hospitalName}</strong>.
              </p>
            </div>

            {/* Confirmation Summary Card */}
            <div
              style={{
                width: '100%',
                backgroundColor: 'var(--slate-50)',
                border: '1px solid var(--slate-200)',
                borderRadius: 'var(--radius-lg)',
                padding: '1.5rem',
                textAlign: 'left',
                display: 'flex',
                flexDirection: 'column',
                gap: '1rem',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                  paddingBottom: '0.875rem',
                  borderBottom: '1px solid var(--slate-200)',
                }}
              >
                <div>
                  <span
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--slate-500)',
                      fontWeight: 600,
                      textTransform: 'uppercase',
                    }}
                  >
                    Appointment Reference
                  </span>
                  <div style={{ marginTop: '0.2rem' }}>
                    <span
                      className="code-chip"
                      style={{
                        fontSize: '0.875rem',
                        fontWeight: 700,
                        letterSpacing: '0.04em',
                      }}
                    >
                      {bookingSuccess._id}
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <span className="badge active">Scheduled</span>
                  <span
                    className="badge"
                    style={{
                      backgroundColor: 'var(--primary-100)',
                      color: 'var(--primary-800)',
                      borderColor: 'var(--primary-300)',
                    }}
                  >
                    Complimentary / $0.00
                  </span>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                  gap: '1rem',
                }}
              >
                {/* Doctor info */}
                <div>
                  <span
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--slate-500)',
                      fontWeight: 600,
                      textTransform: 'uppercase',
                    }}
                  >
                    Doctor &amp; Specialization
                  </span>
                  <div
                    style={{
                      fontWeight: 700,
                      color: 'var(--slate-900)',
                      marginTop: '0.2rem',
                    }}
                  >
                    {doctorName}
                  </div>
                  <div
                    style={{
                      fontSize: '0.8125rem',
                      color: 'var(--primary-700)',
                      fontWeight: 600,
                    }}
                  >
                    {specialization}
                  </div>
                </div>

                {/* Hospital info */}
                <div>
                  <span
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--slate-500)',
                      fontWeight: 600,
                      textTransform: 'uppercase',
                    }}
                  >
                    Hospital Location
                  </span>
                  <div
                    style={{
                      fontWeight: 700,
                      color: 'var(--slate-900)',
                      marginTop: '0.2rem',
                    }}
                  >
                    {hospitalName}
                  </div>
                  {hospitalAddress && (
                    <div
                      style={{
                        fontSize: '0.8125rem',
                        color: 'var(--slate-500)',
                      }}
                    >
                      {hospitalAddress}
                    </div>
                  )}
                </div>

                {/* Date & Time */}
                <div>
                  <span
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--slate-500)',
                      fontWeight: 600,
                      textTransform: 'uppercase',
                    }}
                  >
                    Date &amp; Time
                  </span>
                  <div
                    style={{
                      fontWeight: 700,
                      color: 'var(--slate-900)',
                      marginTop: '0.2rem',
                    }}
                  >
                    {formattedApptDate}
                  </div>
                  <div
                    style={{
                      fontSize: '0.875rem',
                      color: 'var(--primary-700)',
                      fontWeight: 600,
                    }}
                  >
                    {formattedApptTime}
                  </div>
                </div>

                {/* Patient details */}
                <div>
                  <span
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--slate-500)',
                      fontWeight: 600,
                      textTransform: 'uppercase',
                    }}
                  >
                    Patient Name
                  </span>
                  <div
                    style={{
                      fontWeight: 700,
                      color: 'var(--slate-900)',
                      marginTop: '0.2rem',
                    }}
                  >
                    {bookingSuccess.patientName ||
                      checkoutData?.patientName ||
                      user?.name}
                  </div>
                  {bookingSuccess.issueDescription && (
                    <div
                      style={{
                        fontSize: '0.8125rem',
                        color: 'var(--slate-600)',
                        fontStyle: 'italic',
                        marginTop: '0.15rem',
                      }}
                    >
                      "{bookingSuccess.issueDescription}"
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Navigation Actions */}
            <div
              style={{
                display: 'flex',
                gap: '0.875rem',
                flexWrap: 'wrap',
                justifyContent: 'center',
                width: '100%',
                marginTop: '0.5rem',
              }}
            >
              <button
                type="button"
                onClick={() =>
                  navigate('/patient', {
                    state: {
                      bookingSuccess: `Appointment confirmed with ${doctorName} on ${formattedApptDate} at ${formattedApptTime}.`,
                    },
                  })
                }
                className="btn btn-primary btn-lg"
                style={{
                  minWidth: '220px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem',
                }}
              >
                <span>View in Patient Portal</span>
                <ChevronRight size={18} />
              </button>

              <button
                type="button"
                onClick={() => navigate('/patient')}
                className="btn btn-secondary btn-lg"
              >
                Book Another Appointment
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────
  // CHECKOUT PAGE VIEW: Review Appointment & Patient Details
  // ─────────────────────────────────────────────────────────────
  const slotDateObj = new Date(checkoutData.hold.date);
  const formattedDate = slotDateObj.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const formattedSlotTime = slotDateObj.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'UTC',
  });

  const patientDisplayName =
    checkoutData.patientName || checkoutData.patient?.name || user?.name;

  return (
    <div className="app-layout">
      <Navbar />

      <main className="main-content">
        {/* Navigation & Back Bar */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '1.25rem',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          <button
            type="button"
            onClick={handleCancelAndRelease}
            disabled={submitting || releasing}
            className="btn btn-secondary btn-sm"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.375rem',
            }}
          >
            <ArrowLeft size={16} />
            <span>Back to Slot Selection</span>
          </button>

          {/* Top-Right Red 10-Minute Hold Countdown Timer */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              color: isExpired
                ? 'var(--danger-700, #b91c1c)'
                : 'var(--danger-600, #dc2626)',
              backgroundColor: isExpired
                ? 'var(--danger-100, #fee2e2)'
                : 'var(--danger-50, #fef2f2)',
              border: '1px solid var(--danger-200, #fecaca)',
              padding: '0.375rem 0.875rem',
              borderRadius: 'var(--radius-md, 8px)',
              fontWeight: 700,
              fontSize: '0.875rem',
            }}
            title="10-minute hold reservation countdown"
          >
            <Clock size={16} style={{ color: 'var(--danger-600, #dc2626)' }} />
            <span>
              {isExpired
                ? 'Hold Expired (Slot Released)'
                : `10-Min Hold: ${formattedTime}`}
            </span>
          </div>
        </div>

        {/* Page Header */}
        <div className="page-header" style={{ marginBottom: '1.5rem' }}>
          <div>
            <h1 className="page-title">Appointment Checkout</h1>
            <p className="page-subtitle">
              Review your appointment and patient details to complete your
              booking.
            </p>
          </div>
        </div>

        {/* Error Alert */}
        {error && (
          <div
            className="alert alert-error"
            style={{
              marginBottom: '1.5rem',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.625rem',
            }}
          >
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>
              <strong>Booking Error:</strong> {error}
            </div>
          </div>
        )}

        {/* Hold Expired Notice */}
        {isExpired && !error && (
          <div
            className="alert alert-error"
            style={{
              marginBottom: '1.5rem',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.625rem',
            }}
          >
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>
              <strong>Hold Expired:</strong> Your 10-minute temporary hold has
              elapsed and the slot was released back to the schedule. Please
              return to the doctor appointment page to choose an available slot.
            </div>
          </div>
        )}

        {/* Two-Column Checkout Layout */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
            gap: '1.5rem',
            alignItems: 'start',
          }}
        >
          {/* Left Column: Details Cards */}
          <div
            style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}
          >
            {/* 1. Appointment Details Card */}
            <div className="card">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.625rem',
                  paddingBottom: '0.875rem',
                  marginBottom: '1rem',
                  borderBottom: '1px solid var(--slate-200)',
                }}
              >
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--primary-100)',
                    color: 'var(--primary-700)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Calendar size={18} />
                </div>
                <div>
                  <h3
                    style={{
                      fontSize: '1rem',
                      fontWeight: 700,
                      color: 'var(--slate-900)',
                      margin: 0,
                    }}
                  >
                    Appointment Details
                  </h3>
                  <span
                    style={{ fontSize: '0.75rem', color: 'var(--slate-500)' }}
                  >
                    Reserved medical consultation slot
                  </span>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '1rem',
                }}
              >
                {/* Doctor */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '0.75rem',
                  }}
                >
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '8px',
                      backgroundColor: 'var(--slate-100)',
                      color: 'var(--primary-700)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Stethoscope size={18} />
                  </div>
                  <div>
                    <span
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--slate-500)',
                        fontWeight: 600,
                        textTransform: 'uppercase',
                      }}
                    >
                      Doctor
                    </span>
                    <div
                      style={{
                        fontWeight: 700,
                        color: 'var(--slate-900)',
                        fontSize: '0.9375rem',
                      }}
                    >
                      {checkoutData.doctor?.name || 'Selected Doctor'}
                    </div>
                    <div
                      style={{
                        fontSize: '0.8125rem',
                        color: 'var(--primary-700)',
                        fontWeight: 600,
                      }}
                    >
                      {checkoutData.doctor?.specialization || 'General Medicine'}
                    </div>
                  </div>
                </div>

                {/* Hospital */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '0.75rem',
                  }}
                >
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '8px',
                      backgroundColor: 'var(--info-50)',
                      color: 'var(--info-700)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Building2 size={18} />
                  </div>
                  <div>
                    <span
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--slate-500)',
                        fontWeight: 600,
                        textTransform: 'uppercase',
                      }}
                    >
                      Hospital Location
                    </span>
                    <div
                      style={{
                        fontWeight: 700,
                        color: 'var(--slate-900)',
                        fontSize: '0.9375rem',
                      }}
                    >
                      {checkoutData.hospital?.name || 'Selected Hospital'}
                    </div>
                    {checkoutData.hospital?.address && (
                      <div
                        style={{
                          fontSize: '0.8125rem',
                          color: 'var(--slate-500)',
                        }}
                      >
                        {checkoutData.hospital.address}
                      </div>
                    )}
                  </div>
                </div>

                {/* Date & Time */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '0.75rem',
                  }}
                >
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '8px',
                      backgroundColor: 'var(--success-50, #ecfdf5)',
                      color: 'var(--success-700, #047857)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Clock size={18} />
                  </div>
                  <div>
                    <span
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--slate-500)',
                        fontWeight: 600,
                        textTransform: 'uppercase',
                      }}
                    >
                      Date &amp; Slot Time
                    </span>
                    <div
                      style={{
                        fontWeight: 700,
                        color: 'var(--slate-900)',
                        fontSize: '0.9375rem',
                      }}
                    >
                      {formattedDate}
                    </div>
                    <div
                      style={{
                        fontSize: '0.875rem',
                        color: 'var(--primary-700)',
                        fontWeight: 700,
                      }}
                    >
                      {formattedSlotTime}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* 2. Patient Details Card */}
            <div className="card">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.625rem',
                  paddingBottom: '0.875rem',
                  marginBottom: '1rem',
                  borderBottom: '1px solid var(--slate-200)',
                }}
              >
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--slate-100)',
                    color: 'var(--slate-700)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <User size={18} />
                </div>
                <div>
                  <h3
                    style={{
                      fontSize: '1rem',
                      fontWeight: 700,
                      color: 'var(--slate-900)',
                      margin: 0,
                    }}
                  >
                    Patient Details
                  </h3>
                  <span
                    style={{ fontSize: '0.75rem', color: 'var(--slate-500)' }}
                  >
                    Patient receiving clinical consultation
                  </span>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.875rem',
                }}
              >
                <div>
                  <span
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--slate-500)',
                      fontWeight: 600,
                      textTransform: 'uppercase',
                    }}
                  >
                    Patient Full Name
                  </span>
                  <div
                    style={{
                      fontWeight: 700,
                      color: 'var(--slate-900)',
                      fontSize: '1rem',
                      marginTop: '0.2rem',
                    }}
                  >
                    {patientDisplayName}
                  </div>
                </div>

                <div>
                  <span
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--slate-500)',
                      fontWeight: 600,
                      textTransform: 'uppercase',
                    }}
                  >
                    Booking Account
                  </span>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      marginTop: '0.2rem',
                    }}
                  >
                    <span style={{ fontWeight: 600, color: 'var(--slate-800)' }}>
                      {user?.name}
                    </span>
                    <span
                      className="code-chip"
                      style={{ fontSize: '0.75rem' }}
                    >
                      {user?.id?.slice(-8) || 'ID'}
                    </span>
                  </div>
                </div>

                {checkoutData.issueDescription ? (
                  <div>
                    <span
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--slate-500)',
                        fontWeight: 600,
                        textTransform: 'uppercase',
                      }}
                    >
                      Reported Symptoms / Notes
                    </span>
                    <div
                      style={{
                        backgroundColor: 'var(--slate-50)',
                        border: '1px solid var(--slate-200)',
                        borderRadius: 'var(--radius-md)',
                        padding: '0.625rem 0.875rem',
                        fontSize: '0.875rem',
                        color: 'var(--slate-700)',
                        marginTop: '0.25rem',
                        lineHeight: 1.4,
                      }}
                    >
                      {checkoutData.issueDescription}
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: '0.8125rem', color: 'var(--slate-400)', fontStyle: 'italic' }}>
                    No additional symptoms or notes provided.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Payment & Confirmation Card */}
          <div
            style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}
          >
            <div
              className="card"
              style={{
                border: '1px solid var(--slate-200)',
                boxShadow: 'var(--shadow-md)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.625rem',
                  paddingBottom: '0.875rem',
                  marginBottom: '1rem',
                  borderBottom: '1px solid var(--slate-200)',
                }}
              >
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--primary-100)',
                    color: 'var(--primary-700)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <CreditCard size={18} />
                </div>
                <div>
                  <h3
                    style={{
                      fontSize: '1rem',
                      fontWeight: 700,
                      color: 'var(--slate-900)',
                      margin: 0,
                    }}
                  >
                    Payment &amp; Billing Summary
                  </h3>
                  <span
                    style={{ fontSize: '0.75rem', color: 'var(--slate-500)' }}
                  >
                    Complimentary checkout phase
                  </span>
                </div>
              </div>

              {/* Payment Gateway Integration Status Callout */}
              <div
                style={{
                  backgroundColor: 'var(--info-50)',
                  border: '1px solid var(--info-200)',
                  borderRadius: 'var(--radius-md)',
                  padding: '0.875rem 1rem',
                  marginBottom: '1.25rem',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '0.625rem',
                }}
              >
                <Info
                  size={18}
                  style={{
                    color: 'var(--info-700)',
                    flexShrink: 0,
                    marginTop: '2px',
                  }}
                />
                <div style={{ fontSize: '0.8125rem', color: 'var(--slate-700)' }}>
                  <strong style={{ color: 'var(--info-700)' }}>
                    Payment Gateway Pending:
                  </strong>{' '}
                  Online payment gateway integration is currently in progress.
                  For this phase, appointments can be completed completely free
                  of charge.
                </div>
              </div>

              {/* Price Breakdown */}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.625rem',
                  marginBottom: '1.25rem',
                  fontSize: '0.875rem',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    color: 'var(--slate-600)',
                  }}
                >
                  <span>Doctor Consultation Fee</span>
                  <span style={{ fontWeight: 600 }}>$0.00 (Waived)</span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    color: 'var(--slate-600)',
                  }}
                >
                  <span>Booking &amp; Reservation Fee</span>
                  <span style={{ fontWeight: 600 }}>$0.00</span>
                </div>

                <div
                  style={{
                    borderTop: '1px dashed var(--slate-200)',
                    paddingTop: '0.75rem',
                    marginTop: '0.25rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'baseline',
                  }}
                >
                  <span
                    style={{
                      fontSize: '1rem',
                      fontWeight: 700,
                      color: 'var(--slate-900)',
                    }}
                  >
                    Total Amount Due
                  </span>
                  <div style={{ textAlign: 'right' }}>
                    <span
                      style={{
                        fontSize: '1.25rem',
                        fontWeight: 800,
                        color: 'var(--primary-700)',
                      }}
                    >
                      $0.00
                    </span>
                    <span
                      style={{
                        marginLeft: '0.375rem',
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        color: 'var(--primary-600)',
                        backgroundColor: 'var(--primary-50)',
                        padding: '0.15rem 0.4rem',
                        borderRadius: '4px',
                      }}
                    >
                      FREE
                    </span>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.75rem',
                }}
              >
                <button
                  type="button"
                  id="confirm-free-booking-btn"
                  onClick={handleConfirmFreeBooking}
                  disabled={submitting || releasing || isExpired}
                  className="btn btn-primary btn-lg"
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.5rem',
                    fontWeight: 700,
                  }}
                >
                  <Check size={18} strokeWidth={2.5} />
                  <span>
                    {submitting
                      ? 'Confirming Free Booking...'
                      : 'Confirm Free Booking'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleCancelAndRelease}
                  disabled={submitting || releasing}
                  className="btn btn-secondary"
                  style={{ width: '100%' }}
                >
                  {releasing ? 'Releasing Hold...' : 'Cancel & Release Hold'}
                </button>
              </div>

              {/* Security & Hold Notice */}
              <div
                style={{
                  marginTop: '1.25rem',
                  paddingTop: '1rem',
                  borderTop: '1px solid var(--slate-100)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  fontSize: '0.75rem',
                  color: 'var(--slate-500)',
                }}
              >
                <ShieldCheck
                  size={16}
                  style={{ color: 'var(--primary-600)', flexShrink: 0 }}
                />
                <span>
                  Official MediLink Booking • Verified Slot Hold Protection
                </span>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
