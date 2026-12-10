import React from 'react';
import { ShieldCheck } from 'lucide-react';
import StarRating from './StarRating.jsx';
import '../reviews.css';

/**
 * Displays a doctor's aggregate rating, star visualization, review count,
 * and verified-appointment indicator. Never hardcodes numbers.
 */
export default function DoctorRatingSummary({
  summary = null,
  loading = false,
  className = '',
}) {
  if (loading && !summary) {
    return (
      <div className={`review-summary ${className}`.trim()} aria-busy="true">
        <span className="review-muted">Loading rating summary...</span>
      </div>
    );
  }

  const totalReviews =
    typeof summary?.totalReviews === 'number' ? summary.totalReviews : 0;
  const hasReviews = Boolean(summary?.hasReviews && totalReviews > 0);
  const averageRating =
    hasReviews && typeof summary?.averageRating === 'number'
      ? summary.averageRating
      : null;

  return (
    <div className={`review-summary ${className}`.trim()}>
      <div>
        {hasReviews && averageRating !== null ? (
          <>
            <strong style={{ color: '#123f37' }}>
              {averageRating.toFixed(1)} <span className="review-muted">/ 5</span>
            </strong>
            <StarRating rating={averageRating} size={20} />
            <p className="review-muted" style={{ marginTop: '0.35rem' }}>
              Based on {totalReviews} {totalReviews === 1 ? 'review' : 'reviews'}
            </p>
          </>
        ) : (
          <>
            <strong style={{ color: '#123f37', fontSize: '1.15rem' }}>
              No ratings yet
            </strong>
            <StarRating rating={null} size={20} />
            <p className="review-muted" style={{ marginTop: '0.35rem' }}>
              Based on {totalReviews} reviews
            </p>
          </>
        )}

        <p
          className="review-muted"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.3rem',
            marginTop: '0.35rem',
            color: '#155849',
            fontWeight: 600,
          }}
        >
          <ShieldCheck size={15} aria-hidden="true" />
          <span>Verified appointment reviews</span>
        </p>
      </div>
    </div>
  );
}
