import React, { useState } from 'react';
import { Flag, ShieldCheck } from 'lucide-react';
import StarRating from './StarRating.jsx';
import '../reviews.css';

export function getReviewerInitials(name) {
  if (typeof name !== 'string' || !name.trim()) return 'PT';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatReviewDate(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Public review card rendering only safe public fields as plain text.
 */
export default function DoctorReviewCard({
  review,
  onReport,
  className = '',
}) {
  const [avatarFailed, setAvatarFailed] = useState(false);
  if (!review) return null;

  const displayName = review.reviewerDisplayName || 'Patient';
  const avatarUrl = review.reviewerAvatarUrl || '';
  const publishedDate = formatReviewDate(review.publishedAt);
  const isEdited = Boolean(review.isEdited || review.editedAt);

  return (
    <article className={`review-card ${className}`.trim()}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '0.75rem',
          flexWrap: 'wrap',
        }}
      >
        <div className="review-person" style={{ marginBottom: 0 }}>
          {avatarUrl && !avatarFailed ? (
            <img
              src={avatarUrl}
              alt={displayName}
              className="review-avatar"
              onError={() => setAvatarFailed(true)}
            />
          ) : (
            <span className="review-avatar" aria-hidden="true">
              {getReviewerInitials(displayName)}
            </span>
          )}

          <div>
            <p className="review-person-name">{displayName}</p>
            <div className="review-rating">
              <StarRating rating={review.rating} size={15} />
              {review.isVerifiedAppointment && (
                <span
                  className="review-muted"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.2rem',
                    color: '#155849',
                    fontWeight: 600,
                  }}
                >
                  <ShieldCheck size={14} aria-hidden="true" />
                  <span>Verified Appointment</span>
                </span>
              )}
              {isEdited && <span className="review-edited-badge">Edited</span>}
            </div>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
          }}
        >
          {publishedDate && (
            <time
              className="review-muted"
              dateTime={String(review.publishedAt || '')}
            >
              {publishedDate}
            </time>
          )}
          {typeof onReport === 'function' && (
            <button
              type="button"
              className="review-link"
              onClick={() => onReport(review)}
              aria-label={`Report review by ${displayName}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.25rem',
                fontSize: '0.8rem',
                color: '#37675e',
              }}
            >
              <Flag size={13} aria-hidden="true" />
              <span>Report</span>
            </button>
          )}
        </div>
      </div>

      {typeof review.feedback === 'string' && review.feedback.trim() !== '' && (
        <p className="review-feedback">{review.feedback}</p>
      )}
    </article>
  );
}
