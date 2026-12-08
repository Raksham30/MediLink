import React from 'react';
import { Star } from 'lucide-react';
import '../reviews.css';

/**
 * Read-only star rating display supporting fractional averages (e.g., 4.3 / 5).
 */
export default function StarRating({
  rating = null,
  max = 5,
  size = 18,
  showValue = false,
  reviewCount = null,
  ariaLabel,
  className = '',
}) {
  const hasRating = typeof rating === 'number' && Number.isFinite(rating);
  const clamped = hasRating ? Math.max(0, Math.min(max, rating)) : 0;
  const formattedValue = hasRating ? clamped.toFixed(1) : null;

  const computedAriaLabel =
    ariaLabel ||
    (hasRating
      ? `${formattedValue} out of ${max} stars${
          typeof reviewCount === 'number' ? `, based on ${reviewCount} reviews` : ''
        }`
      : 'No ratings yet');

  const stars = Array.from({ length: max }, (_, index) => {
    const starNumber = index + 1;
    const fillFraction = hasRating
      ? Math.max(0, Math.min(1, clamped - (starNumber - 1)))
      : 0;
    const fillPercent = Math.round(fillFraction * 100);

    return (
      <span key={starNumber} className="review-star-slot" aria-hidden="true">
        <Star
          size={size}
          strokeWidth={1.75}
          className="review-star-empty"
        />
        {fillPercent > 0 && (
          <span
            className="review-star-fill"
            style={{ width: `${fillPercent}%` }}
          >
            <Star
              size={size}
              strokeWidth={1.75}
              fill="currentColor"
            />
          </span>
        )}
      </span>
    );
  });

  return (
    <span
      className={`review-star-rating ${className}`.trim()}
      role="img"
      aria-label={computedAriaLabel}
    >
      <span className="review-stars">{stars}</span>
      {showValue && hasRating && (
        <span className="review-star-value">{formattedValue}</span>
      )}
      {typeof reviewCount === 'number' && (
        <span className="review-star-count">
          ({reviewCount} {reviewCount === 1 ? 'review' : 'reviews'})
        </span>
      )}
    </span>
  );
}
