import React from 'react';
import StarRating from './StarRating.jsx';
import '../reviews.css';

/**
 * Sorts doctors with Highest Rated first:
 * - Rated doctors before unrated doctors
 * - Higher averageRating first
 * - Tie-break by higher totalReviews
 * - Unrated doctors sorted alphabetically by name
 */
export function sortDoctorsByRating(doctors = []) {
  return [...doctors].sort((a, b) => {
    const aSummary = a?.ratingSummary;
    const bSummary = b?.ratingSummary;
    const aRated =
      Boolean(aSummary) &&
      Number(aSummary.totalReviews || 0) > 0 &&
      typeof aSummary.averageRating === 'number';
    const bRated =
      Boolean(bSummary) &&
      Number(bSummary.totalReviews || 0) > 0 &&
      typeof bSummary.averageRating === 'number';

    if (aRated !== bRated) {
      return aRated ? -1 : 1;
    }

    if (aRated && bRated) {
      if (bSummary.averageRating !== aSummary.averageRating) {
        return bSummary.averageRating - aSummary.averageRating;
      }
      if (bSummary.totalReviews !== aSummary.totalReviews) {
        return bSummary.totalReviews - aSummary.totalReviews;
      }
    }

    return String(a?.name || '').localeCompare(String(b?.name || ''));
  });
}

/**
 * Compact rating badge reusing StarRating.
 * Displays "4.8 ★ (124 reviews)" when rated, or "Not rated yet" when unrated.
 * Never shows a fake 5 stars or 0 stars.
 */
export default function DoctorRatingBadge({
  ratingSummary = null,
  size = 14,
  showStars = true,
  className = '',
}) {
  const totalReviews = Number(ratingSummary?.totalReviews || 0);
  const averageRating = ratingSummary?.averageRating;
  const isRated =
    totalReviews > 0 &&
    typeof averageRating === 'number' &&
    Number.isFinite(averageRating);

  if (!isRated) {
    return (
      <span
        className={`review-muted ${className}`.trim()}
        style={{ fontSize: '0.8rem', fontStyle: 'italic' }}
      >
        Not rated yet
      </span>
    );
  }

  return (
    <span
      className={`review-rating ${className}`.trim()}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.35rem',
        fontSize: '0.8125rem',
        color: '#123f37',
        fontWeight: 600,
      }}
    >
      {showStars && <StarRating rating={averageRating} size={size} />}
      <span>
        {averageRating.toFixed(1)} ★ ({totalReviews}{' '}
        {totalReviews === 1 ? 'review' : 'reviews'})
      </span>
    </span>
  );
}
