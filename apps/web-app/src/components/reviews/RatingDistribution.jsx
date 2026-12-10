import React from 'react';
import '../reviews.css';

const STAR_LEVELS = [5, 4, 3, 2, 1];

/**
 * Horizontal rating distribution bars for 5 down to 1 stars with counts and percentages.
 */
export default function RatingDistribution({
  distribution = {},
  selectedRating = '',
  onSelectRating,
  className = '',
}) {
  return (
    <div
      className={`review-distribution ${className}`.trim()}
      aria-label="Rating distribution"
    >
      {STAR_LEVELS.map((star) => {
        const entry = distribution?.[star] || distribution?.[String(star)] || {};
        const count = typeof entry.count === 'number' ? entry.count : 0;
        const percentage =
          typeof entry.percentage === 'number' ? entry.percentage : 0;
        const isSelected = String(selectedRating) === String(star);

        return (
          <div key={star}>
            {typeof onSelectRating === 'function' ? (
              <button
                type="button"
                className="review-link"
                onClick={() => onSelectRating(isSelected ? '' : String(star))}
                aria-pressed={isSelected}
                style={{
                  textAlign: 'left',
                  fontWeight: isSelected ? 800 : 600,
                  textDecoration: isSelected ? 'underline' : 'none',
                }}
              >
                {star} {star === 1 ? 'star' : 'stars'}
              </button>
            ) : (
              <span className="review-muted" style={{ fontWeight: 600 }}>
                {star} {star === 1 ? 'star' : 'stars'}
              </span>
            )}

            <progress
              value={percentage}
              max={100}
              aria-label={`${star} stars: ${count} reviews (${percentage}%)`}
            />

            <span className="review-muted" style={{ textAlign: 'right' }}>
              {count} ({percentage}%)
            </span>
          </div>
        );
      })}
    </div>
  );
}
