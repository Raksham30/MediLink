import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  Clock,
  User,
  Stethoscope,
  FileText,
  AlertTriangle,
  AlertCircle,
  X,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const APPOINTMENT_API_URL =
  import.meta.env.VITE_APPOINTMENT_API_URL || 'http://localhost:5003';

export default function CancellationModal({
  isOpen = false,
  onClose,
  appointment,
  onSuccess,
  role = 'patient',
  user,
  token,
}) {
  const { refreshAccessToken } = useAuth() || {};
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  // Lock both body and html background scrolling when modal is open
  useEffect(() => {
    if (!isOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [isOpen]);

  if (!isOpen || !appointment) return null;

  const appointmentDate = new Date(appointment.date);
  const formattedDate = appointmentDate.toLocaleDateString('en-US', {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const formattedTime = appointmentDate.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  const handleConfirmCancel = async (e) => {
    e.preventDefault();
    setError(null);

    // Frontend validation: reject empty or whitespace-only reasons
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      setError('Please provide a cancellation reason. It cannot be empty or only spaces.');
      return;
    }

    if (trimmedReason.length < 3) {
      setError('Cancellation reason must be at least 3 characters long.');
      return;
    }

    try {
      setSubmitting(true);

      const sendCancelRequest = async (activeToken) => {
        const headers = {
          'Content-Type': 'application/json',
        };

        if (activeToken) {
          headers['Authorization'] = `Bearer ${activeToken}`;
        }
        if (user?.id) {
          headers['x-user-id'] = user.id;
          headers['x-user-role'] = user.role || role;
        }

        return fetch(
          `${APPOINTMENT_API_URL}/api/appointments/${appointment._id}/cancel`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              reason: trimmedReason,
              userId: user?.id,
              userRole: user?.role || role,
            }),
          }
        );
      };

      let res = await sendCancelRequest(token);

      // If token expired, attempt transparent refresh once and retry
      if (res.status === 401 && typeof refreshAccessToken === 'function') {
        const freshToken = await refreshAccessToken();
        if (freshToken) {
          res = await sendCancelRequest(freshToken);
        }
      }

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || 'Failed to cancel appointment.');
      }

      // Reset state and notify parent
      setReason('');
      if (onSuccess) {
        onSuccess(data.data?.appointment || { ...appointment, status: 'cancelled' });
      }
      onClose();
    } catch (err) {
      setError(err.message || 'An unexpected error occurred while cancelling.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBackdropClick = (e) => {
    if (e.target === e.currentTarget && !submitting) {
      onClose();
    }
  };

  const modalContent = (
    <div
      className="modal-overlay"
      onClick={handleBackdropClick}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancellation-modal-title"
    >
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: '520px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Modal Header */}
        <div className="modal-header" style={{ flexShrink: 0, borderBottomColor: 'var(--danger-200)', backgroundColor: 'var(--danger-50)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <div
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '50%',
                backgroundColor: 'var(--danger-100)',
                color: 'var(--danger-700)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <AlertTriangle size={18} />
            </div>
            <div>
              <h3 id="cancellation-modal-title" className="modal-title" style={{ color: 'var(--danger-900)', fontSize: '1.125rem' }}>
                Cancel Appointment
              </h3>
              <p style={{ fontSize: '0.75rem', color: 'var(--danger-700)', margin: 0 }}>
                Confirmation & Slot Release
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            style={{
              background: 'none',
              border: 'none',
              cursor: submitting ? 'not-allowed' : 'pointer',
              color: 'var(--slate-400)',
              padding: '0.25rem',
              display: 'flex',
              alignItems: 'center',
              borderRadius: 'var(--radius-sm)',
            }}
            aria-label="Close dialog"
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Body & Form */}
        <form
          onSubmit={handleConfirmCancel}
          style={{
            display: 'flex',
            flexDirection: 'column',
            flex: 1,
            minHeight: 0,
            overflow: 'hidden',
          }}
        >
          <div
            className="modal-body"
            style={{
              flex: 1,
              overflowY: 'auto',
              overscrollBehavior: 'contain',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
            }}
          >
            {/* Warning callout */}
            <div
              style={{
                backgroundColor: 'var(--slate-50)',
                border: '1px solid var(--slate-200)',
                borderRadius: 'var(--radius-md)',
                padding: '0.875rem',
                fontSize: '0.8125rem',
                color: 'var(--slate-700)',
                lineHeight: 1.5,
              }}
            >
              <strong>Are you sure you want to cancel this appointment?</strong>
              <div style={{ marginTop: '0.25rem', color: 'var(--slate-500)' }}>
                This action will update the appointment status to <em>cancelled</em>, release the reserved clinical time slot so other patients can book it, and trigger a notification.
              </div>
            </div>

            {/* Appointment Details Card */}
            <div
              style={{
                backgroundColor: '#ffffff',
                border: '1px solid var(--slate-200)',
                borderRadius: 'var(--radius-md)',
                padding: '1rem',
                display: 'grid',
                gridTemplateColumns: 'repeat(2, 1fr)',
                gap: '0.75rem',
              }}
            >
              <div>
                <div style={{ fontSize: '0.6875rem', textTransform: 'uppercase', color: 'var(--slate-400)', fontWeight: 600, marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                  <Calendar size={12} /> Date
                </div>
                <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--slate-800)' }}>
                  {formattedDate}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '0.6875rem', textTransform: 'uppercase', color: 'var(--slate-400)', fontWeight: 600, marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                  <Clock size={12} /> Time
                </div>
                <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--slate-800)' }}>
                  {formattedTime}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '0.6875rem', textTransform: 'uppercase', color: 'var(--slate-400)', fontWeight: 600, marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                  <User size={12} /> Patient
                </div>
                <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--slate-800)' }}>
                  {appointment.patientSnapshot?.fullName || appointment.patientName || appointment.patientId}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '0.6875rem', textTransform: 'uppercase', color: 'var(--slate-400)', fontWeight: 600, marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                  <Stethoscope size={12} /> Doctor
                </div>
                <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--slate-800)' }}>
                  <span className="code-chip" style={{ fontSize: '0.75rem' }}>
                    {appointment.doctorId}
                  </span>
                </div>
              </div>

              {appointment.issueDescription && (
                <div style={{ gridColumn: 'span 2', borderTop: '1px solid var(--slate-100)', paddingTop: '0.5rem', marginTop: '0.25rem' }}>
                  <div style={{ fontSize: '0.6875rem', textTransform: 'uppercase', color: 'var(--slate-400)', fontWeight: 600, marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <FileText size={12} /> Reason for Visit
                  </div>
                  <div style={{ fontSize: '0.8125rem', color: 'var(--slate-600)', fontStyle: 'italic' }}>
                    {appointment.issueDescription}
                  </div>
                </div>
              )}
            </div>

            {/* Error Banner */}
            {error && (
              <div
                className="alert alert-error"
                style={{
                  margin: 0,
                  fontSize: '0.8125rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                }}
              >
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <div>{error}</div>
              </div>
            )}

            {/* Cancellation Reason Input */}
            <div>
              <label
                htmlFor="cancellation-reason-input"
                style={{
                  display: 'block',
                  fontSize: '0.875rem',
                  fontWeight: 600,
                  color: 'var(--slate-800)',
                  marginBottom: '0.375rem',
                }}
              >
                Cancellation Reason <span style={{ color: 'var(--danger-600)' }}>*</span>
              </label>
              <p style={{ fontSize: '0.75rem', color: 'var(--slate-500)', marginBottom: '0.5rem' }}>
                Please provide the reason for cancelling this appointment. This explanation is persisted and provided to the notification system.
              </p>
              <textarea
                id="cancellation-reason-input"
                rows={3}
                className="input-field"
                style={{
                  width: '100%',
                  resize: 'vertical',
                  fontSize: '0.875rem',
                  padding: '0.625rem 0.75rem',
                  borderColor: error ? 'var(--danger-500)' : undefined,
                  boxSizing: 'border-box',
                }}
                placeholder="E.g., Unexpected schedule conflict, medical emergency, rescheduled with doctor..."
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (error) setError(null);
                }}
                disabled={submitting}
                maxLength={500}
                required
              />
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '0.6875rem',
                  color: 'var(--slate-400)',
                  marginTop: '0.25rem',
                }}
              >
                <span>Cannot be empty or whitespace only</span>
                <span>{reason.length} / 500</span>
              </div>
            </div>
          </div>

          {/* Modal Footer */}
          <div className="modal-footer" style={{ flexShrink: 0 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onClose}
              disabled={submitting}
            >
              Keep Appointment
            </button>
            <button
              type="submit"
              className="btn btn-danger"
              disabled={submitting || !reason.trim()}
              style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}
            >
              {submitting ? (
                <>
                  <Loader2 size={16} className="spin" />
                  <span>Cancelling...</span>
                </>
              ) : (
                <span>Confirm Cancellation</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
}
