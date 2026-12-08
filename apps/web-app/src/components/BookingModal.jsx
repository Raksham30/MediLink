import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { authFetch } from '../utils/api';
import { formatFeeDisplay } from '../utils/currency';
import { setWorkflowBlocked } from '../utils/reviewBlocking';
import { DoctorRatingBadge } from './reviews/index.js';
import {
  Calendar,
  Clock,
  Building2,
  Stethoscope,
  User,
  AlertCircle,
  X,
  CreditCard,
  FileText,
  Info,
  IndianRupee,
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
  const { accessToken, refreshAccessToken } = useAuth();
  const [timeLeft, setTimeLeft] = useState(600);
  const [submitting, setSubmitting] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [error, setError] = useState(null);
  const [paymentNotice, setPaymentNotice] = useState(null);
  const navigate = useNavigate();

  const lockedAmount =
    hold?.amount !== undefined && hold?.amount !== null
      ? hold.amount
      : doctor?.effectiveFee ?? 200;

  // Editable patient details state (prefilled with logged-in user's name)
  const [patientName, setPatientName] = useState(
    hold?.patientName || patient?.name || ''
  );
  const [issueDescription, setIssueDescription] = useState(
    hold?.issueDescription || ''
  );
  const [nameError, setNameError] = useState(null);

  // Sync initial patient name if patient changes
  useEffect(() => {
    if (!patientName && patient?.name) {
      setPatientName(patient.name);
    }
  }, [patient?.name]);

  // Lock both body and html background scrolling when modal is open, and block review prompts
  useEffect(() => {
    if (!isOpen) return;
    setWorkflowBlocked('booking_modal', true);
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    return () => {
      setWorkflowBlocked('booking_modal', false);
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [isOpen]);

  // Real-time 10-minute countdown timer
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

  // Handle explicit release / cancel
  const handleRelease = async () => {
    try {
      setReleasing(true);
      if (hold.holdId) {
        await authFetch(
          `${APPOINTMENT_API_URL}/api/appointments/slots/hold/${hold.holdId}/release`,
          {
            method: 'POST',
            body: JSON.stringify({ patientId: patient?.id }),
          },
          { accessToken, refreshAccessToken }
        );
      }
    } catch (err) {
      console.warn('Failed to cleanly release hold:', err);
    } finally {
      setReleasing(false);
      onClose();
    }
  };

  // Handle "Proceed to Payment" action
  const handleProceedToPayment = async (e) => {
    e.preventDefault();
    setError(null);
    setNameError(null);
    setPaymentNotice(null);

    // 1. Mandatory Patient Name validation (cannot be empty or whitespace only)
    if (!patientName || !patientName.trim()) {
      setNameError('Patient name is required and cannot be empty.');
      return;
    }

    // 2. Expiration check
    if (isExpired) {
      setError(
        'Your 10-minute hold has expired. The slot has been released. Please select a slot again.'
      );
      return;
    }

    setSubmitting(true);

    try {
      // Validate patient details and hold status against the backend integration point
      const res = await authFetch(
        `${APPOINTMENT_API_URL}/api/appointments/slots/hold/${hold.holdId}/checkout`,
        {
          method: 'POST',
          body: JSON.stringify({
            patientId: patient?.id,
            patientName: patientName.trim(),
            issueDescription: issueDescription.trim(),
            doctorId: doctor?.doctorId || hold.doctorId,
            hospitalId: hospital?._id || hold.hospitalId,
            date: hold.date,
          }),
        },
        { accessToken, refreshAccessToken }
      );

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || 'Failed to proceed to payment.');
      }

      // Prepare full checkout data and navigate to the checkout page
      const checkoutData = {
        hold: {
          ...data.data,
          holdId: data.data.holdId || hold.holdId,
          amount: data.data.amount ?? lockedAmount,
          currency: data.data.currency || 'INR',
          feeSource: data.data.feeSource || hold.feeSource || 'hospital',
          priceLockedAt: data.data.priceLockedAt || hold.priceLockedAt,
          categoryId: data.data.categoryId || hold.categoryId || doctor?.specialization,
        },
        doctor: {
          doctorId: doctor?.doctorId || hold.doctorId,
          name: doctor?.name || 'Selected Doctor',
          specialization: doctor?.specialization || 'General Medicine',
        },
        hospital: {
          _id: hospital?._id || hold.hospitalId,
          name: hospital?.name || 'Selected Hospital',
          address: hospital?.address || '',
        },
        patient: {
          id: patient?.id,
          name: patient?.name,
          email: patient?.email,
        },
        patientName: patientName.trim(),
        issueDescription: issueDescription.trim(),
        expiresAt: data.data.expiresAt || hold.expiresAt,
        paymentGatewayConfigured: Boolean(data.paymentGatewayConfigured),
      };

      try {
        sessionStorage.setItem('medilink_checkout_data', JSON.stringify(checkoutData));
      } catch (storageErr) {
        console.warn('Could not store checkout session in sessionStorage:', storageErr);
      }

      if (onClose) onClose();
      navigate('/checkout', { state: checkoutData });
    } catch (err) {
      if (err instanceof TypeError) {
        setError('Could not reach the Appointment Service. Please try again.');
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

  const modalContent = (
    <div className="modal-overlay" onClick={handleRelease}>
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '540px' }}
      >
        {/* Modal Header */}
        <div className="modal-header">
          <div>
            <h3 className="modal-title" style={{ fontSize: '1.1875rem' }}>
              Confirm Appointment Booking
            </h3>
            <p
              style={{
                fontSize: '0.8125rem',
                color: 'var(--slate-500)',
                margin: '0.15rem 0 0 0',
              }}
            >
              Temporary 10-minute slot reservation
            </p>
          </div>

          {/* Top-Right Header Actions: Red Countdown Timer & Close Button */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.375rem',
                color: 'var(--danger-600, #dc2626)',
                backgroundColor: 'var(--danger-50, #fef2f2)',
                border: '1px solid var(--danger-200, #fecaca)',
                padding: '0.3rem 0.625rem',
                borderRadius: 'var(--radius-md, 6px)',
                fontWeight: 700,
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                fontSize: '0.9375rem',
                letterSpacing: '0.04em',
              }}
              title="Time remaining to complete booking"
            >
              <Clock size={15} style={{ color: 'var(--danger-600, #dc2626)' }} />
              <span>{formattedTime}</span>
            </div>

            <button
              type="button"
              onClick={handleRelease}
              disabled={submitting || releasing}
              className="btn btn-secondary btn-sm"
              style={{
                padding: '0.25rem',
                border: 'none',
                background: 'transparent',
                cursor: 'pointer',
              }}
              title="Cancel and release slot"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div
          className="modal-body"
          style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}
        >
          {/* Expiry Error Message */}
          {isExpired && (
            <div className="alert alert-error" style={{ margin: 0 }}>
              <AlertCircle size={18} style={{ flexShrink: 0 }} />
              <div>
                Your 10-minute hold has expired. The slot has been released.
                Please select a slot again.
              </div>
            </div>
          )}

          {/* Error Message */}
          {error && !isExpired && (
            <div className="alert alert-error" style={{ margin: 0 }}>
              <AlertCircle size={18} style={{ flexShrink: 0 }} />
              <div>{error}</div>
            </div>
          )}

          {/* Payment Gateway Notice (Integration Point) */}
          {paymentNotice && (
            <div
              className="alert alert-info"
              style={{
                margin: 0,
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.625rem',
              }}
            >
              <Info size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
              <div>
                <strong>{paymentNotice.title}:</strong> {paymentNotice.message}
              </div>
            </div>
          )}

          {/* Appointment Summary Box */}
          <div
            style={{
              backgroundColor: 'var(--slate-50)',
              border: '1px solid var(--slate-200)',
              borderRadius: 'var(--radius-lg)',
              padding: '1.125rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.875rem',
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
                <div
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    color: 'var(--slate-500)',
                    textTransform: 'uppercase',
                  }}
                >
                  Doctor &amp; Specialization
                </div>
                <div style={{ fontWeight: 700, color: 'var(--slate-900)' }}>
                  {doctor?.name || 'Selected Doctor'}
                </div>
                <div
                  style={{
                    fontSize: '0.8125rem',
                    color: 'var(--primary-700)',
                  }}
                >
                  {doctor?.specialization || 'General Medicine'}
                </div>
                <div style={{ marginTop: '0.25rem' }}>
                  <DoctorRatingBadge ratingSummary={doctor?.ratingSummary} size={13} />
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
                <div
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    color: 'var(--slate-500)',
                    textTransform: 'uppercase',
                  }}
                >
                  Hospital Location
                </div>
                <div style={{ fontWeight: 700, color: 'var(--slate-900)' }}>
                  {hospital?.name || 'Selected Hospital'}
                </div>
                {hospital?.address && (
                  <div
                    style={{
                      fontSize: '0.8125rem',
                      color: 'var(--slate-500)',
                    }}
                  >
                    {hospital.address}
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
                <div
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    color: 'var(--slate-500)',
                    textTransform: 'uppercase',
                  }}
                >
                  Reserved Date &amp; Slot
                </div>
                <div style={{ fontWeight: 700, color: 'var(--slate-900)' }}>
                  {formattedDate}
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.375rem',
                    fontSize: '0.875rem',
                    color: 'var(--success-700)',
                    fontWeight: 600,
                  }}
                >
                  <Clock size={14} />
                  <span>{formattedSlotTime}</span>
                </div>
              </div>
            </div>

            {/* Locked Consultation Fee */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingTop: '0.625rem',
                borderTop: '1px dashed var(--slate-200)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--slate-600)', fontSize: '0.875rem', fontWeight: 600 }}>
                <IndianRupee size={15} style={{ color: 'var(--primary-700)' }} />
                <span>Consultation Fee (Locked)</span>
              </div>
              <div style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--primary-700)' }}>
                {formatFeeDisplay(lockedAmount)}
              </div>
            </div>
          </div>

          {/* Patient Details Form Section */}
          <div
            style={{
              backgroundColor: '#ffffff',
              border: '1px solid var(--slate-200)',
              borderRadius: 'var(--radius-lg)',
              padding: '1.125rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <User size={18} style={{ color: 'var(--primary-600)' }} />
              <h4
                style={{
                  fontSize: '0.9375rem',
                  fontWeight: 700,
                  color: 'var(--slate-900)',
                  margin: 0,
                }}
              >
                Patient Details
              </h4>
            </div>

            <p
              style={{
                fontSize: '0.8125rem',
                color: 'var(--slate-500)',
                margin: 0,
                lineHeight: 1.4,
              }}
            >
              Booking account: <strong>{patient?.name}</strong> (
              <span className="code-chip" style={{ fontSize: '0.75rem' }}>
                {patient?.id?.slice(-8) || 'ID'}
              </span>
              ). You can book for yourself or enter another person's name below.
            </p>

            {/* Editable Patient Full Name (Mandatory) */}
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label
                className="form-label"
                htmlFor="patient-full-name"
                style={{ fontSize: '0.8125rem' }}
              >
                Patient Full Name{' '}
                <span style={{ color: 'var(--danger-500)' }}>*</span>
              </label>
              <input
                id="patient-full-name"
                type="text"
                className="form-input"
                value={patientName}
                onChange={(e) => {
                  setPatientName(e.target.value);
                  if (nameError) setNameError(null);
                }}
                placeholder="Enter patient full name"
                required
                disabled={submitting || isExpired}
              />
              {nameError && (
                <span
                  style={{
                    fontSize: '0.75rem',
                    color: 'var(--danger-600)',
                    marginTop: '0.25rem',
                    display: 'block',
                    fontWeight: 600,
                  }}
                >
                  {nameError}
                </span>
              )}
            </div>

            {/* Optional Issue Description */}
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label
                className="form-label"
                htmlFor="patient-issue-description"
                style={{
                  fontSize: '0.8125rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.375rem',
                }}
              >
                <FileText size={14} style={{ color: 'var(--slate-400)' }} />
                <span>Issue Description</span>
                <span
                  style={{
                    color: 'var(--slate-400)',
                    fontWeight: 400,
                    fontSize: '0.75rem',
                  }}
                >
                  (Optional)
                </span>
              </label>
              <textarea
                id="patient-issue-description"
                className="form-input"
                rows={3}
                value={issueDescription}
                onChange={(e) => setIssueDescription(e.target.value)}
                placeholder="Briefly describe any symptoms, medical concerns, or notes for the doctor..."
                disabled={submitting || isExpired}
                style={{ resize: 'vertical', fontSize: '0.875rem' }}
              />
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
                onClick={handleProceedToPayment}
                disabled={submitting || releasing || isExpired}
                style={{
                  minWidth: '180px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.375rem',
                }}
              >
                <CreditCard size={16} />
                <span>
                  {submitting ? 'Validating...' : 'Proceed to Payment'}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
}
