import React, { useState, useEffect } from 'react';
import {
  Calendar,
  Clock,
  Building2,
  Stethoscope,
  User,
  AlertCircle,
  CheckCircle,
  X,
  Timer,
  Lock,
} from 'lucide-react';

const APPOINTMENT_API_URL =
  import.meta.env.VITE_APPOINTMENT_API_URL || 'http://localhost:5003';

export default function BookingModal({
  isOpen = true,
  onClose,
  hold,
  patient,
  doctor,
  hospital,
  onConfirmed,
  onExpired,
}) {
  const [timeLeft, setTimeLeft] = useState(300);
  const [submitting, setSubmitting] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [error, setError] = useState(null);

  // Initialize and run real-time countdown timer
  useEffect(() => {
    if (!hold?.expiresAt) return;

    const calculateRemaining = () => {
      const expiresMs = new Date(hold.expiresAt).getTime();
      const diffSec = Math.max(0, Math.ceil((expiresMs - Date.now()) / 1000));
      return diffSec;
    };

    const initial = calculateRemaining();
    setTimeLeft(initial);

    if (initial <= 0) {
      if (onExpired) onExpired();
      return;
    }

    const interval = setInterval(() => {
      const remaining = calculateRemaining();
      setTimeLeft(remaining);

      if (remaining <= 0) {
        clearInterval(interval);
        if (onExpired) onExpired();
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [hold?.expiresAt, onExpired]);

  if (!isOpen || !hold) return null;

  const isExpired = timeLeft <= 0;
  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  const progressPercent = Math.min(100, Math.max(0, (timeLeft / 300) * 100));

  // Determine countdown styling based on urgency
  const timerColor =
    timeLeft <= 30
      ? 'var(--danger-600, #dc2626)'
      : timeLeft <= 60
      ? 'var(--warning-600, #d97706)'
      : 'var(--primary-700, #0369a1)';

  const timerBg =
    timeLeft <= 30
      ? 'var(--danger-50, #fef2f2)'
      : timeLeft <= 60
      ? 'var(--warning-50, #fffbeb)'
      : 'var(--primary-50, #f0f9ff)';

  const timerBorder =
    timeLeft <= 30
      ? 'var(--danger-200, #fecaca)'
      : timeLeft <= 60
      ? 'var(--warning-200, #fde68a)'
      : 'var(--primary-200, #bae6fd)';

  // Handle explicit release / cancel
  const handleRelease = async () => {
    try {
      setReleasing(true);
      if (hold.holdId) {
        await fetch(`${APPOINTMENT_API_URL}/api/appointments/slots/hold/${hold.holdId}/release`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ patientId: patient?.id }),
        });
      }
    } catch (err) {
      console.warn('Failed to cleanly release hold:', err);
    } finally {
      setReleasing(false);
      onClose();
    }
  };

  // Handle Confirm Booking
  const handleConfirm = async (e) => {
    e.preventDefault();
    if (isExpired) {
      setError('Your 5-minute hold has expired. Please select a slot again.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(`${APPOINTMENT_API_URL}/api/appointments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientId: patient?.id,
          doctorId: doctor?.doctorId || hold.doctorId,
          hospitalId: hospital?._id || hold.hospitalId,
          date: hold.date,
          holdId: hold.holdId,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || 'Failed to complete appointment booking');
      }

      if (onConfirmed) {
        onConfirmed(data.data);
      }
    } catch (err) {
      if (err instanceof TypeError) {
        setError('Could not reach Appointment Service. Please try again.');
      } else {
        setError(err.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const slotDateObj = new Date(hold.date);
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

  return (
    <div className="modal-overlay" onClick={handleRelease}>
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '520px' }}
      >
        {/* Modal Header */}
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <div
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '8px',
                backgroundColor: 'var(--primary-100)',
                color: 'var(--primary-700)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Lock size={20} />
            </div>
            <div>
              <h3 className="modal-title" style={{ fontSize: '1.1875rem' }}>
                Confirm Appointment Booking
              </h3>
              <p style={{ fontSize: '0.8125rem', color: 'var(--slate-500)', margin: 0 }}>
                Temporary 5-minute slot reservation
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleRelease}
            disabled={submitting || releasing}
            className="btn btn-secondary btn-sm"
            style={{ padding: '0.25rem', border: 'none', background: 'transparent', cursor: 'pointer' }}
            title="Cancel and release slot"
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Live Countdown Timer Banner */}
          <div
            style={{
              backgroundColor: timerBg,
              border: `1.5px solid ${timerBorder}`,
              borderRadius: 'var(--radius-lg)',
              padding: '1rem 1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.5rem',
              transition: 'all 0.3s ease',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: timerColor, fontWeight: 700, fontSize: '0.875rem' }}>
                <Timer size={18} />
                <span>
                  {isExpired ? 'Hold Expired' : 'Temporary Hold Active'}
                </span>
              </div>
              <div
                style={{
                  fontSize: '1.375rem',
                  fontWeight: 800,
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  color: timerColor,
                  letterSpacing: '0.05em',
                }}
              >
                {formattedTime}
              </div>
            </div>

            {/* Visual Progress Bar */}
            <div
              style={{
                width: '100%',
                height: '6px',
                backgroundColor: 'rgba(0, 0, 0, 0.08)',
                borderRadius: '999px',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${progressPercent}%`,
                  height: '100%',
                  backgroundColor: timerColor,
                  transition: 'width 1s linear',
                  borderRadius: '999px',
                }}
              />
            </div>

            <p style={{ fontSize: '0.78125rem', color: 'var(--slate-600)', margin: 0 }}>
              {isExpired
                ? 'Your 5-minute hold has expired. The slot has been released for other patients.'
                : 'This slot is held exclusively for you. Please confirm your booking before the timer runs out.'}
            </p>
          </div>

          {/* Error Message */}
          {error && (
            <div className="alert alert-error" style={{ margin: 0 }}>
              <AlertCircle size={18} style={{ flexShrink: 0 }} />
              <div>{error}</div>
            </div>
          )}

          {/* Appointment Summary Box */}
          <div
            style={{
              backgroundColor: 'var(--slate-50)',
              border: '1px solid var(--slate-200)',
              borderRadius: 'var(--radius-lg)',
              padding: '1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.875rem',
            }}
          >
            {/* Doctor */}
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem' }}>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '6px',
                  backgroundColor: 'var(--primary-100)',
                  color: 'var(--primary-800)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Stethoscope size={18} />
              </div>
              <div>
                <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--slate-500)', textTransform: 'uppercase' }}>
                  Doctor &amp; Specialization
                </div>
                <div style={{ fontWeight: 700, color: 'var(--slate-900)' }}>
                  {doctor?.name || 'Selected Doctor'}
                </div>
                <div style={{ fontSize: '0.8125rem', color: 'var(--primary-700)' }}>
                  {doctor?.specialization || 'General Medicine'}
                </div>
              </div>
            </div>

            {/* Hospital */}
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem' }}>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '6px',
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
                <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--slate-500)', textTransform: 'uppercase' }}>
                  Hospital Location
                </div>
                <div style={{ fontWeight: 700, color: 'var(--slate-900)' }}>
                  {hospital?.name || 'Selected Hospital'}
                </div>
                {hospital?.address && (
                  <div style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>
                    {hospital.address}
                  </div>
                )}
              </div>
            </div>

            {/* Date & Time */}
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem' }}>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '6px',
                  backgroundColor: 'var(--success-50)',
                  color: 'var(--success-700)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Calendar size={18} />
              </div>
              <div>
                <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--slate-500)', textTransform: 'uppercase' }}>
                  Reserved Date &amp; Slot
                </div>
                <div style={{ fontWeight: 700, color: 'var(--slate-900)' }}>
                  {formattedDate}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.875rem', color: 'var(--success-700)', fontWeight: 600 }}>
                  <Clock size={14} />
                  <span>{formattedSlotTime}</span>
                </div>
              </div>
            </div>

            {/* Patient Info */}
            <div
              style={{
                borderTop: '1px solid var(--slate-200)',
                paddingTop: '0.75rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '0.8125rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--slate-600)' }}>
                <User size={15} />
                <span>Patient: <strong>{patient?.name}</strong></span>
              </div>
              <span className="code-chip" style={{ fontSize: '0.75rem' }}>
                {patient?.id?.slice(-8) || 'ID'}
              </span>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="modal-footer">
          {isExpired ? (
            <button
              type="button"
              className="btn btn-secondary btn-lg"
              style={{ width: '100%' }}
              onClick={onClose}
            >
              Select Another Slot
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleRelease}
                disabled={submitting || releasing}
              >
                {releasing ? 'Releasing...' : 'Cancel & Release'}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleConfirm}
                disabled={submitting || releasing || isExpired}
                style={{ minWidth: '150px' }}
              >
                {submitting ? 'Confirming...' : 'Confirm Booking'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
