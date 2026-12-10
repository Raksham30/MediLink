import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { authFetch } from '../utils/api';
import { formatFeeDisplay } from '../utils/currency';
import { setWorkflowBlocked } from '../utils/reviewBlocking';
import { DoctorRatingBadge } from './reviews/index.js';
import {
  FAMILY_RELATIONSHIPS,
  createFamilyMember,
  listFamilyMembers,
} from '../utils/familyMembersApi.js';
import { AUTHORIZATION_LABEL } from './FamilyMemberModal.jsx';
import MedicalReportSelector from './medical/MedicalReportSelector.jsx';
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
  initialDependent = null,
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
  const [patientType, setPatientType] = useState(
    initialDependent ? 'DEPENDENT' : hold?.patientType || 'SELF'
  );
  const [familyMembers, setFamilyMembers] = useState([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [selectedDependentId, setSelectedDependentId] = useState(
    initialDependent?.id || hold?.dependentId || ''
  );
  const [addingNewMember, setAddingNewMember] = useState(false);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRelationship, setNewMemberRelationship] = useState('Mother');
  const [newMemberPhone, setNewMemberPhone] = useState('');
  const [newMemberAuthorized, setNewMemberAuthorized] = useState(false);

  const [patientName, setPatientName] = useState(
    hold?.patientName || patient?.name || ''
  );
  const [issueDescription, setIssueDescription] = useState(
    hold?.issueDescription || ''
  );
  const [nameError, setNameError] = useState(null);
  const [shareReportsEnabled, setShareReportsEnabled] = useState(false);
  const [selectedReportIds, setSelectedReportIds] = useState([]);
  const [selectedReportsMeta, setSelectedReportsMeta] = useState([]);
  const [shareConsent, setShareConsent] = useState(false);

  // Clear report selection and require consent again whenever selected patient changes
  useEffect(() => {
    setSelectedReportIds([]);
    setSelectedReportsMeta([]);
    setShareConsent(false);
  }, [patientType, selectedDependentId]);

  // Load saved Friends & Family profiles when modal opens
  useEffect(() => {
    if (!isOpen || !accessToken) return;
    let active = true;
    setLoadingMembers(true);
    listFamilyMembers({ status: 'ACTIVE' }, { accessToken, refreshAccessToken })
      .then((res) => {
        if (!active) return;
        const list = res?.familyMembers || [];
        setFamilyMembers(list);
        if (initialDependent?.id) {
          setPatientType('DEPENDENT');
          setSelectedDependentId(initialDependent.id);
        }
      })
      .catch(() => {
        // Non-blocking: user can still book for self or add new member
      })
      .finally(() => {
        if (active) setLoadingMembers(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, accessToken]);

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

    // 1. Validate identity selection (SELF vs DEPENDENT)
    let resolvedDependentId = selectedDependentId;
    let resolvedPatientName = patientName.trim();

    if (patientType === 'SELF') {
      if (!resolvedPatientName) {
        setNameError('Patient name is required and cannot be empty.');
        return;
      }
    } else {
      if (!addingNewMember && !resolvedDependentId) {
        setNameError('Please select a family member or add a new one.');
        return;
      }
      if (addingNewMember) {
        if (!newMemberName.trim()) {
          setNameError('Family member full name is required.');
          return;
        }
        if (!newMemberPhone.trim()) {
          setNameError('Family member contact phone number is required.');
          return;
        }
        if (!newMemberAuthorized) {
          setNameError(`Please confirm: "${AUTHORIZATION_LABEL}".`);
          return;
        }
      }
    }

    if (shareReportsEnabled && selectedReportIds.length > 0 && !shareConsent) {
      setError('Please confirm consent to share your selected medical reports.');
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
      if (patientType === 'DEPENDENT' && addingNewMember) {
        const createdRes = await createFamilyMember(
          {
            fullName: newMemberName.trim(),
            relationship: newMemberRelationship,
            phoneNumber: newMemberPhone.trim(),
            authorizationConfirmed: true,
          },
          { accessToken, refreshAccessToken }
        );
        const createdMember = createdRes?.familyMember;
        if (!createdMember?.id) {
          throw new Error('Could not save the new family member profile.');
        }
        resolvedDependentId = createdMember.id;
        resolvedPatientName = createdMember.fullName;
        setFamilyMembers((prev) => [createdMember, ...prev]);
        setSelectedDependentId(createdMember.id);
        setAddingNewMember(false);
      } else if (patientType === 'DEPENDENT') {
        const chosen = familyMembers.find((m) => m.id === resolvedDependentId);
        resolvedPatientName = chosen?.fullName || resolvedPatientName;
      }

      // Validate patient details and hold status against the backend integration point
      const res = await authFetch(
        `${APPOINTMENT_API_URL}/api/appointments/slots/hold/${hold.holdId}/checkout`,
        {
          method: 'POST',
          body: JSON.stringify({
            patientId: patient?.id,
            patientType,
            dependentId: patientType === 'DEPENDENT' ? resolvedDependentId : null,
            patientName: resolvedPatientName,
            issueDescription: issueDescription.trim(),
            sharedReportIds:
              shareReportsEnabled && selectedReportIds.length > 0
                ? selectedReportIds
                : [],
            shareConsent:
              shareReportsEnabled && selectedReportIds.length > 0
                ? shareConsent
                : false,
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
        patientType: data.data.patientType || patientType,
        dependentId: data.data.dependentId || null,
        patientSnapshot: data.data.patientSnapshot || null,
        patientName: data.data.patientName || resolvedPatientName,
        issueDescription: issueDescription.trim(),
        sharedReportIds: data.data.pendingSharedReportIds || [],
        sharedReportsMeta:
          shareReportsEnabled && selectedReportIds.length > 0
            ? selectedReportsMeta
            : [],
        shareConsentGiven: Boolean(data.data.shareConsentGivenAt),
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
                {hospital?.isDemo && (
                  <div
                    style={{
                      marginTop: '6px',
                      padding: '6px 10px',
                      borderRadius: '8px',
                      backgroundColor: '#fef3c7',
                      color: '#b45309',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                    }}
                  >
                    This is a demonstration hospital. Appointments are for testing purposes only and do not provide real medical services.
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
                Who is this appointment for?
              </h4>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
              <button
                type="button"
                className={`btn btn-sm ${patientType === 'SELF' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setPatientType('SELF');
                  setAddingNewMember(false);
                  setNameError(null);
                }}
              >
                Myself
              </button>
              <button
                type="button"
                className={`btn btn-sm ${patientType === 'DEPENDENT' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setPatientType('DEPENDENT');
                  setNameError(null);
                  if (familyMembers.length === 0) {
                    setAddingNewMember(true);
                  }
                }}
              >
                Someone Else
              </button>
            </div>

            {patientType === 'DEPENDENT' && (
              <div
                style={{
                  background: 'var(--slate-50)',
                  border: '1px solid var(--slate-200)',
                  borderRadius: 'var(--radius-md)',
                  padding: '0.85rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.65rem',
                }}
              >
                {loadingMembers ? (
                  <div style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>
                    Loading saved family members...
                  </div>
                ) : (
                  <>
                    {familyMembers.length > 0 && !addingNewMember && (
                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label" htmlFor="booking-dependent-select">
                          Select Family Member or Friend
                        </label>
                        <select
                          id="booking-dependent-select"
                          className="form-select"
                          value={selectedDependentId}
                          onChange={(e) => {
                            setSelectedDependentId(e.target.value);
                            setNameError(null);
                          }}
                        >
                          <option value="">-- Choose a saved profile --</option>
                          {familyMembers.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.fullName} ({m.relationship}) — {m.phoneNumber}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <button
                        type="button"
                        className="review-link"
                        style={{ fontSize: '0.8125rem' }}
                        onClick={() => {
                          setAddingNewMember((prev) => !prev);
                          setNameError(null);
                        }}
                      >
                        {addingNewMember
                          ? familyMembers.length > 0
                            ? '← Pick from saved members'
                            : 'Cancel new profile'
                          : '+ Add a new family member'}
                      </button>
                      <span style={{ fontSize: '0.75rem', color: 'var(--slate-500)' }}>
                        No separate account needed
                      </span>
                    </div>

                    {addingNewMember && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginTop: '0.25rem' }}>
                        <input
                          type="text"
                          className="form-input"
                          placeholder="Full Name *"
                          value={newMemberName}
                          onChange={(e) => setNewMemberName(e.target.value)}
                        />
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                          <select
                            className="form-select"
                            value={newMemberRelationship}
                            onChange={(e) => setNewMemberRelationship(e.target.value)}
                          >
                            {FAMILY_RELATIONSHIPS.map((rel) => (
                              <option key={rel} value={rel}>
                                {rel}
                              </option>
                            ))}
                          </select>
                          <input
                            type="tel"
                            className="form-input"
                            placeholder="Contact Phone *"
                            value={newMemberPhone}
                            onChange={(e) => setNewMemberPhone(e.target.value)}
                          />
                        </div>
                        <label
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: '0.45rem',
                            fontSize: '0.8rem',
                            color: 'var(--primary-900)',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={newMemberAuthorized}
                            onChange={(e) => setNewMemberAuthorized(e.target.checked)}
                            style={{ marginTop: '0.2rem' }}
                          />
                          <span>{AUTHORIZATION_LABEL}</span>
                        </label>
                      </div>
                    )}

                    {nameError && (
                      <p style={{ fontSize: '0.75rem', color: 'var(--danger-600)', margin: 0, fontWeight: 500 }}>
                        {nameError}
                      </p>
                    )}
                  </>
                )}
              </div>
            )}

            {patientType === 'SELF' && (
              <>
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
                    {patient?.email || patient?.id?.slice(-8) || 'ID'}
                  </span>
                  ).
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
              </>
            )}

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

            <MedicalReportSelector
              patientType={patientType}
              dependentId={patientType === 'DEPENDENT' ? selectedDependentId : null}
              enabled={shareReportsEnabled}
              selectedReportIds={selectedReportIds}
              consentChecked={shareConsent}
              disabled={submitting || isExpired}
              onChange={(next) => {
                setShareReportsEnabled(next.enabled);
                setSelectedReportIds(next.selectedReportIds);
                setSelectedReportsMeta(next.selectedReports || []);
                setShareConsent(next.consentChecked);
              }}
            />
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
