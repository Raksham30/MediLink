import React, { useId, useRef, useState } from 'react';
import InteractiveStarRating from './InteractiveStarRating.jsx';
import '../reviews.css';

export const MAX_FEEDBACK_LENGTH = 1000;

export const DEFAULT_CONSENT_NOTICE =
  'Your rating, written feedback, and display name will be publicly visible on the doctor’s profile. Please do not include sensitive medical or personal information.';

export const DEFAULT_CONSENT_CHECKBOX_LABEL =
  'I understand and consent to my review being published publicly.';

const HTML_TAG_PATTERN = /<[^>]+>/;
const SCRIPT_URI_PATTERN = /(javascript:|vbscript:|data\s*:\s*text\/html|on\w+\s*=)/i;
const LINK_PATTERN = /(https?:\/\/|www\.)\S+/i;

export function validateFeedbackText(rawFeedback) {
  if (typeof rawFeedback !== 'string') {
    return { valid: true, feedback: '' };
  }
  const normalized = rawFeedback.replace(/\s+/g, ' ').trim();
  if (normalized.length > MAX_FEEDBACK_LENGTH) {
    return {
      valid: false,
      message: `Feedback cannot exceed ${MAX_FEEDBACK_LENGTH} characters.`,
    };
  }
  if (HTML_TAG_PATTERN.test(normalized) || SCRIPT_URI_PATTERN.test(normalized)) {
    return {
      valid: false,
      message: 'Feedback must be plain text and cannot contain HTML or script content.',
    };
  }
  if (LINK_PATTERN.test(normalized)) {
    return {
      valid: false,
      message: 'Links and URLs are not permitted in review feedback.',
    };
  }
  return { valid: true, feedback: normalized };
}

/**
 * Reusable review submission/edit form with star rating, optional plain-text
 * feedback (1000 char limit), public visibility consent, and double-submit protection.
 */
export default function ReviewForm({
  initialRating = null,
  initialFeedback = '',
  initialConsent = false,
  onSubmit,
  onCancel,
  submitLabel = 'Submit Review',
  submittingLabel = 'Submitting...',
  cancelLabel = 'Maybe Later',
  showCancel = false,
  requireConsent = true,
  consentNoticeText = DEFAULT_CONSENT_NOTICE,
  consentCheckboxLabel = DEFAULT_CONSENT_CHECKBOX_LABEL,
  isSubmitting: externalSubmitting = false,
  error: externalError = null,
  disabled = false,
  className = '',
}) {
  const formId = useId();
  const textareaId = `${formId}-feedback`;
  const counterId = `${formId}-counter`;
  const consentId = `${formId}-consent`;
  const errorId = `${formId}-error`;

  const [rating, setRating] = useState(
    typeof initialRating === 'number' &&
      Number.isInteger(initialRating) &&
      initialRating >= 1 &&
      initialRating <= 5
      ? initialRating
      : null
  );
  const [feedback, setFeedback] = useState(
    typeof initialFeedback === 'string' ? initialFeedback : ''
  );
  const [publicConsent, setPublicConsent] = useState(Boolean(initialConsent));
  const [internalSubmitting, setInternalSubmitting] = useState(false);
  const [localError, setLocalError] = useState(null);
  const submittingRef = useRef(false);

  const submitting = Boolean(externalSubmitting || internalSubmitting);
  const hasValidRating =
    typeof rating === 'number' && Number.isInteger(rating) && rating >= 1 && rating <= 5;
  const charCount = feedback.length;
  const isNearLimit = charCount >= 900 && charCount < MAX_FEEDBACK_LENGTH;
  const isAtOrOverLimit = charCount >= MAX_FEEDBACK_LENGTH;

  const isSubmitDisabled =
    disabled ||
    submitting ||
    !hasValidRating ||
    (requireConsent && !publicConsent) ||
    charCount > MAX_FEEDBACK_LENGTH;

  const displayError = localError || externalError;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submittingRef.current || submitting || disabled) return;

    setLocalError(null);

    if (!hasValidRating) {
      setLocalError('Please select a star rating before submitting.');
      return;
    }

    if (requireConsent && !publicConsent) {
      setLocalError('Please confirm public visibility consent before submitting.');
      return;
    }

    const validation = validateFeedbackText(feedback);
    if (!validation.valid) {
      setLocalError(validation.message);
      return;
    }

    if (typeof onSubmit !== 'function') return;

    submittingRef.current = true;
    setInternalSubmitting(true);
    try {
      await onSubmit({
        rating,
        feedback: validation.feedback,
        publicConsent: requireConsent ? publicConsent : undefined,
      });
    } catch (err) {
      // Preserve rating, feedback, and consent on failed submit
      setLocalError(err?.message || 'Failed to submit review. Please try again.');
    } finally {
      submittingRef.current = false;
      setInternalSubmitting(false);
    }
  };

  return (
    <form
      className={`review-form ${className}`.trim()}
      onSubmit={handleSubmit}
      noValidate
    >
      <InteractiveStarRating
        value={rating}
        onChange={(nextRating) => {
          setRating(nextRating);
          if (localError) setLocalError(null);
        }}
        disabled={disabled || submitting}
        required
      />

      <div className="review-form-field">
        <label htmlFor={textareaId} className="review-form-label">
          Written feedback <span className="review-muted">(optional)</span>
        </label>
        <textarea
          id={textareaId}
          className="review-textarea"
          value={feedback}
          onChange={(e) => {
            setFeedback(e.target.value);
            if (localError) setLocalError(null);
          }}
          placeholder="Share your experience with the doctor..."
          maxLength={MAX_FEEDBACK_LENGTH}
          rows={4}
          disabled={disabled || submitting}
          aria-describedby={counterId}
        />
        <div
          id={counterId}
          className={`review-character-count ${
            isAtOrOverLimit ? 'is-limit' : isNearLimit ? 'is-warning' : ''
          }`.trim()}
          aria-live={isNearLimit || isAtOrOverLimit ? 'polite' : 'off'}
        >
          {charCount} / {MAX_FEEDBACK_LENGTH}
        </div>
      </div>

      {requireConsent && (
        <>
          <div className="review-notice" role="note">
            {consentNoticeText}
          </div>
          <label htmlFor={consentId} className="review-consent">
            <input
              id={consentId}
              type="checkbox"
              checked={publicConsent}
              onChange={(e) => {
                setPublicConsent(e.target.checked);
                if (localError) setLocalError(null);
              }}
              disabled={disabled || submitting}
              required
            />
            <span>{consentCheckboxLabel}</span>
          </label>
        </>
      )}

      {displayError && (
        <div id={errorId} className="review-error" role="alert">
          {displayError}
        </div>
      )}

      <div className="review-form-actions">
        {(showCancel || typeof onCancel === 'function') && (
          <button
            type="button"
            className="review-btn review-btn-secondary"
            onClick={() => {
              if (!submitting && typeof onCancel === 'function') {
                onCancel();
              }
            }}
            disabled={submitting}
          >
            {cancelLabel}
          </button>
        )}
        <button
          type="submit"
          className="review-btn review-btn-primary"
          disabled={isSubmitDisabled}
          aria-busy={submitting}
        >
          {submitting ? submittingLabel : submitLabel}
        </button>
      </div>
    </form>
  );
}
