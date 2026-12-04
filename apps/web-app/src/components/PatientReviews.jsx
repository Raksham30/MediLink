import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Star, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { reviewRequest } from '../utils/reviewApi';
import { Avatar, Stars } from './DoctorReviews';

const labels = ['Very Poor', 'Poor', 'Average', 'Good', 'Excellent'];

function ReviewDialog({ item, submit, dismiss, remove }) {
  const dialog = useRef(null);
  const [rating, setRating] = useState(item.review?.rating || 0);
  const [hover, setHover] = useState(0);
  const [feedback, setFeedback] = useState(item.review?.feedback || '');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { mode, doctor } = item;
  const writing = mode === 'write';
  const editing = mode === 'edit';
  const deleting = mode === 'delete';

  useEffect(() => {
    const element = dialog.current;
    const previousFocus = document.activeElement;
    element.showModal();
    return () => {
      element.close();
      previousFocus?.focus();
    };
  }, []);

  async function run(action) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (error) {
      setError(error.message);
      setBusy(false);
    }
  }

  return <dialog ref={dialog} className="review-dialog" aria-labelledby="review-title" onCancel={(event) => {
    event.preventDefault();
    run(dismiss);
  }}>
    <button type="button" className="review-dialog-close" aria-label="Close review" disabled={busy}
      onClick={() => run(dismiss)}><X size={22} /></button>
    {doctor && <div className="review-person">
      <Avatar name={doctor.name} url={doctor.avatarUrl} />
      <div><strong>{doctor.name}</strong><p>{doctor.specialization} {doctor.hospitalName && '· ' + doctor.hospitalName}</p>
        <time dateTime={item.completedAt}>{new Date(item.completedAt).toLocaleDateString()}</time></div>
    </div>}
    <h2 id="review-title">{writing ? 'How was your consultation?' : editing ? 'Edit Review' : deleting ? 'Delete Review?' : 'Your Review'}</h2>
    {writing || editing ? <form onSubmit={(event) => {
      event.preventDefault();
      run(() => submit({ rating, feedback, publicConsent: consent }));
    }}>
      <fieldset className="review-star-field" disabled={busy}>
        <legend>Your rating</legend>
        <div className="review-star-options" onMouseLeave={() => setHover(0)}>
          {labels.map((label, index) => {
            const value = index + 1;
            return <label key={label} onMouseEnter={() => setHover(value)}>
              <input type="radio" name="consultation-rating" value={value} checked={rating === value}
                aria-label={value + ' stars, ' + label} onChange={() => { setRating(value); setHover(0); }} />
              <Star size={30} fill={value <= (hover || rating) ? 'currentColor' : 'none'} aria-hidden="true" />
            </label>;
          })}
        </div>
        <p aria-live="polite">{labels[(hover || rating) - 1] || 'Select a rating'}</p>
      </fieldset>
      <label htmlFor="review-feedback">Feedback (optional)</label>
      <textarea id="review-feedback" rows={4} maxLength={1000} value={feedback} disabled={busy}
        placeholder="Share your experience with the doctor..." aria-describedby="review-count"
        onChange={(event) => setFeedback(event.target.value)} />
      <div className="review-muted review-character-count" id="review-count">{feedback.length}/1000</div>
      <p className="review-notice">Your rating, feedback, display name and profile picture will be publicly visible on this doctor's profile. Please avoid sharing personal medical information. Leave out phone numbers, email addresses, and other identifying details.</p>
      {writing && <label className="review-consent">
        <input type="checkbox" checked={consent} disabled={busy} onChange={(event) => setConsent(event.target.checked)} />
        I agree to publish my review and the display information described above.
      </label>}
      {error && <p role="alert" className="review-error">{error}</p>}
      <div className="review-controls">
        <button type="submit" className="btn btn-primary" disabled={busy || !rating || (writing && !consent)}>
          {busy ? 'Please wait…' : writing ? 'Submit Review' : 'Save Changes'}
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(dismiss)}>
          {writing ? 'Maybe Later' : 'Cancel'}
        </button>
      </div>
    </form> : <>
      <Stars rating={rating} />
      <p className="review-feedback">{deleting ? 'This will remove the review from the doctor’s profile and rating.' : feedback || 'Star-only review'}</p>
      {error && <p role="alert" className="review-error">{error}</p>}
      <div className="review-controls">
        {deleting && <button className="btn btn-danger" disabled={busy} onClick={() => run(remove)}>
          {busy ? 'Deleting…' : 'Delete Review'}
        </button>}
        <button className="btn btn-secondary" disabled={busy} onClick={() => run(dismiss)}>{deleting ? 'Cancel' : 'Done'}</button>
      </div>
    </>}
  </dialog>;
}

