import React, { useId, useRef, useState } from 'react';
import { Star } from 'lucide-react';
import '../reviews.css';

export const RATING_LABELS = {
  1: 'Very Poor',
  2: 'Poor',
  3: 'Average',
  4: 'Good',
  5: 'Excellent',
};

const STAR_VALUES = [1, 2, 3, 4, 5];

/**
 * Accessible interactive 1-5 star rating input with desktop hover preview,
 * touch support, radio-group semantics, and arrow-key navigation.
 * Starts unselected by default (NO preselected value).
 */
export default function InteractiveStarRating({
  value = null,
  onChange,
  disabled = false,
  name,
  id,
  legend = 'Your rating',
  required = true,
  size = 26,
  ariaDescribedBy,
  className = '',
}) {
  const generatedId = useId();
  const groupName = name || `star-rating-${generatedId}`;
  const legendId = `${generatedId}-legend`;
  const [hoverValue, setHoverValue] = useState(null);
  const inputRefs = useRef({});

  const selectedValue =
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5
      ? value
      : null;

  const activeDisplayValue = hoverValue ?? selectedValue ?? 0;

  const selectRating = (nextValue) => {
    if (disabled) return;
    if (typeof onChange === 'function') {
      onChange(nextValue);
    }
  };

  const focusAndSelect = (targetStar) => {
    selectRating(targetStar);
    const targetInput = inputRefs.current[targetStar];
    if (targetInput && typeof targetInput.focus === 'function') {
      targetInput.focus();
    }
  };

  const handleKeyDown = (event, currentStar) => {
    if (disabled) return;

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      const next = currentStar >= 5 ? 1 : currentStar + 1;
      focusAndSelect(next);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      const prev = currentStar <= 1 ? 5 : currentStar - 1;
      focusAndSelect(prev);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusAndSelect(1);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusAndSelect(5);
    }
  };

  return (
    <fieldset
      id={id}
      className={`review-star-field ${className}`.trim()}
      disabled={disabled}
      aria-describedby={ariaDescribedBy}
    >
      <legend id={legendId} className="review-star-field-legend">
        {legend}
        {required && <span aria-hidden="true"> *</span>}
      </legend>

      <div className="review-star-interactive-row">
        <div
          className="review-star-options"
          role="radiogroup"
          aria-labelledby={legendId}
          aria-required={required}
          onMouseLeave={() => setHoverValue(null)}
        >
          {STAR_VALUES.map((star) => {
            const isChecked = selectedValue === star;
            const isPreview = hoverValue !== null && star <= hoverValue;
            const isFilled =
              hoverValue !== null
                ? star <= hoverValue
                : selectedValue !== null && star <= selectedValue;

            const iconClass = isPreview
              ? 'review-star-icon--preview'
              : isFilled
              ? 'review-star-icon--active'
              : 'review-star-icon--inactive';

            const labelText = `${star} ${star === 1 ? 'star' : 'stars'} - ${RATING_LABELS[star]}`;

            return (
              <label
                key={star}
                className={[
                  disabled ? 'is-disabled' : '',
                  isChecked ? 'is-selected-target' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onMouseEnter={() => {
                  if (!disabled) setHoverValue(star);
                }}
                title={labelText}
              >
                <input
                  ref={(el) => {
                    inputRefs.current[star] = el;
                  }}
                  type="radio"
                  name={groupName}
                  value={star}
                  checked={isChecked}
                  onChange={() => selectRating(star)}
                  onKeyDown={(event) => handleKeyDown(event, star)}
                  disabled={disabled}
                  aria-label={labelText}
                />
                <Star
                  size={size}
                  strokeWidth={1.75}
                  fill={isFilled ? 'currentColor' : 'none'}
                  className={iconClass}
                  aria-hidden="true"
                />
              </label>
            );
          })}
        </div>

        <span
          className={`review-rating-description ${
            activeDisplayValue === 0 ? 'is-placeholder' : ''
          }`.trim()}
          aria-live="polite"
        >
          {activeDisplayValue > 0
            ? `${activeDisplayValue} — ${RATING_LABELS[activeDisplayValue]}`
            : 'Select a rating'}
        </span>
      </div>
    </fieldset>
  );
}
