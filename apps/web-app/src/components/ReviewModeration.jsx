import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { reviewRequest } from '../utils/reviewApi';

export default function ReviewModeration() {
  const auth = useAuth();
  const [reports, setReports] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function load(action, reviewId) {
    setBusy(true);
    setError('');
    try {
      if (action) {
        await reviewRequest('/reviews/' + reviewId + '/moderation', {
          method: 'PATCH', body: JSON.stringify({ action }),
        }, auth);
      }
      const response = await reviewRequest('/reviews/moderation', {}, auth);
      setReports(response.data);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  const grouped = new Map();
  for (const report of reports || []) {
    if (!grouped.has(report.reviewId)) grouped.set(report.reviewId, { ...report, reasons: new Set() });
    grouped.get(report.reviewId).reasons.add(report.reason);
  }

  return <section className="review-section">
    <h2>Reported Doctor Reviews</h2>
    <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => load()}>
      {busy ? 'Loading…' : reports ? 'Refresh reports' : 'View reports'}
    </button>
    {error && <p role="alert">{error}</p>}
    {reports?.length === 0 && <p>No reported reviews.</p>}
    {[...grouped.values()].map((review) => <article className="review-card" key={review.reviewId}>
      <p className="review-feedback">{review.feedback || 'Star-only review'}</p>
      <p className="review-muted">Reported for {[...review.reasons].join(', ')} · {review.status === 'HIDDEN' ? 'Hidden' : 'Published'}</p>
      <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => load(
        review.status === 'HIDDEN' ? 'restore' : 'hide', review.reviewId,
      )}>{review.status === 'HIDDEN' ? 'Restore review' : 'Hide review'}</button>
    </article>)}
  </section>;
}