export function usePatientReviews({ canPrompt, canOpenReview, onNewCompletion, onRatingChanged }) {
  const { user, accessToken, refreshAccessToken } = useAuth();
  const [search, setSearch] = useSearchParams();
  const requested = search.get('review');
  const sessionKey = 'medilink_review_prompt_' + user?.id;
  const [data, setData] = useState(null);
  const [item, setItem] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const revision = useRef(0);
  const knownEligible = useRef(new Set());
  const call = useCallback((path, options) => reviewRequest(path, options, { accessToken, refreshAccessToken }),
    [accessToken, refreshAccessToken]);

  const refresh = useCallback(async (signal) => {
    const current = ++revision.current;
    try {
      const [eligible, reviews] = await Promise.all([
        call('/reviews/eligible', { signal }), call('/reviews/me', { signal }),
      ]);
      if (signal?.aborted || current !== revision.current) return;
      setData({ eligible: eligible.data, reviews: reviews.data });
      setError('');
    } catch (error) {
      if (!signal?.aborted && current === revision.current) setError(error.message);
    }
  }, [call]);

  useEffect(() => {
    if (!accessToken || item) return;
    const controller = new AbortController();
    refresh(controller.signal);
    const timer = setInterval(() => refresh(controller.signal), 30000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [accessToken, refresh, item]);

  useEffect(() => {
    if (!requested || !canOpenReview || item || !accessToken) return;
    const controller = new AbortController();
    const finish = () => {
      const next = new URLSearchParams(search);
      next.delete('review');
      setSearch(next, { replace: true });
    };
    call('/reviews/appointment/' + encodeURIComponent(requested), { signal: controller.signal })
      .then(({ data: detail }) => {
        if (controller.signal.aborted) return;
        setData((current) => current || { eligible: [], reviews: [] });
        setItem(detail.review ? { review: detail.review, mode: 'view' } : { ...detail, mode: 'write' });
        finish();
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setNotice(error.message);
        finish();
      });
    return () => controller.abort();
  }, [requested, canOpenReview, item, accessToken, call, search, setSearch]);

  useEffect(() => {
    if (!data?.eligible) return;
    const next = new Set(data.eligible.map((appointment) => appointment.appointmentId));
    const newCompletion = [...next].some((id) => !knownEligible.current.has(id));
    knownEligible.current = next;
    if (newCompletion) onNewCompletion();
  }, [data, onNewCompletion]);

  useEffect(() => {
    if (!data || !canPrompt || item || requested || sessionStorage.getItem(sessionKey)) return;
    const appointment = data.eligible.find((entry) => entry.canPrompt);
    if (appointment) {
      sessionStorage.setItem(sessionKey, '1');
      setItem({ ...appointment, mode: 'write' });
    }
  }, [data, item, canPrompt, requested, sessionKey]);

  async function dismiss() {
    if (item.mode === 'write') {
      await call('/reviews/appointment/' + item.appointmentId + '/dismiss', { method: 'POST' });
      setData((previous) => ({ ...previous, eligible: previous.eligible.map((entry) =>
        entry.appointmentId === item.appointmentId ? { ...entry, canPrompt: false } : entry) }));
    }
    setItem(null);
  }

  async function submit(body) {
    const editing = item.mode === 'edit';
    const result = await call(editing ? '/reviews/' + item.review.id : '/reviews', {
      method: editing ? 'PATCH' : 'POST',
      body: JSON.stringify({ ...body, appointmentId: item.appointmentId }),
    });
    const review = result.data;
    setData((previous) => ({
      eligible: previous.eligible.filter((entry) => entry.appointmentId !== review.appointmentId),
      reviews: [review, ...previous.reviews.filter((entry) => entry.id !== review.id)],
    }));
    onRatingChanged(review.doctorId, result.ratingSummary);
    setNotice(editing ? 'Your review has been updated.' : 'Thank you for your feedback! Your review has been published.');
    sessionStorage.setItem(sessionKey, '1');
    setItem(null);
  }

  async function remove() {
    const result = await call('/reviews/' + item.review.id, { method: 'DELETE' });
    onRatingChanged(item.review.doctorId, result.ratingSummary);
    setData((previous) => ({ ...previous, reviews: previous.reviews.filter((entry) => entry.id !== item.review.id) }));
    setNotice('Your review has been deleted.');
    setItem(null);
  }

  return {
    actions(appointmentId) {
      const review = data?.reviews.find((entry) => entry.appointmentId === appointmentId);
      const appointment = data?.eligible.find((entry) => entry.appointmentId === appointmentId);
      if (review) return <div className="review-history-actions">
        <Stars rating={review.rating} />
        {review.status === 'HIDDEN' && <small>Hidden by moderation</small>}
        <button className="review-link" onClick={() => setItem({ review, mode: 'view' })}>View Review</button>
        {review.status === 'PUBLISHED' && <button className="review-link" onClick={() => setItem({ review, mode: 'edit' })}>Edit Review</button>}
        <button className="review-link" onClick={() => setItem({ review, mode: 'delete' })}>Delete Review</button>
      </div>;
      if (appointment) return <button className="btn btn-secondary btn-sm" onClick={() => setItem({ ...appointment, mode: 'write' })}>Write a Review</button>;
      return <span aria-hidden="true">—</span>;
    },
    dialog: item && <ReviewDialog key={(item.appointmentId || item.review.id) + item.mode} item={item}
      submit={submit} dismiss={dismiss} remove={remove} />,
    status: <>{notice && <p className="review-notice" role="status">{notice}</p>}
      {error && <p className="review-notice" role="alert">{error} <button className="review-link" onClick={() => refresh()}>Retry reviews</button></p>}</>,
  };
}
