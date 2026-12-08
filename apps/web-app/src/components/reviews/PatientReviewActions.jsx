import React from 'react';
import StarRating from './StarRating.jsx';
import '../reviews.css';

/**
 * Mirrors backend eligibility rules for showing review actions in appointment history.
 * Non-eligible appointments (scheduled/upcoming, cancelled, no_show, pending payment,
 * refunded, or consultation in progress) must show no review actions.
 */
export function isAppointmentEligibleForReview(appointment) {
  if (!appointment || typeof appointment !== 'object') return false;
  if (appointment.status !== 'completed') return false;
  if (appointment.consultationFinalized === false) return false;
  if (
    appointment.paymentStatus === 'pending' ||
    appointment.paymentStatus === 'refunded'
  ) {
    return false;
  }
  return true;
}

/**
 * Renders per-appointment review actions in the patient's appointment history:
 * - Already reviewed: StarRating, optional "Edited" badge, View / Edit / Delete buttons
 * - Completed + unreviewed: "Write a Review" button (works even if auto-popup was dismissed)
 * - Non-eligible: renders nothing
 */
export default function PatientReviewActions({
  appointment,
  review = null,
  doctorMeta = null,
  onWriteReview,
  onViewReview,
  onEditReview,
  onDeleteReview,
  className = '',
}) {
  if (review) {
    const isEdited = Boolean(review.isEdited || review.editedAt);
    return (
      <div className={`review-history-actions ${className}`.trim()}>
        <span className="review-rating">
          <StarRating rating={review.rating} size={15} />
          {isEdited && (
            <span className="review-edited-badge">Edited</span>
          )}
        </span>

        <button
          type="button"
          className="review-link"
          onClick={() => onViewReview?.(review, appointment, doctorMeta)}
        >
          View Review
        </button>
        <button
          type="button"
          className="review-link"
          onClick={() => onEditReview?.(review, appointment, doctorMeta)}
        >
          Edit Review
        </button>
        <button
          type="button"
          className="review-link"
          style={{ color: '#a1192e' }}
          onClick={() => onDeleteReview?.(review, appointment, doctorMeta)}
        >
          Delete Review
        </button>
      </div>
    );
  }

  if (!isAppointmentEligibleForReview(appointment)) {
    return null;
  }

  return (
    <div className={`review-history-actions ${className}`.trim()}>
      <button
        type="button"
        className="btn btn-outline-primary btn-sm"
        style={{
          padding: '0.25rem 0.625rem',
          fontSize: '0.75rem',
          fontWeight: 600,
        }}
        onClick={() => onWriteReview?.(appointment, doctorMeta)}
      >
        Write a Review
      </button>
    </div>
  );
}
