import React, { useCallback, useEffect, useState } from 'react';
import { MessageSquare, Star } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { getMyDoctorReviews } from '../../utils/reviewsApi.js';
import DoctorRatingSummary from './DoctorRatingSummary.jsx';
import RatingDistribution from './RatingDistribution.jsx';
import ReviewFilters from './ReviewFilters.jsx';
import DoctorReviewCard from './DoctorReviewCard.jsx';
import '../reviews.css';

export const DOCTOR_DASHBOARD_PAGE_SIZE = 10;

/**
 * Read-only Ratings & Reviews dashboard for the logged-in doctor.
 * Resolves doctor identity strictly from the JWT on the backend (GET /api/doctors/me/reviews).
 * Exposes zero edit, delete, hide, reply, or submit-on-behalf actions.
 */
export default function DoctorReviewsDashboard({
  pageSize = DOCTOR_DASHBOARD_PAGE_SIZE,
  initialData = null,
  className = '',
}) {
  let authContext = null;
  try {
    authContext = useAuth();
  } catch {
    authContext = null;
  }
  const { user, accessToken, refreshAccessToken } = authContext || {};

  const [summary, setSummary] = useState(initialData?.ratingSummary || null);
  const [reviews, setReviews] = useState(initialData?.reviews || []);
  const [recentFeedback, setRecentFeedback] = useState(() =>
    (initialData?.reviews || [])
      .filter((r) => typeof r.feedback === 'string' && r.feedback.trim() !== '')
      .slice(0, 3)
  );
  const [pagination, setPagination] = useState(
    initialData?.pagination || {
      page: 1,
      limit: pageSize,
      total: 0,
      totalPages: 0,
      hasMore: false,
    }
  );

  const [sort, setSort] = useState('recent');
  const [ratingFilter, setRatingFilter] = useState('');

  const [loading, setLoading] = useState(!initialData);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);

  const loadReviews = useCallback(
    async ({
      page = 1,
      append = false,
      currentSort = sort,
      currentFilter = ratingFilter,
    } = {}) => {
      if (!accessToken) return;
      try {
        if (append) {
          setLoadingMore(true);
        } else {
          setLoading(true);
        }
        setError(null);

        const data = await getMyDoctorReviews(
          {
            page,
            limit: pageSize,
            sort: currentSort,
            rating: currentFilter || undefined,
          },
          { accessToken, refreshAccessToken }
        );

        if (data?.ratingSummary) {
          setSummary(data.ratingSummary);
        }

        const nextReviews = data?.reviews || [];
        const nextPagination = data?.pagination || {
          page,
          limit: pageSize,
          total: nextReviews.length,
          totalPages: 1,
          hasMore: false,
        };

        setReviews((prev) => (append ? [...prev, ...nextReviews] : nextReviews));
        setPagination(nextPagination);

        // Capture recent written feedback on default unfiltered first page
        if (!append && page === 1 && currentSort === 'recent' && !currentFilter) {
          setRecentFeedback(
            nextReviews
              .filter((r) => typeof r.feedback === 'string' && r.feedback.trim() !== '')
              .slice(0, 3)
          );
        }
      } catch (err) {
        setError(err?.message || 'Unable to load your patient reviews.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [accessToken, refreshAccessToken, pageSize, sort, ratingFilter]
  );

  useEffect(() => {
    if (!initialData && user?.role === 'doctor' && accessToken) {
      loadReviews({ page: 1, append: false, currentSort: sort, currentFilter: ratingFilter });
    }
  }, [initialData, user?.role, accessToken, sort, ratingFilter, loadReviews]);

  const handleLoadMore = () => {
    if (loadingMore || !pagination.hasMore) return;
    loadReviews({
      page: (pagination.page || 1) + 1,
      append: true,
      currentSort: sort,
      currentFilter: ratingFilter,
    });
  };

  const hasFilter = Boolean(ratingFilter);

  return (
    <section
      className={`review-section ${className}`.trim()}
      aria-label="Doctor Ratings and Reviews Dashboard"
      style={{ marginTop: '1.75rem' }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.5rem',
          marginBottom: '0.5rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Star size={20} style={{ color: '#08786b' }} aria-hidden="true" />
          <h2 style={{ margin: 0 }}>Patient Ratings &amp; Reviews</h2>
        </div>
        <span className="review-edited-badge">Read-only view</span>
      </div>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '1.75rem',
          background: '#f8fafc',
          border: '1px solid #e2e8f0',
          borderRadius: '12px',
          padding: '1.15rem 1.25rem',
          marginBottom: '1rem',
        }}
      >
        <DoctorRatingSummary summary={summary} loading={loading} />
        <RatingDistribution
          distribution={summary?.ratingDistribution}
          selectedRating={ratingFilter}
          onSelectRating={(next) => setRatingFilter(next)}
        />
      </div>

      <ReviewFilters
        sort={sort}
        ratingFilter={ratingFilter}
        onSortChange={(nextSort) => setSort(nextSort)}
        onRatingFilterChange={(nextFilter) => setRatingFilter(nextFilter)}
        disabled={loading}
      />

      {loading && (
        <div className="review-empty-state" role="status" aria-live="polite">
          <span>Loading your published reviews...</span>
        </div>
      )}

      {!loading && error && (
        <div className="review-error" role="alert" style={{ marginTop: '0.75rem' }}>
          <p style={{ marginBottom: '0.5rem' }}>{error}</p>
          <button
            type="button"
            className="review-btn review-btn-secondary"
            onClick={() =>
              loadReviews({
                page: 1,
                append: false,
                currentSort: sort,
                currentFilter: ratingFilter,
              })
            }
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && reviews.length === 0 && (
        <div
          className={`review-empty-state ${hasFilter ? 'review-empty-filtered' : ''}`.trim()}
        >
          <span className="review-empty-icon" aria-hidden="true">
            <MessageSquare size={22} />
          </span>
          {hasFilter ? (
            <>
              <h3>No {ratingFilter}-star reviews yet</h3>
              <p>Clear the star filter to view all published reviews.</p>
              <button
                type="button"
                className="review-btn review-btn-secondary"
                onClick={() => setRatingFilter('')}
              >
                Show All Reviews
              </button>
            </>
          ) : (
            <>
              <h3>No published reviews yet</h3>
              <p>
                Verified patient ratings and feedback will appear here once
                consultations are reviewed.
              </p>
            </>
          )}
        </div>
      )}

      {!loading && !error && reviews.length > 0 && (
        <>
          <div>
            {reviews.map((review) => (
              <DoctorReviewCard key={review.id} review={review} />
            ))}
          </div>

          {pagination.hasMore && (
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: '1rem' }}>
              <button
                type="button"
                className="review-btn review-btn-secondary"
                onClick={handleLoadMore}
                disabled={loadingMore}
              >
                {loadingMore ? 'Loading more...' : 'Load More'}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
