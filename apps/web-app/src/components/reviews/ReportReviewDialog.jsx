import React, { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import '../reviews.css';

export const REPORT_REASONS = [
  { value: 'spam', label: 'Spam or promotional content' },
  { value: 'harassment', label: 'Harassment or abusive language' },
  { value: 'personal-info', label: 'Contains personal or medical information' },
  { value: 'malicious-link', label: 'Suspicious or malicious link' },
  { value: 'off-topic', label: 'Off-topic or irrelevant' },
];

const MAX_NOTE_LENGTH = 500;

/**
 * Accessible dialog for reporting an inappropriate public review.
 * Requires authentication to submit; prompts unauthenticated visitors to sign in.
 */
export default function ReportReviewDialog({
  isOpen = false,
  onClose,
  review = null,
  isAuthenticated = false,
  onSubmitReport,
  loginHref = '/login',
}) {
  const headingId = useId();
  const reasonId = useId();
  const noteId = useId();

  const [reason, setReason] = useState('spam');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setReason('spam');
      setNote('');
      setError(null);
      setSubmitted(false);
    }
  }, [isOpen, review?.id]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting && typeof onClose === 'function') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen || !review) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || !isAuthenticated || typeof onSubmitReport !== 'function') return;

    setSubmitting(true);
    setError(null);
    try {
      await onSubmitReport({
        reviewId: review.id,
        reason,
        note: note.trim(),
      });
      setSubmitted(true);
    } catch (err) {
      setError(err?.message || 'Failed to submit report. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const dialogNode = (
    <div
      className="review-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting && typeof onClose === 'function') {
          onClose();
        }
      }}
    >
      <div
        className="review-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
      >
        <button
          type="button"
          className="review-dialog-close"
          onClick={() => {
            if (!submitting && typeof onClose === 'function') onClose();
          }}
          disabled={submitting}
          aria-label="Close"
        >
          <X size={20} aria-hidden="true" />
        </button>

        <h2 id={headingId}>Report Review</h2>

        {!isAuthenticated ? (
          <div>
            <p className="review-notice" style={{ marginBottom: '1rem' }}>
              Please sign in to report a review.
            </p>
            <div className="review-form-actions">
              <button
                type="button"
                className="review-btn review-btn-secondary"
                onClick={onClose}
              >
                Close
              </button>
              <a href={loginHref} className="review-btn review-btn-primary" style={{ textDecoration: 'none' }}>
                Sign In
              </a>
            </div>
          </div>
        ) : submitted ? (
          <div>
            <p className="review-notice" style={{ marginBottom: '1rem' }}>
              Thank you. Your report has been submitted for moderation review.
            </p>
            <div className="review-form-actions">
              <button
                type="button"
                className="review-btn review-btn-primary"
                onClick={onClose}
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form className="review-form" onSubmit={handleSubmit}>
            <div className="review-form-field">
              <label htmlFor={reasonId} className="review-form-label">
                Reason for reporting
              </label>
              <select
                id={reasonId}
                className="form-select"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={submitting}
              >
                {REPORT_REASONS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="review-form-field">
              <label htmlFor={noteId} className="review-form-label">
                Additional details <span className="review-muted">(optional)</span>
              </label>
              <textarea
                id={noteId}
                className="review-textarea"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={MAX_NOTE_LENGTH}
                rows={3}
                placeholder="Provide any context for our moderation team..."
                disabled={submitting}
              />
              <div className="review-character-count">
                {note.length} / {MAX_NOTE_LENGTH}
              </div>
            </div>

            {error && (
              <div className="review-error" role="alert">
                {error}
              </div>
            )}

            <div className="review-form-actions">
              <button
                type="button"
                className="review-btn review-btn-secondary"
                onClick={onClose}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="review-btn review-btn-primary"
                disabled={submitting}
              >
                {submitting ? 'Submitting...' : 'Submit Report'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(dialogNode, document.body);
  }
  return dialogNode;
}
