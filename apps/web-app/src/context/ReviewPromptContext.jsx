import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useLocation } from 'react-router-dom';
import { CheckCircle2, X } from 'lucide-react';
import { useAuth } from './AuthContext.jsx';
import {
  createReview,
  dismissReviewPrompt,
  getEligibleReviews,
  getReviewByAppointment,
} from '../utils/reviewsApi.js';
import {
  isReviewPromptBlocked,
  subscribeWorkflowBlocking,
} from '../utils/reviewBlocking.js';
import {
  APPOINTMENTS_UPDATED_EVENT,
  REVIEW_PUBLISHED_TOAST,
  fetchWithRetry,
  pickNextAutoPromptAppointment,
  resolveNotificationReviewTarget,
  sortEligibleByRecent,
} from '../utils/reviewPromptLogic.js';
import { ReviewModal } from '../components/reviews/index.js';

const ReviewPromptContext = createContext(null);

const POLL_INTERVAL_MS = 30000;
const TOAST_DURATION_MS = 5000;

export function ReviewPromptProvider({ children }) {
  const { user, accessToken, refreshAccessToken, loading: authLoading } = useAuth() || {};
  const location = useLocation();

  const [eligibleAppointments, setEligibleAppointments] = useState([]);
  const [activeAppointment, setActiveAppointment] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [toastMessage, setToastMessage] = useState(null);
  const [blockingVersion, setBlockingVersion] = useState(0);

  const hasAutoPromptedThisSessionRef = useRef(false);
  const submittedIdsRef = useRef(new Set());
  const cooldownDismissedIdsRef = useRef(new Set());
  const toastTimerRef = useRef(null);
  const activeAppointmentRef = useRef(null);
  const isFetchingRef = useRef(false);

  activeAppointmentRef.current = activeAppointment;

  const isPatient = Boolean(user && user.role === 'patient' && accessToken);

  const showToast = useCallback((message) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMessage(message);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, TOAST_DURATION_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Reset session-scoped prompt state when user changes or logs out
  useEffect(() => {
    hasAutoPromptedThisSessionRef.current = false;
    submittedIdsRef.current = new Set();
    cooldownDismissedIdsRef.current = new Set();
    setEligibleAppointments([]);
    setActiveAppointment(null);
    setSubmitError(null);
  }, [user?.id, isPatient]);

  // Subscribe to central blocking workflow changes
  useEffect(() => {
    return subscribeWorkflowBlocking(() => {
      setBlockingVersion((v) => v + 1);
    });
  }, []);

  const refreshEligibleReviews = useCallback(async () => {
    if (!isPatient || authLoading || isFetchingRef.current) return [];

    isFetchingRef.current = true;
    try {
      const data = await fetchWithRetry(
        () =>
          getEligibleReviews({
            accessToken,
            refreshAccessToken,
          }),
        { maxRetries: 2, baseDelayMs: 1500 }
      );

      const list = sortEligibleByRecent(data?.eligibleAppointments || []);
      setEligibleAppointments(list);
      return list;
    } catch (err) {
      if (err?.status === 401) {
        setEligibleAppointments([]);
      }
      return [];
    } finally {
      isFetchingRef.current = false;
    }
  }, [isPatient, authLoading, accessToken, refreshAccessToken]);

  // Fetch on login, patient mount, and route navigation (e.g. dashboard visit)
  useEffect(() => {
    if (!isPatient || authLoading) return;
    refreshEligibleReviews();
  }, [isPatient, authLoading, location?.pathname, refreshEligibleReviews]);

  // Listen to real-time / polling / appointment-refresh signals + background poll
  useEffect(() => {
    if (!isPatient || authLoading) return undefined;

    const handleRefreshSignal = () => {
      refreshEligibleReviews();
    };

    window.addEventListener(APPOINTMENTS_UPDATED_EVENT, handleRefreshSignal);
    const interval = setInterval(refreshEligibleReviews, POLL_INTERVAL_MS);

    return () => {
      window.removeEventListener(APPOINTMENTS_UPDATED_EVENT, handleRefreshSignal);
      clearInterval(interval);
    };
  }, [isPatient, authLoading, refreshEligibleReviews]);

  // Evaluate automatic popup whenever eligibility, route, or blocking flags change
  useEffect(() => {
    if (!isPatient || authLoading) return;
    if (activeAppointmentRef.current) return;

    const blocked = isReviewPromptBlocked({
      pathname: location?.pathname || '',
      user,
      hasActiveModal: Boolean(activeAppointmentRef.current),
    });

    const candidate = pickNextAutoPromptAppointment(eligibleAppointments, {
      submittedIds: submittedIdsRef.current,
      cooldownDismissedIds: cooldownDismissedIdsRef.current,
      hasAutoPromptedThisSession: hasAutoPromptedThisSessionRef.current,
      isBlocked: blocked,
    });

    if (candidate) {
      hasAutoPromptedThisSessionRef.current = true;
      setSubmitError(null);
      setActiveAppointment(candidate);
    }
  }, [
    isPatient,
    authLoading,
    user,
    location?.pathname,
    eligibleAppointments,
    blockingVersion,
  ]);

  const handleDismiss = useCallback(async () => {
    const current = activeAppointmentRef.current;
    if (!current || isSubmitting) return;

    setActiveAppointment(null);
    setSubmitError(null);

    const apptId = current.appointmentId;
    if (!apptId) return;

    cooldownDismissedIdsRef.current.add(apptId);
    setEligibleAppointments((prev) =>
      prev.filter((item) => item.appointmentId !== apptId)
    );

    if (isPatient) {
      try {
        await dismissReviewPrompt(apptId, { accessToken, refreshAccessToken });
      } catch {
        // Local cooldown still prevents immediate reopening if dismiss API fails
      }
    }
  }, [isSubmitting, isPatient, accessToken, refreshAccessToken]);

  const handleSubmit = useCallback(
    async ({ rating, feedback, publicConsent }) => {
      const current = activeAppointmentRef.current;
      if (!current?.appointmentId) return;

      setIsSubmitting(true);
      setSubmitError(null);

      try {
        await createReview(
          {
            appointmentId: current.appointmentId,
            rating,
            feedback,
            publicConsent,
          },
          { accessToken, refreshAccessToken }
        );

        submittedIdsRef.current.add(current.appointmentId);
        setEligibleAppointments((prev) =>
          prev.filter((item) => item.appointmentId !== current.appointmentId)
        );
        setActiveAppointment(null);
        showToast(REVIEW_PUBLISHED_TOAST);
      } catch (err) {
        const message =
          err?.status === 401
            ? 'Your session has expired. Please sign in again to submit your review.'
            : err?.message || 'Failed to submit review. Please try again.';
        setSubmitError(message);
        throw new Error(message);
      } finally {
        setIsSubmitting(false);
      }
    },
    [accessToken, refreshAccessToken, showToast]
  );

  /**
   * Manual entry from a REVIEW_REQUEST notification click (ignores cooldown).
   */
  const openReviewForNotification = useCallback(
    async (notification) => {
      if (!isPatient || !notification) return false;
      if (isSubmitting) return false;

      const appointmentId =
        notification.appointmentId || notification.details?.appointmentId;
      if (!appointmentId) return false;

      if (submittedIdsRef.current.has(appointmentId)) {
        showToast('You have already reviewed this consultation.');
        return false;
      }

      const cached = eligibleAppointments.find(
        (item) => item.appointmentId === appointmentId
      );
      if (cached) {
        setSubmitError(null);
        setActiveAppointment(cached);
        return true;
      }

      try {
        const res = await getReviewByAppointment(appointmentId, {
          accessToken,
          refreshAccessToken,
        });

        if (res?.review) {
          submittedIdsRef.current.add(appointmentId);
          showToast('You have already reviewed this consultation.');
          return false;
        }

        if (res?.eligibility && !res.eligibility.eligible) {
          showToast('This consultation is not eligible for review.');
          return false;
        }

        const target = resolveNotificationReviewTarget(notification, {
          eligibleAppointments,
          submittedIds: submittedIdsRef.current,
        });
        if (!target) return false;

        setSubmitError(null);
        setActiveAppointment(target);
        return true;
      } catch (err) {
        if (err?.status === 401) {
          showToast('Your session has expired. Please sign in again.');
        } else {
          showToast('Unable to open review form right now. Please try again.');
        }
        return false;
      }
    },
    [
      isPatient,
      isSubmitting,
      eligibleAppointments,
      accessToken,
      refreshAccessToken,
      showToast,
    ]
  );

  const value = {
    eligibleAppointments,
    activeAppointment,
    isOpen: Boolean(activeAppointment),
    isSubmitting,
    submitError,
    toastMessage,
    refreshEligibleReviews,
    openReviewForNotification,
    dismissReviewModal: handleDismiss,
    dismissToast: () => setToastMessage(null),
  };

  return (
    <ReviewPromptContext.Provider value={value}>
      {children}

      <ReviewModal
        isOpen={Boolean(activeAppointment)}
        onClose={handleDismiss}
        onMaybeLater={handleDismiss}
        onSubmit={handleSubmit}
        doctorName={activeAppointment?.doctorName}
        specialization={activeAppointment?.specialization}
        hospitalName={activeAppointment?.hospitalName}
        doctorAvatarUrl={activeAppointment?.doctorAvatarUrl}
        consultationDate={
          activeAppointment?.consultationDate || activeAppointment?.appointmentDate
        }
        isCaregiverReview={activeAppointment?.patientType === 'DEPENDENT'}
        isSubmitting={isSubmitting}
        error={submitError}
      />

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'fixed',
            bottom: '1.25rem',
            right: '1.25rem',
            zIndex: 1100,
            maxWidth: 'min(26rem, calc(100vw - 2rem))',
            background: '#065f46',
            color: '#ffffff',
            padding: '0.85rem 1rem',
            borderRadius: '12px',
            boxShadow: '0 12px 30px rgba(6, 78, 59, 0.28)',
            display: 'flex',
            alignItems: 'center',
            gap: '0.65rem',
            fontSize: '0.9rem',
            fontWeight: 600,
          }}
        >
          <CheckCircle2 size={20} style={{ flexShrink: 0 }} aria-hidden="true" />
          <span style={{ flex: 1 }}>{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            aria-label="Dismiss notification"
            style={{
              background: 'transparent',
              border: 0,
              color: '#d1fae5',
              cursor: 'pointer',
              padding: '0.2rem',
              display: 'inline-flex',
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </ReviewPromptContext.Provider>
  );
}

export function useReviewPrompt() {
  return useContext(ReviewPromptContext);
}
