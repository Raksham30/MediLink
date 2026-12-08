import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import StarRating from './StarRating.jsx';
import ReviewForm from './ReviewForm.jsx';
import { formatConsultationDate, getDoctorInitials } from './ReviewModal.jsx';
import '../reviews.css';

function ModalShell({ isOpen, onClose, labelledBy, disabled = false, children }) {
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !disabled && typeof onClose === 'function') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, disabled, onClose]);

  if (!isOpen) return null;

  const content = (
    <div
      className="review-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !disabled && typeof onClose === 'function') {
          onClose();
        }
      }}
    >
      <div
        className="review-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
      >
        <button
          type="button"
          className="review-dialog-close"
          onClick={() => {
            if (!disabled && typeof onClose === 'function') onClose();
          }}
          disabled={disabled}
          aria-label="Close"
        >
          <X size={20} aria-hidden="true" />
        </button>
        {children}
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body);
  }
  return content;
}

export function ViewReviewModal({ isOpen, onClose, review, doctorMeta, appointment }) {
  if (!isOpen || !review) return null;

  const doctorName = review.doctorName || doctorMeta?.doctorName || 'Doctor';
  const specialization = review.specialization || doctorMeta?.specialization || '';
  const hospitalName = review.hospitalName || doctorMeta?.hospitalName || '';
  const dateLabel = formatConsultationDate(
    review.editedAt || review.publishedAt || appointment?.date
  );
  const isEdited = Boolean(review.isEdited || review.editedAt);

  return (
    <ModalShell isOpen={isOpen} onClose={onClose} labelledBy="view-review-heading">
      <h2 id="view-review-heading">Your Consultation Review</h2>
      <div className="review-person">
        <span className="review-avatar" aria-hidden="true">
          {getDoctorInitials(doctorName)}
        </span>
        <div>
          <p className="review-person-name">{doctorName}</p>
          {(specialization || hospitalName) && (
            <p className="review-muted">
              {[specialization, hospitalName].filter(Boolean).join(' • ')}
            </p>
          )}
          {dateLabel && (
            <p className="review-muted">
              {isEdited ? `Edited on ${dateLabel}` : `Published on ${dateLabel}`}
            </p>
          )}
        </div>
      </div>

      <div className="review-rating" style={{ marginBottom: '0.75rem' }}>
        <StarRating rating={review.rating} showValue />
        {isEdited && <span className="review-edited-badge">Edited</span>}
      </div>

      <div className="review-feedback" style={{ color: '#183c35' }}>
        {review.feedback ? (
          review.feedback
        ) : (
          <span className="review-muted">No written feedback provided.</span>
        )}
      </div>

      <div className="review-form-actions" style={{ marginTop: '1rem' }}>
        <button type="button" className="review-btn review-btn-secondary" onClick={onClose}>
          Close
        </button>
      </div>
    </ModalShell>
  );
}

export function EditReviewModal({
  isOpen,
  onClose,
  review,
  doctorMeta,
  onSubmit,
  isSubmitting = false,
  error = null,
}) {
  if (!isOpen || !review) return null;

  const doctorName = review.doctorName || doctorMeta?.doctorName || 'Doctor';
  const specialization = review.specialization || doctorMeta?.specialization || '';
  const hospitalName = review.hospitalName || doctorMeta?.hospitalName || '';

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="edit-review-heading"
      disabled={isSubmitting}
    >
      <h2 id="edit-review-heading">Edit Your Review</h2>
      <div className="review-person">
        <span className="review-avatar" aria-hidden="true">
          {getDoctorInitials(doctorName)}
        </span>
        <div>
          <p className="review-person-name">{doctorName}</p>
          {(specialization || hospitalName) && (
            <p className="review-muted">
              {[specialization, hospitalName].filter(Boolean).join(' • ')}
            </p>
          )}
        </div>
      </div>

      <ReviewForm
        initialRating={review.rating}
        initialFeedback={review.feedback || ''}
        requireConsent={false}
        onSubmit={onSubmit}
        onCancel={onClose}
        showCancel
        submitLabel="Save Changes"
        submittingLabel="Saving..."
        cancelLabel="Cancel"
        isSubmitting={isSubmitting}
        error={error}
      />
    </ModalShell>
  );
}

export function DeleteReviewModal({
  isOpen,
  onClose,
  onConfirm,
  review,
  doctorMeta,
  isDeleting = false,
  error = null,
}) {
  if (!isOpen || !review) return null;

  const doctorName = review.doctorName || doctorMeta?.doctorName || 'Doctor';

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="delete-review-heading"
      disabled={isDeleting}
    >
      <h2 id="delete-review-heading">Delete Review?</h2>
      <p style={{ color: '#183c35', marginBottom: '1rem', lineHeight: 1.5 }}>
        Are you sure you want to delete your review for <strong>{doctorName}</strong>? This
        action cannot be undone.
      </p>

      {error && (
        <div className="review-error" role="alert" style={{ marginBottom: '0.85rem' }}>
          {error}
        </div>
      )}

      <div className="review-form-actions">
        <button
          type="button"
          className="review-btn review-btn-secondary"
          onClick={onClose}
          disabled={isDeleting}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-danger"
          onClick={onConfirm}
          disabled={isDeleting}
        >
          {isDeleting ? 'Deleting...' : 'Delete Review'}
        </button>
      </div>
    </ModalShell>
  );
}
