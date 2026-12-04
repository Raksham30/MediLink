import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Star } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { reviewRequest } from '../utils/reviewApi';
import './reviews.css';

export function Stars({ rating }) {
  return <span className="review-stars" role="img" aria-label={rating + ' out of 5 stars'}>
    {[1, 2, 3, 4, 5].map((star) => <Star key={star} size={17}
      fill={star <= Math.round(rating) ? 'currentColor' : 'none'} />)}
  </span>;
}

export function Avatar({ name, url }) {
  return url ? <img src={url} className="review-avatar" alt="" referrerPolicy="no-referrer" /> :
    <span className="review-avatar" aria-hidden="true">
      {name?.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?'}
    </span>;
}

export function DoctorRating({ summary, doctorId }) {
  if (!summary?.totalReviews) return null;
  const label = <>
    <Stars rating={summary.averageRating} />
    <span>{summary.averageRating.toFixed(1)} ({summary.totalReviews})</span>
  </>;
  return doctorId ? <Link className="review-link review-rating" onClick={(event) => event.stopPropagation()}
    to={'/doctors/' + encodeURIComponent(doctorId)}>{label}</Link> : <span className="review-rating">{label}</span>;
}

function ReviewCard({ review }) {
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  async function report(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await reviewRequest('/reviews/' + review.id + '/report', { method: 'POST', body: JSON.stringify({ reason }) }, auth);
      setNotice('Report submitted.');
      setOpen(false);
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <article className="review-card">
    <div className="review-person">
      <Avatar name={review.reviewer.displayName} url={review.reviewer.avatarUrl} />
      <div><strong>{review.reviewer.displayName}</strong><div className="review-muted">Verified Appointment</div></div>
    </div>
    <Stars rating={review.rating} />
    {review.feedback && <p className="review-feedback">{review.feedback}</p>}
    <div className="review-controls review-muted">
      <time dateTime={review.publishedAt}>{new Date(review.publishedAt).toLocaleDateString()}</time>
      {review.editedAt && <span>Edited</span>}
      {auth.user ? <button className="review-link" onClick={() => setOpen(!open)}>{open ? 'Cancel report' : 'Report Review'}</button>
        : <Link className="review-link" to="/login">Sign in to report</Link>}
    </div>
    {open && <form className="review-controls" onSubmit={report}>
      <label>Reason <select value={reason} onChange={(event) => setReason(event.target.value)} required>
        <option value="">Select a reason</option>
        <option value="privacy">Personal information</option>
        <option value="harassment">Harassment</option>
        <option value="spam">Spam</option>
        <option value="other">Other inappropriate content</option>
      </select></label>
      <button className="btn btn-secondary btn-sm" disabled={busy || !reason}>Send report</button>
    </form>}
    {notice && <p role="status">{notice}</p>}
  </article>;
}

function usePublicReviewData(path, attempt) {
  const [state, setState] = useState({});
  useEffect(() => {
    const controller = new AbortController();
    setState({});
    reviewRequest(path, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setState({ result }); })
      .catch((error) => { if (!controller.signal.aborted) setState({ error: error.message }); });
    return () => controller.abort();
  }, [path, attempt]);
  return state;
}

export function DoctorReviewsSection({ doctorId }) {
  const [rating, setRating] = useState('');
  const [sort, setSort] = useState('recent');
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const base = '/doctors/' + encodeURIComponent(doctorId);
  const summaryState = usePublicReviewData(base + '/rating-summary', attempt);
  const list = usePublicReviewData(base + '/reviews?' + new URLSearchParams({ page, rating, sort }), attempt);
  const summary = summaryState.result?.data;
  const error = summaryState.error || list.error;
  if (summary?.totalReviews === 0) return null;
  return <section className="review-section" aria-label="Ratings & Reviews">
    <h2>Ratings &amp; Reviews</h2>
    {summary && <div className="review-summary">
      <div>
        <strong>{summary.averageRating.toFixed(1)} out of 5</strong>
        <Stars rating={summary.averageRating} />
        <p>{summary.totalReviews} verified appointment {summary.totalReviews === 1 ? 'review' : 'reviews'}</p>
      </div>
      <div className="review-distribution">
        {[5, 4, 3, 2, 1].map((value) => {
          const count = summary.ratingDistribution[value];
          const percent = summary.totalReviews ? count / summary.totalReviews * 100 : 0;
          return <div key={value}><span>{value} ★</span>
            <progress max="100" value={percent} aria-label={value + '-star reviews'} />
            <span>{count} ({percent.toFixed(0)}%)</span>
          </div>;
        })}
      </div>
    </div>}
    <div className="review-controls">
      <label>Rating <select value={rating} onChange={(event) => { setRating(event.target.value); setPage(1); }}>
        <option value="">All Ratings</option>
        {[5, 4, 3, 2, 1].map((value) => <option key={value} value={value}>{value} {value === 1 ? 'Star' : 'Stars'}</option>)}
      </select></label>
      <label>Sort by <select value={sort} onChange={(event) => { setSort(event.target.value); setPage(1); }}>
        <option value="recent">Most Recent</option>
        <option value="highest">Highest Rated</option>
        <option value="lowest">Lowest Rated</option>
      </select></label>
    </div>
    {error && <p role="alert">{error} <button className="review-link" onClick={() => setAttempt(attempt + 1)}>Retry</button></p>}
    {!list.result && !list.error && <p role="status">Loading reviews…</p>}
    {list.result?.data.length === 0 && <p>{rating ? 'No reviews match this rating.' : 'No reviews on this page.'}</p>}
    {list.result?.data.map((review) => <ReviewCard key={review.id} review={review} />)}
    {(page > 1 || list.result?.hasMore) && <nav aria-label="Review pages" className="review-controls">
      <button className="btn btn-secondary btn-sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
      <span>Page {page}</span>
      <button className="btn btn-secondary btn-sm" disabled={!list.result?.hasMore} onClick={() => setPage(page + 1)}>Next</button>
    </nav>}
  </section>;
}

export function PublicDoctorProfile() {
  const { doctorId } = useParams();
  const [attempt, setAttempt] = useState(0);
  const { result, error } = usePublicReviewData('/doctors/' + encodeURIComponent(doctorId), attempt);
  const profile = result?.data;
  return <main className="main-content public-doctor-profile">
    <Link to="/" className="review-link">MediLink</Link>
    {error && <p role="alert">{error} <button className="review-link" onClick={() => setAttempt(attempt + 1)}>Retry</button></p>}
    {!profile && !error && <p role="status">Loading doctor profile…</p>}
    {profile && <>
      <header className="review-section review-person"><Avatar name={profile.name} url={profile.avatarUrl} />
        <div><h1>{profile.name}</h1><p>{profile.specialization} · {profile.hospitalName}</p></div>
      </header>
      <DoctorReviewsSection key={doctorId} doctorId={doctorId} />
    </>}
  </main>;
}
