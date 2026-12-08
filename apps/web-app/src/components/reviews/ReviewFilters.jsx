import React, { useId } from 'react';
import '../reviews.css';

/**
 * Sort and star-rating filter controls for public doctor reviews.
 */
export default function ReviewFilters({
  sort = 'recent',
  ratingFilter = '',
  onSortChange,
  onRatingFilterChange,
  disabled = false,
  className = '',
}) {
  const sortId = useId();
  const filterId = useId();

  return (
    <div className={`review-controls ${className}`.trim()}>
      <label htmlFor={sortId} className="review-muted" style={{ fontWeight: 600 }}>
        Sort by:{' '}
        <select
          id={sortId}
          value={sort}
          onChange={(e) => onSortChange?.(e.target.value)}
          disabled={disabled}
        >
          <option value="recent">Most Recent</option>
          <option value="highest">Highest</option>
          <option value="lowest">Lowest</option>
        </select>
      </label>

      <label htmlFor={filterId} className="review-muted" style={{ fontWeight: 600 }}>
        Filter:{' '}
        <select
          id={filterId}
          value={ratingFilter}
          onChange={(e) => onRatingFilterChange?.(e.target.value)}
          disabled={disabled}
        >
          <option value="">All</option>
          <option value="5">5</option>
          <option value="4">4</option>
          <option value="3">3</option>
          <option value="2">2</option>
          <option value="1">1</option>
        </select>
      </label>
    </div>
  );
}
