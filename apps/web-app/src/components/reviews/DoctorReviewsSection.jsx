import React, { useCallback, useEffect, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import {
  getPublicDoctorRatingSummary,
  getPublicDoctorReviews,
  reportReview,
} from '../../utils/reviewsApi.js';
import DoctorRatingSummary from './DoctorRatingSummary.jsx';
import RatingDistribution from './RatingDistribution.jsx';
import ReviewFilters from './ReviewFilters.jsx';
import DoctorReviewCard from './DoctorReviewCard.jsx';
import ReportReviewDialog from './ReportReviewDialog.jsx';
import '../reviews.css';

export const DEFAULT_REVIEWS_PAGE_SIZE = 10;

/**
 * Public Ratings & Reviews section with aggregate summary, distribution bars,
 * sort/filter controls, server-side Load More pagination, and Report dialog.
 */
export default function DoctorReviewsSection({
  doctorId,
  initialSummary = null,
  pageSize = DEFAULT_REVIEWS_PAGE_SIZE,
  className = '',
}) {
  let authContext = null;
  try {
    authContext = useAuth();
  } catch {
    authContext = null;
  }
  const { user, accessToken, refreshAccessToken } = authContext || {};
  const isAuthenticated = Boolean(user && accessToken);

  const [summary, setSummary] = useState(initialSummary);
  const [summaryLoading, setSummaryLoading] = useState(!initialSummary);

  const [reviews, setReviews] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: pageSize,
    total: 0,
    totalPages: 0,
    hasMore: false,
  });

  const [sort, setSort] = useState('recent');
  const [ratingFilter, setRatingFilter] = useState('');

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [reportingReview, setReportingReview] = useState(null);

  useEffect(() => {
    if (initialSummary) {
      setSummary(initialSummary);
      setSummaryLoading(false);
    }
  }, [initialSummary]);

  const loadSummary = useCallback(async () => {
    if (!doctorId) return;
    try {
      setSummaryLoading(true);
      const data = await getPublicDoctorRatingSummary(doctorId);
      setSummary(data);
    } catch {
      // Summary error is non-fatal if reviews still load
    } finally {
      setSummaryLoading(false);
    }
  }, [doctorId]);

  const loadReviews = useCallback(
    async ({ page = 1, append = false, currentSort = sort, currentFilter = ratingFilter } = {}) => {
      if (!doctorId) return;
      try {
        if (append) {
          setLoadingMore(true);
        } else {
          setLoading(true);
        }
        setError(null);

        const data = await getPublicDoctorReviews(doctorId, {
          page,
          limit: pageSize,
          sort: currentSort,
          rating: currentFilter || undefined,
        });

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
      } catch (err) {
        setError(err?.message || 'Unable to load reviews. Please try again.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [doctorId, pageSize, sort, ratingFilter]
  );

  useEffect(() => {
    if (!initialSummary) {
      loadSummary();
    }
  }, [initialSummary, loadSummary]);

  useEffect(() => {
    loadReviews({ page: 1, append: false, currentSort: sort, currentFilter: ratingFilter });
  }, [doctorId, sort, ratingFilter, loadReviews]);

  const handleRetry = () => {
    if (!summary) loadSummary();
    loadReviews({ page: 1, append: false, currentSort: sort, currentFilter: ratingFilter });
  };

  const handleLoadMore = () => {
    if (loadingMore || !pagination.hasMore) return;
    loadReviews({
      page: (pagination.page || 1) + 1,
      append: true,
      currentSort: sort,
      currentFilter: ratingFilter,
    });
  };

  const handleReportSubmit = async ({ reviewId, reason, note }) => {
    await reportReview(
      reviewId,
      { reason, note },
      { accessToken, refreshAccessToken }
    );
  };

  const hasFilter = Boolean(ratingFilter);

  return (
    <section
      className={`review-section ${className}`.trim()}
      aria-label="Ratings and Reviews"
    >
      <h2>Ratings &amp; Reviews</h2>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '1.5rem',
        }}
      >
        <DoctorRatingSummary summary={summary} loading={summaryLoading} />
        <RatingDistribution
          distribution={summary?.ratingDistribution}
          selectedRating={ratingFilter}
          onSelectRating={(nextRating) => setRatingFilter(nextRating)}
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
        <div
          className="review-empty-state"
          role="status"
          aria-live="polite"
        >
          <span>Loading patient reviews...</span>
        </div>
      )}

      {!loading && error && (
        <div className="review-error" role="alert" style={{ marginTop: '0.75rem' }}>
          <p style={{ marginBottom: '0.5rem' }}>{error}</p>
          <button
            type="button"
            className="review-btn review-btn-secondary"
            onClick={handleRetry}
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
              <p>Try clearing the star filter to view all patient feedback.</p>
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
              <h3>No reviews yet</h3>
              <p>
                Verified patients will be able to share their consultation experience
                here after completing an appointment.
              </p>
            </>
          )}
        </div>
      )}

      {!loading && !error && reviews.length > 0 && (
        <>
          <div>
            {reviews.map((review) => (
              <DoctorReviewCard
                key={review.id}
                review={review}
                onReport={(target) => setReportingReview(target)}
              />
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

      <ReportReviewDialog
        isOpen={Boolean(reportingReview)}
        onClose={() => setReportingReview(null)}
        review={reportingReview}
        isAuthenticated={isAuthenticated}
        onSubmitReport={handleReportSubmit}
      />
    </section>
  );
}
