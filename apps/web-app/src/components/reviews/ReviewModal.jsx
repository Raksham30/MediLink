import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import ReviewForm from './ReviewForm.jsx';
import '../reviews.css';

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export function getDoctorInitials(name) {
  if (typeof name !== 'string' || !name.trim()) return 'DR';
  const cleaned = name.replace(/^\s*dr\.?\s+/i, '').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'DR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatConsultationDate(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Accessible review prompt modal with doctor metadata, initials avatar fallback,
 * focus trap, Escape-to-close, and embedded ReviewForm.
 */
export default function ReviewModal({
  isOpen = false,
  onClose,
  onMaybeLater,
  onSubmit,
  doctor = null,
  doctorName,
  specialization,
  hospitalName,
  hospital,
  doctorAvatarUrl,
  consultationDate,
  initialRating = null,
  initialFeedback = '',
  isCaregiverReview = false,
  isSubmitting = false,
  error = null,
  requireConsent = true,
  consentNoticeText,
  consentCheckboxLabel,
}) {
  const headingId = useId();
  const metaId = useId();
  const dialogRef = useRef(null);
  const previousFocusRef = useRef(null);
  const [imageError, setImageError] = useState(false);

  const resolvedName = doctor?.name || doctorName || 'Doctor';
  const resolvedSpecialization = doctor?.specialization || specialization || '';
  const resolvedHospital =
    doctor?.hospitalName || doctor?.hospital || hospitalName || hospital || '';
  const resolvedAvatarUrl = doctor?.avatarUrl || doctorAvatarUrl || '';
  const resolvedDate = formatConsultationDate(consultationDate);
  const initials = getDoctorInitials(resolvedName);

  useEffect(() => {
    setImageError(false);
  }, [resolvedAvatarUrl, isOpen]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined;

    previousFocusRef.current = document.activeElement;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const focusTimer = setTimeout(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusables = dialog.querySelectorAll(FOCUSABLE_SELECTOR);
      if (focusables.length > 0 && typeof focusables[0].focus === 'function') {
        focusables[0].focus();
      } else if (typeof dialog.focus === 'function') {
        dialog.focus();
      }
    }, 0);

    return () => {
      clearTimeout(focusTimer);
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      const prev = previousFocusRef.current;
      if (prev && typeof prev.focus === 'function') {
        prev.focus();
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (!isSubmitting && typeof onClose === 'function') {
          event.preventDefault();
          onClose();
        }
        return;
      }

      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;

      const focusables = Array.from(dialog.querySelectorAll(FOCUSABLE_SELECTOR));
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      if (event.shiftKey) {
        if (document.activeElement === first || !dialog.contains(document.activeElement)) {
          event.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !dialog.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const handleBackdropClick = (event) => {
    if (event.target === event.currentTarget && !isSubmitting && typeof onClose === 'function') {
      onClose();
    }
  };

  const handleMaybeLater = () => {
    if (isSubmitting) return;
    if (typeof onMaybeLater === 'function') {
      onMaybeLater();
    } else if (typeof onClose === 'function') {
      onClose();
    }
  };

  const modalNode = (
    <div className="review-modal-backdrop" onClick={handleBackdropClick}>
      <div
        ref={dialogRef}
        className="review-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        aria-describedby={metaId}
        tabIndex={-1}
      >
        <button
          type="button"
          className="review-dialog-close"
          onClick={() => {
            if (!isSubmitting && typeof onClose === 'function') onClose();
          }}
          disabled={isSubmitting}
          aria-label="Close"
        >
          <X size={20} aria-hidden="true" />
        </button>

        <h2 id={headingId}>How was your consultation?</h2>
        {isCaregiverReview && (
          <div style={{ marginBottom: '0.65rem' }}>
            <span className="review-edited-badge">Caregiver review</span>
          </div>
        )}

        <div id={metaId} className="review-person">
          {resolvedAvatarUrl && !imageError ? (
            <img
              src={resolvedAvatarUrl}
              alt={resolvedName}
              className="review-avatar"
              onError={() => setImageError(true)}
            />
          ) : (
            <span className="review-avatar" aria-hidden="true">
              {initials}
            </span>
          )}

          <div>
            <p className="review-person-name">{resolvedName}</p>
            {(resolvedSpecialization || resolvedHospital) && (
              <p className="review-muted">
                {[resolvedSpecialization, resolvedHospital].filter(Boolean).join(' • ')}
              </p>
            )}
            {resolvedDate && (
              <p className="review-muted">Consultation on {resolvedDate}</p>
            )}
          </div>
        </div>

        <ReviewForm
          initialRating={initialRating}
          initialFeedback={initialFeedback}
          onSubmit={onSubmit}
          onCancel={handleMaybeLater}
          showCancel
          submitLabel="Submit Review"
          cancelLabel="Maybe Later"
          isSubmitting={isSubmitting}
          error={error}
          requireConsent={requireConsent}
          consentNoticeText={consentNoticeText}
          consentCheckboxLabel={consentCheckboxLabel}
        />
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalNode, document.body);
  }

  return modalNode;
}
