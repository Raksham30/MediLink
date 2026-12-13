import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import HospitalDiscoverySection from '../components/HospitalDiscoverySection';
import PaymentHistorySection from '../components/PaymentHistorySection';
import BookingModal from '../components/BookingModal';
import { fetchHospitalDetailById } from '../utils/locationsApi';
import CancellationModal from '../components/CancellationModal';
import RescheduleModal from '../components/RescheduleModal';
import {
  DoctorRatingBadge,
  PatientReviewActions,
  ReviewModal,
  ViewReviewModal,
  EditReviewModal,
  DeleteReviewModal,
  isAppointmentEligibleForReview,
  sortDoctorsByRating,
} from '../components/reviews';
import { authFetch } from '../utils/api';
import { formatFeeDisplay, formatINR } from '../utils/currency';
import {
  createReview,
  deleteReview,
  editReview,
  getMyReviews,
} from '../utils/reviewsApi';
import {
  APPOINTMENTS_UPDATED_EVENT,
  REVIEW_PUBLISHED_TOAST,
  notifyAppointmentsUpdated,
} from '../utils/reviewPromptLogic';
import {
  User,
  Calendar,
  HeartPulse,
  Building2,
  MapPin,
  Stethoscope,
  ArrowLeft,
  Clock,
  Check,
  CheckCircle,
  Copy,
  AlertCircle,
  Lock,
  RefreshCw,
  X,
  CreditCard,
  IndianRupee,
} from 'lucide-react';

const HOSPITAL_API_URL = import.meta.env.VITE_HOSPITAL_API_URL || 'http://localhost:5002';
const APPOINTMENT_API_URL = import.meta.env.VITE_APPOINTMENT_API_URL || 'http://localhost:5003';
const PAYMENT_API_URL = import.meta.env.VITE_PAYMENT_API_URL || 'http://localhost:5004';

// Booking wizard steps, in order:
//   hospitals -> categories -> doctors -> booking
const STEP = {
  HOSPITALS: 'hospitals',
  CATEGORIES: 'categories',
  DOCTORS: 'doctors',
  BOOKING: 'booking',
};

const APPOINTMENTS_PREVIEW_COUNT = 5;

const getTodayDateString = () => {
  const d = new Date();
  const offset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offset).toISOString().split('T')[0];
};

export default function PatientDashboard() {
  const { user, accessToken, refreshAccessToken } = useAuth();
  const location = useLocation();

  const [preselectedDependent, setPreselectedDependent] = useState(null);

  // Pick up success notification, preselected dependent, or AI booking handoff query params
  useEffect(() => {
    if (location.state?.bookingSuccess) {
      setBookingSuccess(location.state.bookingSuccess);
      if (user?.id) {
        fetchAppointments();
        fetchPaymentHistory();
      }
      window.history.replaceState({}, document.title);
    }
    if (location.state?.preselectedDependent) {
      setPreselectedDependent(location.state.preselectedDependent);
      window.history.replaceState({}, document.title);
    }
  }, [location.state, user?.id]);

  useEffect(() => {
    const params = new URLSearchParams(location.search || '');
    const handoffHospitalId = params.get('hospitalId');
    const handoffDoctorId = params.get('doctorId');
    const handoffCategoryId = params.get('categoryId');

    if (!handoffHospitalId || !handoffDoctorId) return;

    let active = true;
    setSelectingHospitalId(handoffHospitalId);
    setHospitalsError(null);

    fetchHospitalDetailById(handoffHospitalId)
      .then((fullHospital) => {
        if (!active) return;
        const doctorsList = (fullHospital?.doctors || []).filter((d) => d.isActive !== false);
        const matchedDoctor = doctorsList.find(
          (d) => String(d.doctorId) === String(handoffDoctorId)
        );
        if (!matchedDoctor) {
          setHospitalsError('Selected doctor is no longer available at this hospital.');
          return;
        }
        const categoriesList = fullHospital?.categories || [];
        const matchedCategory =
          categoriesList.find((c) => handoffCategoryId && String(c._id) === String(handoffCategoryId)) ||
          categoriesList.find(
            (c) =>
              String(c.name || '').trim().toLowerCase() ===
              String(matchedDoctor.specialization || '').trim().toLowerCase()
          ) ||
          null;

        setSelectedHospital(fullHospital);
        setSelectedCategory(matchedCategory?.name || matchedDoctor.specialization || null);
        chooseDoctor(matchedDoctor);
      })
      .catch((err) => {
        if (!active) return;
        setHospitalsError(err.message || 'Could not load selected hospital or doctor.');
      })
      .finally(() => {
        if (active) setSelectingHospitalId(null);
      });

    return () => {
      active = false;
    };
  }, [location.search]);

  // ── Hospital / category / doctor browsing state ─────────────
  const [step, setStep] = useState(STEP.HOSPITALS);
  const [hospitals, setHospitals] = useState([]);
  const [loadingHospitals, setLoadingHospitals] = useState(true);
  const [hospitalsError, setHospitalsError] = useState(null);

  const [selectedHospital, setSelectedHospital] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [selectedDoctor, setSelectedDoctor] = useState(null);
  const [doctorSort, setDoctorSort] = useState('default');

  // ── Slot discovery & 5-minute hold booking state ────────────
  const [selectedDate, setSelectedDate] = useState(getTodayDateString());
  const [slots, setSlots] = useState([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [slotsError, setSlotsError] = useState(null);

  const [holdingSlotDatetime, setHoldingSlotDatetime] = useState(null);
  const [activeHold, setActiveHold] = useState(null);
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
  const [bookingError, setBookingError] = useState(null);
  const [bookingSuccess, setBookingSuccess] = useState(null);

  // ── This patient's existing appointments & cancellation state ──
  const [appointments, setAppointments] = useState([]);
  const [appointmentsTab, setAppointmentsTab] = useState('upcoming'); // 'upcoming' | 'all' | 'past'
  const [copiedPatientId, setCopiedPatientId] = useState(false);
  const [patientTypeFilter, setPatientTypeFilter] = useState('ALL'); // 'ALL' | 'SELF' | 'DEPENDENT'
  const [loadingAppointments, setLoadingAppointments] = useState(true);
  const [appointmentsError, setAppointmentsError] = useState(null);
  const [cancellingAppointment, setCancellingAppointment] = useState(null);
  const [reschedulingAppointment, setReschedulingAppointment] = useState(null);
  const [cancellationSuccess, setCancellationSuccess] = useState(null);
  const [showAllAppointments, setShowAllAppointments] = useState(false);

  // ── Patient payment transaction history ─────────────────────
  const [payments, setPayments] = useState([]);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [paymentsError, setPaymentsError] = useState(null);

  // ── Patient review history & modals ─────────────────────────
  const [reviewsByAppointmentId, setReviewsByAppointmentId] = useState({});
  const [reviewModalState, setReviewModalState] = useState(null);
  const [reviewActionSubmitting, setReviewActionSubmitting] = useState(false);
  const [reviewActionError, setReviewActionError] = useState(null);
  const [reviewSuccessNotice, setReviewSuccessNotice] = useState(null);

  const handleCancellationSuccess = (_cancelledAppt) => {
    setCancellationSuccess('Appointment successfully cancelled. The reserved slot has been released.');
    if (user?.id) {
      fetchAppointments();
    }
    const docId = selectedDoctor?.doctorId || selectedDoctor?._id;
    if (docId && selectedDate) {
      fetchSlots(docId, selectedDate);
    }
  };

  // Fetch hospitals from the real backend (patient-safe endpoint — no
  // hardcoded frontend data, and adminId is never sent to the patient).
  const fetchHospitals = async () => {
    try {
      setLoadingHospitals(true);
      setHospitalsError(null);

      const res = await fetch(`${HOSPITAL_API_URL}/api/hospitals/public`);
      let data;
      try {
        data = await res.json();
      } catch {
        throw new Error('Hospital service returned an unreadable response.');
      }

      if (!res.ok) {
        throw new Error(data.message || `Hospital service error (HTTP ${res.status})`);
      }

      setHospitals(data.data || []);
    } catch (err) {
      if (err instanceof TypeError) {
        setHospitalsError('Could not reach the Hospital service. Please check your connection or try again shortly.');
      } else {
        setHospitalsError(err.message);
      }
    } finally {
      setLoadingHospitals(false);
    }
  };

  const fetchAppointments = async () => {
    if (!user?.id) return;
    try {
      setLoadingAppointments(true);
      setAppointmentsError(null);

      const res = await authFetch(
        `${APPOINTMENT_API_URL}/api/appointments/patient/${user.id}`,
        {},
        { accessToken, refreshAccessToken }
      );
      let data;
      try {
        data = await res.json();
      } catch {
        throw new Error('Appointment service returned an unreadable response.');
      }

      if (!res.ok) {
        throw new Error(data.message || `Appointment service error (HTTP ${res.status})`);
      }

      setAppointments(data.data || []);
      notifyAppointmentsUpdated({ source: 'appointments_refresh' });
    } catch (err) {
      if (err instanceof TypeError) {
        setAppointmentsError('Could not reach the Appointment service. Please check your connection or try again shortly.');
      } else {
        setAppointmentsError(err.message);
      }
    } finally {
      setLoadingAppointments(false);
    }
  };

  useEffect(() => {
    fetchHospitals();
  }, []);

  const fetchPaymentHistory = async () => {
    if (!user?.id || !accessToken) return;
    try {
      setLoadingPayments(true);
      setPaymentsError(null);
      const res = await authFetch(
        `${PAYMENT_API_URL}/api/payments/history?limit=25`,
        { method: 'GET' },
        { accessToken, refreshAccessToken }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || `Payment service error (HTTP ${res.status})`);
      }
      setPayments(data.data || []);
    } catch (err) {
      if (err instanceof TypeError) {
        setPaymentsError('Could not reach the Payment service.');
      } else {
        setPaymentsError(err.message);
      }
    } finally {
      setLoadingPayments(false);
    }
  };

  const fetchMyReviewsBatch = async () => {
    if (!user?.id || !accessToken) return;
    try {
      const data = await getMyReviews(
        { page: 1, limit: 50 },
        { accessToken, refreshAccessToken }
      );
      const nextMap = {};
      for (const rev of data?.reviews || []) {
        if (rev?.appointmentId) {
          nextMap[rev.appointmentId] = rev;
        }
      }
      setReviewsByAppointmentId(nextMap);
    } catch {
      // Non-blocking: appointment history remains usable even if reviews fail to load
    }
  };

  useEffect(() => {
    if (user?.id) {
      fetchAppointments();
      fetchPaymentHistory();
      fetchMyReviewsBatch();
    }
  }, [user?.id, accessToken]);

  useEffect(() => {
    if (!user?.id || !accessToken) return undefined;
    const handleUpdated = (event) => {
      if (event?.detail?.source !== 'appointments_refresh') {
        fetchMyReviewsBatch();
      }
    };
    window.addEventListener(APPOINTMENTS_UPDATED_EVENT, handleUpdated);
    return () => window.removeEventListener(APPOINTMENTS_UPDATED_EVENT, handleUpdated);
  }, [user?.id, accessToken]);

  const [selectingHospitalId, setSelectingHospitalId] = useState(null);

  // ── Navigation helpers ───────────────────────────────────────
  const chooseHospital = async (hospitalOrCard) => {
    if (Array.isArray(hospitalOrCard?.doctors)) {
      setSelectedHospital(hospitalOrCard);
      setSelectedCategory(null);
      setSelectedDoctor(null);
      setStep(STEP.CATEGORIES);
      return;
    }

    const targetId = hospitalOrCard?.id || hospitalOrCard?._id;
    if (!targetId) return;
    setSelectingHospitalId(targetId);
    setHospitalsError(null);
    try {
      const fullHospital = await fetchHospitalDetailById(targetId);
      setSelectedHospital(fullHospital);
      setSelectedCategory(null);
      setSelectedDoctor(null);
      setStep(STEP.CATEGORIES);
    } catch (err) {
      setHospitalsError(err.message || 'Could not load hospital doctors.');
    } finally {
      setSelectingHospitalId(null);
    }
  };

  const chooseCategory = (category) => {
    setSelectedCategory(category);
    setSelectedDoctor(null);
    setStep(STEP.DOCTORS);
  };

  // Fetch available slots for the selected doctor & date
  const fetchSlots = async (doctorId, dateStr) => {
    const docId = doctorId || selectedDoctor?.doctorId;
    const date = dateStr || selectedDate;
    if (!docId || !date) return;

    try {
      setLoadingSlots(true);
      setSlotsError(null);
      const patientParam = user?.id ? `&patientId=${encodeURIComponent(user.id)}` : '';
      const tzOffset = new Date().getTimezoneOffset();
      const res = await fetch(
        `${APPOINTMENT_API_URL}/api/appointments/slots?doctorId=${encodeURIComponent(
          docId
        )}&date=${encodeURIComponent(date)}&timezoneOffset=${encodeURIComponent(tzOffset)}${patientParam}`
      );
      let data;
      try {
        data = await res.json();
      } catch {
        throw new Error('Appointment service returned an unreadable response.');
      }

      if (!res.ok) {
        throw new Error(data.message || `Failed to fetch slots (HTTP ${res.status})`);
      }

      const rawSlots = data.data?.slots || [];
      const now = new Date();
      const todayStr = getTodayDateString();
      const currentHour = now.getHours();
      const currentMinute = now.getMinutes();

      // Do not display time slots that have already passed unless held or booked
      const visibleSlots = rawSlots.filter((slot) => {
        if (slot.status === 'past') return false;
        // If viewing today, filter out available slots whose time has passed
        if (date === todayStr && slot.status === 'available') {
          const raw = slot.rawTime || '';
          const [h, m] = raw.split(':').map(Number);
          if (!isNaN(h) && !isNaN(m)) {
            if (h < currentHour || (h === currentHour && m <= currentMinute)) {
              return false;
            }
          }
        }
        return true;
      });

      setSlots(visibleSlots);
    } catch (err) {
      if (err instanceof TypeError) {
        setSlotsError('Could not reach Appointment Service to check slots. Please try again.');
      } else {
        setSlotsError(err.message);
      }
    } finally {
      setLoadingSlots(false);
    }
  };

  const chooseDoctor = (doctor) => {
    setSelectedDoctor(doctor);
    setBookingError(null);
    setBookingSuccess(null);
    const today = getTodayDateString();
    setSelectedDate(today);
    setStep(STEP.BOOKING);
    fetchSlots(doctor.doctorId, today);
  };

  const handleDateChange = (newDate) => {
    setSelectedDate(newDate);
    setBookingError(null);
    if (selectedDoctor?.doctorId) {
      fetchSlots(selectedDoctor.doctorId, newDate);
    }
  };

  const backTo = (target) => {
    setBookingError(null);
    setBookingSuccess(null);
    setStep(target);
  };

  const doctorsInCategory = (selectedHospital?.doctors || []).filter(
    (d) => (d.specialization || 'General Medicine') === selectedCategory
  );

  // ── 10-Minute Slot Hold Acquisition ───────────────────────────
  const handleSlotClick = async (slot) => {
    if (slot.status === 'booked' || slot.status === 'past') return;

    // If already held by current patient, re-open modal with existing hold & locked fee
    if (slot.status === 'held' && slot.isHeldByMe && slot.holdId) {
      setActiveHold({
        holdId: slot.holdId,
        date: slot.datetime,
        doctorId: selectedDoctor.doctorId,
        hospitalId: selectedHospital._id,
        categoryId: slot.holdDetails?.categoryId || selectedCategory,
        expiresAt: slot.holdExpiresAt,
        amount: slot.holdDetails?.amount ?? selectedDoctor.effectiveFee ?? 200,
        currency: slot.holdDetails?.currency || 'INR',
        feeSource: slot.holdDetails?.feeSource || selectedDoctor.feeSource || 'hospital',
        priceLockedAt: slot.holdDetails?.priceLockedAt,
        patientName: slot.holdDetails?.patientName || '',
        issueDescription: slot.holdDetails?.issueDescription || '',
      });
      setIsBookingModalOpen(true);
      return;
    }

    if (slot.status === 'held') {
      setBookingError(
        'This slot is currently on hold by another patient. Please choose a different slot.'
      );
      return;
    }

    setBookingError(null);
    setBookingSuccess(null);
    setHoldingSlotDatetime(slot.datetime);

    try {
      const res = await authFetch(
        `${APPOINTMENT_API_URL}/api/appointments/slots/hold`,
        {
          method: 'POST',
          body: JSON.stringify({
            doctorId: selectedDoctor.doctorId,
            hospitalId: selectedHospital._id,
            categoryId: selectedCategory,
            date: slot.datetime,
          }),
        },
        { accessToken, refreshAccessToken }
      );

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || 'Could not place temporary hold on slot');
      }

      // Hold acquired -> launch booking modal with countdown timer
      setActiveHold(data.data);
      setIsBookingModalOpen(true);
      fetchSlots(selectedDoctor.doctorId, selectedDate);
    } catch (err) {
      if (err instanceof TypeError) {
        setBookingError('Could not reach Appointment Service. Please try again shortly.');
      } else {
        setBookingError(err.message);
      }
      fetchSlots(selectedDoctor.doctorId, selectedDate);
    } finally {
      setHoldingSlotDatetime(null);
    }
  };

  const handleBookingConfirmed = (appointment) => {
    setIsBookingModalOpen(false);
    setActiveHold(null);
    const dateObj = new Date(appointment.date);
    setBookingSuccess(
      `Appointment booked successfully with ${selectedDoctor.name} (${selectedDoctor.specialization}) at ${selectedHospital.name} on ${dateObj.toLocaleString()}.`
    );
    fetchAppointments();
    fetchSlots(selectedDoctor.doctorId, selectedDate);
  };

  // Derived filtered appointments
  const nowMs = Date.now();
  const upcomingAppointments = appointments
    .filter(
      (a) =>
        String(a.status || '').toLowerCase() === 'scheduled' &&
        new Date(a.date).getTime() >= nowMs
    )
    .sort((a, b) => new Date(a.date) - new Date(b.date));

  const pastAppointments = appointments
    .filter((a) => {
      const s = String(a.status || '').toLowerCase();
      return s === 'completed' || s === 'cancelled' || new Date(a.date).getTime() < nowMs;
    })
    .sort((a, b) => new Date(b.date) - new Date(a.date));

  const allSortedAppointments = [...appointments].sort(
    (a, b) => new Date(b.date) - new Date(a.date)
  );

  const baseDisplayedAppointments =
    appointmentsTab === 'upcoming'
      ? upcomingAppointments
      : appointmentsTab === 'past'
        ? pastAppointments
        : allSortedAppointments;

  const displayedAppointments = baseDisplayedAppointments.filter((appt) => {
    if (patientTypeFilter === 'SELF') {
      return (appt.patientType || 'SELF') === 'SELF';
    }
    if (patientTypeFilter === 'DEPENDENT') {
      return appt.patientType === 'DEPENDENT';
    }
    return true;
  });

  const visibleAppointments = showAllAppointments
    ? displayedAppointments
    : displayedAppointments.slice(0, APPOINTMENTS_PREVIEW_COUNT);
  const hasMoreAppointments = displayedAppointments.length > APPOINTMENTS_PREVIEW_COUNT;

  const doctorMetaById = {};
  for (const hosp of hospitals) {
    for (const doc of hosp.doctors || []) {
      if (doc.doctorId && !doctorMetaById[doc.doctorId]) {
        doctorMetaById[doc.doctorId] = {
          doctorName: doc.name || 'Doctor',
          specialization: doc.specialization || 'Consultation',
          hospitalName: hosp.name || 'MediLink Hospital',
        };
      }
    }
  }

  const formatDoctorFallback = (doctorId) => {
    const raw = String(doctorId || '');
    if (raw.toLowerCase().startsWith('demo-doc-')) {
      const spec = raw
        .slice('demo-doc-'.length)
        .replace(/[-_]+/g, ' ')
        .trim();
      if (spec && !/^\d+$/.test(spec)) {
        const titled = spec.replace(/\b\w/g, (c) => c.toUpperCase());
        return { doctorName: 'Dr. MediLink Specialist', specialization: titled };
      }
      return { doctorName: 'Dr. MediLink Specialist', specialization: 'General Medicine' };
    }
    return { doctorName: 'Dr. MediLink Physician', specialization: 'Consultation' };
  };

  const formattedPatientId = user?.id
    ? `ML-${String(user.id).slice(-4).toUpperCase()}`
    : 'ML-0000';

  const handleCopyPatientId = async () => {
    if (!user?.id) return;
    try {
      await navigator.clipboard.writeText(String(user.id));
      setCopiedPatientId(true);
      setTimeout(() => setCopiedPatientId(false), 2000);
    } catch {
      // Ignore clipboard errors in restricted environments
    }
  };

  const closeReviewModal = () => {
    if (reviewActionSubmitting) return;
    setReviewModalState(null);
    setReviewActionError(null);
  };

  const handleWriteReviewSubmit = async ({ rating, feedback, publicConsent }) => {
    const targetAppt = reviewModalState?.appointment;
    if (!targetAppt?._id) return;

    setReviewActionSubmitting(true);
    setReviewActionError(null);
    try {
      const data = await createReview(
        {
          appointmentId: targetAppt._id,
          rating,
          feedback,
          publicConsent,
        },
        { accessToken, refreshAccessToken }
      );
      if (data?.review) {
        setReviewsByAppointmentId((prev) => ({
          ...prev,
          [targetAppt._id]: data.review,
        }));
      }
      setReviewModalState(null);
      setReviewSuccessNotice(REVIEW_PUBLISHED_TOAST);
      notifyAppointmentsUpdated({ source: 'review_created' });
    } catch (err) {
      const msg = err?.message || 'Failed to submit review. Please try again.';
      setReviewActionError(msg);
      throw new Error(msg);
    } finally {
      setReviewActionSubmitting(false);
    }
  };

  const handleEditReviewSubmit = async ({ rating, feedback }) => {
    const targetReview = reviewModalState?.review;
    if (!targetReview?.id) return;

    setReviewActionSubmitting(true);
    setReviewActionError(null);
    try {
      const data = await editReview(
        targetReview.id,
        { rating, feedback },
        { accessToken, refreshAccessToken }
      );
      if (data?.review) {
        setReviewsByAppointmentId((prev) => ({
          ...prev,
          [data.review.appointmentId]: data.review,
        }));
      }
      setReviewModalState(null);
      setReviewSuccessNotice('Your review has been updated.');
      notifyAppointmentsUpdated({ source: 'review_updated' });
    } catch (err) {
      const msg = err?.message || 'Failed to update review. Please try again.';
      setReviewActionError(msg);
      throw new Error(msg);
    } finally {
      setReviewActionSubmitting(false);
    }
  };

  const handleDeleteReviewConfirm = async () => {
    const targetReview = reviewModalState?.review;
    const targetApptId =
      targetReview?.appointmentId || reviewModalState?.appointment?._id;
    if (!targetReview?.id) return;

    setReviewActionSubmitting(true);
    setReviewActionError(null);
    try {
      await deleteReview(targetReview.id, { accessToken, refreshAccessToken });
      if (targetApptId) {
        setReviewsByAppointmentId((prev) => {
          const next = { ...prev };
          delete next[targetApptId];
          return next;
        });
      }
      setReviewModalState(null);
      setReviewSuccessNotice('Your review has been deleted.');
      notifyAppointmentsUpdated({ source: 'review_deleted' });
    } catch (err) {
      setReviewActionError(err?.message || 'Failed to delete review. Please try again.');
    } finally {
      setReviewActionSubmitting(false);
    }
  };

  return (
    <div className="app-layout">
      <Navbar />

      <main className="main-content">
        <div className="page-header">
          <div>
            <h1 className="page-title">Patient Portal</h1>
            <p className="page-subtitle">
              Welcome back, {user?.name}. Your personal healthcare hub.
            </p>
          </div>
        </div>

        {/* Top Row (2-Column Split): AI Health Assistant (65%) + Next Upcoming Visit (35%) */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '1.25rem',
            marginBottom: '1.5rem',
            alignItems: 'stretch',
          }}
        >
          {/* Left: AI Health Assistant Entry Card (~65%) */}
          <div
            className="card"
            style={{
              flex: '1.85 1 420px',
              background: 'linear-gradient(135deg, #f0fdfa 0%, #ffffff 100%)',
              border: '1px solid #99f6e4',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '1rem',
            }}
          >
            <div style={{ flex: '1 1 260px' }}>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: '#0f766e', margin: '0 0 0.25rem' }}>
                Not sure which doctor to consult?
              </h2>
              <p style={{ fontSize: '0.88rem', color: 'var(--slate-600)', margin: 0 }}>
                Describe your symptoms to MediLink AI to get care navigation guidance and matched specialists near you.
              </p>
            </div>
            <Link
              to="/ai-assistant"
              className="btn btn-primary"
              style={{ textDecoration: 'none', flexShrink: 0 }}
            >
              Chat with AI
            </Link>
          </div>

          {/* Right: Compact Upcoming Appointment Summary Card (~35%) */}
          {(() => {
            const nextAppt = upcomingAppointments[0] || null;
            const nextHospital = (hospitals || []).find(
              (h) => String(h._id || h.id) === String(nextAppt?.hospitalId)
            );
            const nextDoctor = (nextHospital?.doctors || []).find(
              (d) => String(d._id || d.id || d.doctorId) === String(nextAppt?.doctorId)
            );
            const nextDateRaw = nextAppt?.date || nextAppt?.appointmentDate;
            const nextSlot = nextAppt?.slotTime || nextAppt?.timeSlot;
            const nextDoctorName = nextAppt?.doctorName || nextDoctor?.name || 'Doctor';
            const nextHospitalName = nextAppt?.hospitalName || nextHospital?.name || '';
            const nextSpecialization = nextAppt?.specialization || nextDoctor?.specialization || '';
            let countdownLabel = '';
            if (nextDateRaw) {
              const today = new Date();
              today.setHours(0, 0, 0, 0);
              const apptDate = new Date(nextDateRaw);
              apptDate.setHours(0, 0, 0, 0);
              const diffDays = Math.round((apptDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
              if (diffDays === 0) countdownLabel = 'Today';
              else if (diffDays === 1) countdownLabel = 'Tomorrow';
              else if (diffDays > 1) countdownLabel = `In ${diffDays} days`;
            }
            return (
              <div
                className="card"
                style={{
                  flex: '1 1 260px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--slate-500)' }}>
                    Next Visit
                  </span>
                  {countdownLabel && (
                    <span className="badge status-scheduled" style={{ fontSize: '0.72rem' }}>
                      {countdownLabel}
                    </span>
                  )}
                </div>

                {nextAppt ? (
                  <>
                    <div>
                      <div style={{ fontWeight: 700, color: 'var(--slate-900)', fontSize: '0.95rem' }}>
                        {nextDoctorName}
                        {nextSpecialization ? (
                          <span style={{ fontWeight: 500, color: 'var(--slate-500)', fontSize: '0.8rem' }}>
                            {` • ${nextSpecialization}`}
                          </span>
                        ) : null}
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--slate-600)', marginTop: '0.2rem', fontWeight: 500 }}>
                        {nextDateRaw
                          ? new Date(nextDateRaw).toLocaleDateString('en-US', {
                              weekday: 'short',
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })
                          : 'Upcoming'}
                        {nextSlot ? ` • ${nextSlot}` : ''}
                      </div>
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--slate-600)', display: 'flex', flexDirection: 'column', gap: '0.22rem', borderTop: '1px solid var(--slate-100)', paddingTop: '0.45rem' }}>
                      {nextHospitalName && (
                        <div>Hospital: <strong style={{ color: 'var(--slate-800)' }}>{nextHospitalName}</strong></div>
                      )}
                      <div>
                        Patient: <strong style={{ color: 'var(--slate-800)' }}>{nextAppt.patientType === 'DEPENDENT' ? (nextAppt.patientName || 'Family Member') : 'Self'}</strong>
                        {nextAppt.status ? ` • ${String(nextAppt.status).toUpperCase()}` : ''}
                      </div>
                      {(nextAppt.paymentStatus || nextAppt.feeSnapshotPaise !== undefined || nextAppt.amountPaidPaise !== undefined) && (
                        <div>
                          Payment: <strong style={{ color: 'var(--slate-800)' }}>{String(nextAppt.paymentStatus || 'confirmed').toUpperCase()}</strong>
                          {typeof (nextAppt.amountPaidPaise ?? nextAppt.feeSnapshotPaise) === 'number'
                            ? ` (₹${((nextAppt.amountPaidPaise ?? nextAppt.feeSnapshotPaise) / 100).toFixed(2)})`
                            : ''}
                        </div>
                      )}
                      {(nextAppt.appointmentId || nextAppt._id) && (
                        <div style={{ color: 'var(--slate-400)', fontSize: '0.72rem' }}>
                          Ref: #{String(nextAppt.appointmentId || nextAppt._id).slice(-8)}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <div style={{ fontSize: '0.85rem', color: 'var(--slate-500)' }}>
                    No upcoming appointments scheduled.
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        {/* Patient Profile Card */}
        <div className="card" style={{ marginBottom: '1.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1.25rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div className="stat-icon-wrapper" style={{ backgroundColor: 'var(--info-50)', color: 'var(--info-700)', width: '40px', height: '40px' }}>
                <User size={22} />
              </div>
              <div>
                <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--slate-900)' }}>
                  Account Information
                </h2>
                <p style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>
                  Registered MediLink Patient Profile
                </p>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <Link
                to="/patient/profile"
                className="btn btn-outline-primary btn-sm"
                style={{ textDecoration: 'none' }}
              >
                My Profile
              </Link>
              <Link
                to="/patient/medical-records"
                className="btn btn-outline-primary btn-sm"
                style={{ textDecoration: 'none' }}
              >
                My Medical Records
              </Link>
              <Link
                to="/patient/medical-records/reports"
                className="btn btn-outline-primary btn-sm"
                style={{ textDecoration: 'none' }}
              >
                Medical Reports
              </Link>
              <Link
                to="/patient/family-members"
                className="btn btn-outline-primary btn-sm"
                style={{ textDecoration: 'none' }}
              >
                Friends &amp; Family
              </Link>
            </div>
          </div>
          {preselectedDependent && (
            <div className="alert alert-info" style={{ marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>
                Booking for: <strong>{preselectedDependent.fullName}</strong> ({preselectedDependent.relationship})
              </span>
              <button
                type="button"
                className="review-link"
                onClick={() => setPreselectedDependent(null)}
              >
                Clear
              </button>
            </div>
          )}

          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '1rem',
            backgroundColor: 'var(--slate-50)',
            padding: '1.25rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--slate-200)',
          }}>
            <div>
              <span style={{ fontSize: '0.75rem', color: 'var(--slate-500)', fontWeight: 600, textTransform: 'uppercase' }}>
                Full Name
              </span>
              <div style={{ fontWeight: 700, color: 'var(--slate-800)', marginTop: '0.2rem' }}>
                {user?.name}
              </div>
            </div>

            <div>
              <span style={{ fontSize: '0.75rem', color: 'var(--slate-500)', fontWeight: 600, textTransform: 'uppercase' }}>
                Email Address
              </span>
              <div style={{ fontWeight: 600, color: 'var(--slate-800)', marginTop: '0.2rem' }}>
                {user?.email}
              </div>
            </div>

            <div>
              <span style={{ fontSize: '0.75rem', color: 'var(--slate-500)', fontWeight: 600, textTransform: 'uppercase' }}>
                Patient ID
              </span>
              <div style={{ marginTop: '0.2rem', display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                <span className="code-chip" title={user?.id || ''}>
                  {formattedPatientId}
                </span>
                <button
                  type="button"
                  onClick={handleCopyPatientId}
                  className="btn btn-secondary btn-sm"
                  style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                  title="Copy full Patient ID"
                >
                  {copiedPatientId ? <Check size={13} style={{ color: 'var(--primary-600)' }} /> : <Copy size={13} />}
                  <span>{copiedPatientId ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Book an Appointment — Hospital -> Category -> Doctor -> Booking */}
        <div className="card" style={{ marginBottom: '1.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.25rem' }}>
            <div className="stat-icon-wrapper" style={{ width: '40px', height: '40px' }}>
              <HeartPulse size={22} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--slate-900)' }}>
                Book an Appointment
              </h2>
              <p style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>
                Choose a hospital, category, and doctor to schedule a visit
              </p>
            </div>
          </div>

          {/* Step: Hospitals */}
          {step === STEP.HOSPITALS && (
            <>
              {hospitalsError && (
                <div className="alert alert-error" style={{ marginBottom: '1rem' }}>
                  <AlertCircle size={18} style={{ flexShrink: 0 }} />
                  <div>{hospitalsError}</div>
                </div>
              )}
              <HospitalDiscoverySection
                onSelectHospital={chooseHospital}
                selectingHospitalId={selectingHospitalId}
              />
            </>
          )}

          {/* Step: Categories */}
          {step === STEP.CATEGORIES && selectedHospital && (
            <>
              <BackBar onBack={() => backTo(STEP.HOSPITALS)} label="Back to Hospitals" />
              <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--slate-800)', marginBottom: '1rem' }}>
                {selectedHospital.name} — Choose a Category
              </h3>

              {(selectedHospital.departments || []).length === 0 ? (
                <p style={{ color: 'var(--slate-500)' }}>This hospital has no listed departments yet.</p>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '1rem' }}>
                  {selectedHospital.departments.map((dept) => {
                    const count = (selectedHospital.doctors || []).filter(
                      (d) => (d.specialization || 'General Medicine') === dept
                    ).length;
                    const catObj = (selectedHospital.categories || []).find(
                      (c) => c.name?.toLowerCase() === dept.toLowerCase()
                    );
                    const catFee = catObj ? catObj.effectiveFee : (selectedHospital.defaultFee ?? 200);
                    return (
                      <div
                        key={dept}
                        className="card card-clickable"
                        onClick={() => chooseCategory(dept)}
                        style={{ textAlign: 'center', padding: '1.5rem 1rem' }}
                      >
                        <Stethoscope size={26} style={{ color: 'var(--primary-600)', margin: '0 auto 0.625rem' }} />
                        <div style={{ fontWeight: 700, color: 'var(--slate-900)' }}>{dept}</div>
                        <div style={{ fontSize: '0.8125rem', color: 'var(--slate-500)', marginTop: '0.25rem' }}>
                          {count} doctor{count !== 1 ? 's' : ''} available
                        </div>
                        <div style={{ marginTop: '0.5rem' }}>
                          <span className="badge doctor" style={{ fontSize: '0.75rem', textTransform: 'none' }}>
                            {formatFeeDisplay(catFee)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* Step: Doctors */}
          {step === STEP.DOCTORS && selectedHospital && selectedCategory && (
            <>
              <BackBar onBack={() => backTo(STEP.CATEGORIES)} label="Back to Categories" />
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '0.75rem',
                  marginBottom: '1rem',
                }}
              >
                <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--slate-800)', margin: 0 }}>
                  {selectedCategory} — Choose a Doctor
                </h3>
                {doctorsInCategory.length > 1 && (
                  <label style={{ fontSize: '0.8125rem', color: 'var(--slate-600)', fontWeight: 600 }}>
                    Sort:{' '}
                    <select
                      value={doctorSort}
                      onChange={(e) => setDoctorSort(e.target.value)}
                      className="form-select"
                      style={{ display: 'inline-block', width: 'auto', padding: '0.3rem 0.5rem', fontSize: '0.8125rem' }}
                    >
                      <option value="default">Default</option>
                      <option value="highest_rated">Highest Rated</option>
                    </select>
                  </label>
                )}
              </div>

              {doctorsInCategory.length === 0 ? (
                <div className="placeholder-box" style={{ minHeight: '140px' }}>
                  <div className="placeholder-icon">
                    <Stethoscope size={24} />
                  </div>
                  <div className="placeholder-title">No Doctors in This Category</div>
                  <p className="placeholder-text">
                    There are currently no doctors assigned to {selectedCategory} at {selectedHospital.name}.
                  </p>
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '1rem' }}>
                  {(doctorSort === 'highest_rated'
                    ? sortDoctorsByRating(doctorsInCategory)
                    : doctorsInCategory
                  ).map((doctor) => {
                    const docFee =
                      doctor.effectiveFee !== undefined && doctor.effectiveFee !== null
                        ? doctor.effectiveFee
                        : (selectedHospital.defaultFee ?? 200);
                    return (
                      <div
                        key={doctor.doctorId}
                        className="card card-clickable"
                        onClick={() => chooseDoctor(doctor)}
                        style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '0.85rem' }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
                          <div style={{
                            width: '40px', height: '40px', borderRadius: '50%',
                            backgroundColor: 'var(--primary-100)', color: 'var(--primary-800)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            fontWeight: 700, flexShrink: 0,
                          }}>
                            {doctor.name ? doctor.name.charAt(0) : 'D'}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 700, color: 'var(--slate-900)' }}>{doctor.name}</div>
                            <div style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>{doctor.specialization}</div>
                            <div style={{ marginTop: '0.25rem' }}>
                              <DoctorRatingBadge ratingSummary={doctor.ratingSummary} size={13} />
                            </div>
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', paddingTop: '0.65rem', borderTop: '1px solid var(--slate-100)' }}>
                          <span className="badge doctor" style={{ fontSize: '0.75rem', textTransform: 'none' }}>
                            {formatFeeDisplay(docFee)}
                          </span>
                          <Link
                            to={`/doctors/${encodeURIComponent(doctor.doctorId)}`}
                            onClick={(e) => e.stopPropagation()}
                            className="review-link"
                            style={{ fontSize: '0.75rem', whiteSpace: 'nowrap' }}
                          >
                            View Reviews
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* Step: Booking & Slot Selection */}
          {step === STEP.BOOKING && selectedHospital && selectedDoctor && (
            <>
              <BackBar onBack={() => backTo(STEP.DOCTORS)} label="Back to Doctors" />

              {/* Selected Doctor Summary Card */}
              <div
                style={{
                  backgroundColor: 'var(--slate-50)',
                  border: '1px solid var(--slate-200)',
                  borderRadius: 'var(--radius-md)',
                  padding: '1.25rem',
                  marginBottom: '1.5rem',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '1rem',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                    <Stethoscope size={18} style={{ color: 'var(--primary-600)' }} />
                    <h3 style={{ fontSize: '1.125rem', fontWeight: 700, color: 'var(--slate-900)', margin: 0 }}>
                      {selectedDoctor.name}
                    </h3>
                  </div>
                  <div style={{ fontSize: '0.875rem', color: 'var(--primary-700)', fontWeight: 600, marginBottom: '0.375rem' }}>
                    {selectedDoctor.specialization}
                  </div>
                  <div style={{ marginBottom: '0.375rem' }}>
                    <DoctorRatingBadge ratingSummary={selectedDoctor.ratingSummary} size={14} />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--slate-500)', fontSize: '0.875rem' }}>
                    <Building2 size={15} />
                    <span>{selectedHospital.name}</span>
                    {selectedHospital.address && <span>• {selectedHospital.address}</span>}
                  </div>
                </div>

                <div
                  style={{
                    backgroundColor: '#ffffff',
                    border: '1px solid var(--primary-200)',
                    borderRadius: 'var(--radius-md)',
                    padding: '0.75rem 1rem',
                    textAlign: 'right',
                  }}
                >
                  <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', color: 'var(--slate-500)', fontWeight: 700 }}>
                    Consultation Fee
                  </div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--primary-700)' }}>
                    {formatFeeDisplay(selectedDoctor.effectiveFee ?? selectedHospital.defaultFee ?? 200)}
                  </div>
                </div>
              </div>

              {/* Success Notification */}
              {selectedHospital?.isDemo && (
                <div className="alert alert-warning" style={{ marginBottom: '1rem' }}>
                  <AlertCircle size={18} style={{ flexShrink: 0 }} />
                  <div>
                    This is a demonstration hospital. Appointments are for testing purposes only and do not provide real medical services.
                  </div>
                </div>
              )}

              {bookingSuccess && (
                <div className="alert alert-success" style={{ marginBottom: '1.5rem' }}>
                  <CheckCircle size={18} style={{ flexShrink: 0 }} />
                  <div>{bookingSuccess}</div>
                </div>
              )}

              {/* Error Notification */}
              {bookingError && (
                <div className="alert alert-error" style={{ marginBottom: '1.5rem' }}>
                  <AlertCircle size={18} style={{ flexShrink: 0 }} />
                  <div>{bookingError}</div>
                </div>
              )}

              {/* Date Selection Bar */}
              <div
                style={{
                  backgroundColor: '#ffffff',
                  border: '1px solid var(--slate-200)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '1.25rem',
                  marginBottom: '1.5rem',
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', marginBottom: '1rem' }}>
                  <div>
                    <h4 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--slate-900)', margin: '0 0 0.25rem' }}>
                      Choose Appointment Date
                    </h4>
                    <p style={{ fontSize: '0.8125rem', color: 'var(--slate-500)', margin: 0 }}>
                      Select a date to view real-time slot availability for{' '}
                      {selectedDoctor.name.startsWith('Dr.')
                        ? selectedDoctor.name
                        : `Dr. ${selectedDoctor.name}`}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => fetchSlots(selectedDoctor.doctorId, selectedDate)}
                    disabled={loadingSlots}
                    className="btn btn-secondary btn-sm"
                    style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}
                    title="Refresh slots"
                  >
                    <RefreshCw size={14} className={loadingSlots ? 'spin' : ''} />
                    <span>{loadingSlots ? 'Refreshing...' : 'Refresh Availability'}</span>
                  </button>
                </div>

                {/* Quick Date Pills & Date Input */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
                  {[0, 1, 2, 3].map((daysAhead) => {
                    const d = new Date();
                    d.setDate(d.getDate() + daysAhead);
                    const offset = d.getTimezoneOffset() * 60000;
                    const dateStr = new Date(d.getTime() - offset).toISOString().split('T')[0];

                    const label =
                      daysAhead === 0
                        ? 'Today'
                        : daysAhead === 1
                          ? 'Tomorrow'
                          : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

                    const isSelected = selectedDate === dateStr;

                    return (
                      <button
                        key={dateStr}
                        type="button"
                        onClick={() => handleDateChange(dateStr)}
                        className={`btn btn-sm ${isSelected ? 'btn-primary' : 'btn-secondary'}`}
                        style={{
                          borderRadius: '999px',
                          padding: '0.375rem 0.875rem',
                          fontWeight: isSelected ? 700 : 500,
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginLeft: 'auto' }}>
                    <Calendar size={16} style={{ color: 'var(--slate-400)' }} />
                    <input
                      type="date"
                      className="form-input"
                      style={{ padding: '0.375rem 0.625rem', fontSize: '0.875rem', width: 'auto' }}
                      min={getTodayDateString()}
                      value={selectedDate}
                      onChange={(e) => handleDateChange(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* Slot Availability Section */}
              <div
                style={{
                  backgroundColor: '#ffffff',
                  border: '1px solid var(--slate-200)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '1.25rem',
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1.25rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <Clock size={18} style={{ color: 'var(--primary-600)' }} />
                    <h4 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--slate-900)', margin: 0 }}>
                      Available Consultation Slots
                    </h4>
                  </div>

                  {/* Status Legend */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', fontSize: '0.75rem', color: 'var(--slate-600)' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                      <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: 'var(--success-500, #22c55e)' }}></span>
                      Available
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                      <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: 'var(--warning-500, #f59e0b)' }}></span>
                      On Hold (10m)
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                      <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: 'var(--slate-400, #94a3b8)' }}></span>
                      Booked
                    </span>
                  </div>
                </div>

                {loadingSlots ? (
                  <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--slate-500)' }}>
                    <div style={{ fontSize: '0.9375rem', fontWeight: 600 }}>Checking doctor availability...</div>
                    <p style={{ fontSize: '0.8125rem', marginTop: '0.25rem' }}>Loading verified slots from schedule</p>
                  </div>
                ) : slotsError ? (
                  <div className="alert alert-error" style={{ margin: 0 }}>
                    <AlertCircle size={18} style={{ flexShrink: 0 }} />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                      <span>{slotsError}</span>
                      <button
                        type="button"
                        onClick={() => fetchSlots(selectedDoctor.doctorId, selectedDate)}
                        className="btn btn-secondary btn-sm"
                        style={{ marginLeft: '1rem' }}
                      >
                        Retry
                      </button>
                    </div>
                  </div>
                ) : slots.length === 0 ? (
                  <div className="placeholder-box" style={{ minHeight: '160px' }}>
                    <Clock size={28} style={{ color: 'var(--slate-400)' }} />
                    <div className="placeholder-title">No Slots Found</div>
                    <p className="placeholder-text">Please choose another date above to view availability.</p>
                  </div>
                ) : (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(135px, 1fr))',
                      gap: '0.75rem',
                    }}
                  >
                    {slots.map((slot) => {
                      const isHoldingThis = holdingSlotDatetime === slot.datetime;
                      const isAvailable = slot.status === 'available';
                      const isHeld = slot.status === 'held';
                      const isHeldByMe = isHeld && slot.isHeldByMe;
                      const isBooked = slot.status === 'booked';
                      const isPast = slot.status === 'past';

                      // Style determination
                      let btnBg = '#ffffff';
                      let btnBorder = '1px solid var(--slate-200)';
                      let btnColor = 'var(--slate-800)';
                      let cursor = 'pointer';
                      let statusText = 'Available';
                      let statusBadgeColor = 'var(--success-700, #15803d)';
                      let statusBadgeBg = 'var(--success-50, #f0fdf4)';

                      if (isHeldByMe) {
                        btnBg = 'var(--primary-50, #f0f9ff)';
                        btnBorder = '2px solid var(--primary-600, #0284c7)';
                        btnColor = 'var(--primary-900, #0c4a6e)';
                        statusText = 'Your Hold';
                        statusBadgeColor = 'var(--primary-700, #0369a1)';
                        statusBadgeBg = 'var(--primary-100, #e0f2fe)';
                      } else if (isHeld) {
                        btnBg = 'var(--warning-50, #fffbeb)';
                        btnBorder = '1.5px solid var(--warning-300, #fcd34d)';
                        btnColor = 'var(--warning-800, #92400e)';
                        cursor = 'not-allowed';
                        statusText = 'Held';
                        statusBadgeColor = 'var(--warning-700, #b45309)';
                        statusBadgeBg = 'var(--warning-100, #fef3c7)';
                      } else if (isBooked) {
                        btnBg = 'var(--slate-100, #f1f5f9)';
                        btnBorder = '1px solid var(--slate-200, #e2e8f0)';
                        btnColor = 'var(--slate-400, #94a3b8)';
                        cursor = 'not-allowed';
                        statusText = 'Booked';
                        statusBadgeColor = 'var(--slate-500, #64748b)';
                        statusBadgeBg = 'var(--slate-200, #e2e8f0)';
                      } else if (isPast) {
                        btnBg = 'var(--slate-50, #f8fafc)';
                        btnBorder = '1px dashed var(--slate-200, #e2e8f0)';
                        btnColor = 'var(--slate-400, #94a3b8)';
                        cursor = 'not-allowed';
                        statusText = 'Past';
                        statusBadgeColor = 'var(--slate-400, #94a3b8)';
                        statusBadgeBg = 'var(--slate-100, #f1f5f9)';
                      }

                      return (
                        <button
                          key={slot.datetime}
                          type="button"
                          onClick={() => handleSlotClick(slot)}
                          disabled={isBooked || isPast || (isHeld && !isHeldByMe) || isHoldingThis}
                          style={{
                            backgroundColor: btnBg,
                            border: btnBorder,
                            color: btnColor,
                            borderRadius: 'var(--radius-md)',
                            padding: '0.75rem 0.5rem',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '0.375rem',
                            cursor,
                            transition: 'all 0.15s ease',
                            boxShadow: isAvailable || isHeldByMe ? 'var(--shadow-sm)' : 'none',
                            position: 'relative',
                            opacity: isBooked || isPast || (isHeld && !isHeldByMe) ? 0.75 : 1,
                          }}
                          className={isAvailable ? 'card-clickable' : ''}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', fontWeight: 700, fontSize: '0.9375rem' }}>
                            {isHeld ? <Lock size={13} /> : <Clock size={13} />}
                            <span>{slot.time}</span>
                          </div>

                          <span
                            style={{
                              fontSize: '0.6875rem',
                              fontWeight: 700,
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                              padding: '0.125rem 0.5rem',
                              borderRadius: '999px',
                              backgroundColor: statusBadgeBg,
                              color: statusBadgeColor,
                            }}
                          >
                            {isHoldingThis ? 'Holding...' : statusText}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* My Appointments */}
        <div className="card" style={{ marginBottom: '1.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div className="stat-icon-wrapper" style={{ width: '40px', height: '40px' }}>
                <Calendar size={22} />
              </div>
              <div>
                <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--slate-900)' }}>
                  My Appointments
                </h2>
                <p style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>
                  Your scheduled and past visits
                </p>
              </div>
            </div>
            {appointments.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={fetchAppointments}
                style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}
              >
                <RefreshCw size={14} /> Refresh
              </button>
            )}
          </div>

          {/* Filter Tabs */}
          <div
            style={{
              display: 'flex',
              gap: '0.5rem',
              marginBottom: '1.25rem',
              borderBottom: '1px solid var(--slate-200)',
              paddingBottom: '0.5rem',
            }}
          >
            <button
              type="button"
              onClick={() => {
                setAppointmentsTab('upcoming');
                setShowAllAppointments(false);
              }}
              style={{
                background: appointmentsTab === 'upcoming' ? 'var(--primary-50)' : 'transparent',
                color: appointmentsTab === 'upcoming' ? 'var(--primary-700)' : 'var(--slate-600)',
                border: appointmentsTab === 'upcoming' ? '1px solid var(--primary-200)' : '1px solid transparent',
                borderRadius: 'var(--radius-sm)',
                padding: '0.375rem 0.75rem',
                fontSize: '0.8125rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.375rem',
              }}
            >
              <span>Upcoming</span>
              <span
                style={{
                  background: appointmentsTab === 'upcoming' ? 'var(--primary-200)' : 'var(--slate-100)',
                  color: appointmentsTab === 'upcoming' ? 'var(--primary-800)' : 'var(--slate-600)',
                  fontSize: '0.7rem',
                  padding: '0.1rem 0.4rem',
                  borderRadius: '999px',
                }}
              >
                {upcomingAppointments.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAppointmentsTab('all');
                setShowAllAppointments(false);
              }}
              style={{
                background: appointmentsTab === 'all' ? 'var(--primary-50)' : 'transparent',
                color: appointmentsTab === 'all' ? 'var(--primary-700)' : 'var(--slate-600)',
                border: appointmentsTab === 'all' ? '1px solid var(--primary-200)' : '1px solid transparent',
                borderRadius: 'var(--radius-sm)',
                padding: '0.375rem 0.75rem',
                fontSize: '0.8125rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.375rem',
              }}
            >
              <span>All Appointments</span>
              <span
                style={{
                  background: appointmentsTab === 'all' ? 'var(--primary-200)' : 'var(--slate-100)',
                  color: appointmentsTab === 'all' ? 'var(--primary-800)' : 'var(--slate-600)',
                  fontSize: '0.7rem',
                  padding: '0.1rem 0.4rem',
                  borderRadius: '999px',
                }}
              >
                {appointments.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAppointmentsTab('past');
                setShowAllAppointments(false);
              }}
              style={{
                background: appointmentsTab === 'past' ? 'var(--primary-50)' : 'transparent',
                color: appointmentsTab === 'past' ? 'var(--primary-700)' : 'var(--slate-600)',
                border: appointmentsTab === 'past' ? '1px solid var(--primary-200)' : '1px solid transparent',
                borderRadius: 'var(--radius-sm)',
                padding: '0.375rem 0.75rem',
                fontSize: '0.8125rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.375rem',
              }}
            >
              <span>Past &amp; Cancelled</span>
              <span
                style={{
                  background: appointmentsTab === 'past' ? 'var(--primary-200)' : 'var(--slate-100)',
                  color: appointmentsTab === 'past' ? 'var(--primary-800)' : 'var(--slate-600)',
                  fontSize: '0.7rem',
                  padding: '0.1rem 0.4rem',
                  borderRadius: '999px',
                }}
              >
                {pastAppointments.length}
              </span>
            </button>
          </div>

          {/* Identity Filter: All / My Appointments / Friends & Family */}
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
            {[
              { key: 'ALL', label: 'All' },
              { key: 'SELF', label: 'My Appointments' },
              { key: 'DEPENDENT', label: 'Friends & Family' },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                className={`btn btn-sm ${patientTypeFilter === item.key ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setPatientTypeFilter(item.key);
                  setShowAllAppointments(false);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>

          {cancellationSuccess && (
            <div
              className="alert alert-success"
              style={{
                marginBottom: '1rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <CheckCircle size={18} style={{ color: 'var(--success-600)', flexShrink: 0 }} />
                <span>{cancellationSuccess}</span>
              </div>
              <button
                type="button"
                onClick={() => setCancellationSuccess(null)}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--success-700)',
                  display: 'flex',
                  alignItems: 'center',
                  padding: '0.25rem',
                }}
                aria-label="Dismiss message"
              >
                <X size={16} />
              </button>
            </div>
          )}

          {loadingAppointments ? (
            <p style={{ color: 'var(--slate-500)' }}>Loading your appointments...</p>
          ) : appointmentsError ? (
            <div className="alert alert-error" style={{ margin: 0 }}>
              <AlertCircle size={18} style={{ flexShrink: 0 }} />
              <div>{appointmentsError}</div>
            </div>
          ) : displayedAppointments.length === 0 ? (
            <div className="placeholder-box" style={{ minHeight: '140px' }}>
              <div className="placeholder-icon">
                <Calendar size={24} />
              </div>
              <div className="placeholder-title">
                {appointmentsTab === 'upcoming'
                  ? 'No Upcoming Appointments'
                  : appointmentsTab === 'past'
                    ? 'No Past or Cancelled Appointments'
                    : 'No Appointments Yet'}
              </div>
              <p className="placeholder-text">
                {appointmentsTab === 'upcoming'
                  ? 'Book an appointment above to see your scheduled visits here.'
                  : 'Your appointment history will appear here.'}
              </p>
            </div>
          ) : (
            <>
              <div className="table-container">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date &amp; Time</th>
                      <th>Doctor</th>
                      <th>Patient</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleAppointments.map((appt) => (
                      <tr key={appt._id}>
                        <td style={{ fontWeight: 600 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                            <Clock size={15} style={{ color: 'var(--slate-400)' }} />
                            <span>{new Date(appt.date).toLocaleString()}</span>
                          </div>
                        </td>
                        <td title={appt.doctorId || ''}>
                          {(() => {
                            const meta = doctorMetaById[appt.doctorId];
                            const fallback = formatDoctorFallback(appt.doctorId);
                            const docName = meta?.doctorName || appt.doctorName || fallback.doctorName;
                            const docSpec = meta?.specialization || appt.specialization || fallback.specialization;
                            return (
                              <div>
                                <div style={{ fontWeight: 600, color: 'var(--slate-800)' }}>
                                  {docName}
                                </div>
                                <div style={{ fontSize: '0.75rem', color: 'var(--slate-500)', marginTop: '0.1rem' }}>
                                  {docSpec}
                                </div>
                              </div>
                            );
                          })()}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, color: 'var(--slate-800)' }}>
                            {appt.patientSnapshot?.fullName || appt.patientName || user?.name}
                          </div>
                          {appt.patientType === 'DEPENDENT' && (
                            <div style={{ marginTop: '0.2rem' }}>
                              <span className="badge department" style={{ fontSize: '0.7rem', textTransform: 'none' }}>
                                Booked for: {appt.patientSnapshot?.fullName || appt.patientName}
                                {appt.patientSnapshot?.relationship ? ` (${appt.patientSnapshot.relationship})` : ''}
                              </span>
                            </div>
                          )}
                          {appt.issueDescription && (
                            <div style={{ fontSize: '0.75rem', color: 'var(--slate-500)', fontStyle: 'italic', marginTop: '0.1rem' }}>
                              {appt.issueDescription}
                            </div>
                          )}
                        </td>
                        <td>
                          <div>
                            <span className={`badge status-${appt.status?.toLowerCase()}`}>
                              {appt.status}
                            </span>
                            {appt.status === 'cancelled' && appt.cancellationReason && (
                              <div
                                style={{
                                  fontSize: '0.75rem',
                                  color: 'var(--danger-700)',
                                  marginTop: '0.35rem',
                                  maxWidth: '240px',
                                  lineHeight: 1.3,
                                }}
                                title={appt.cancellationReason}
                              >
                                <strong style={{ fontWeight: 600 }}>Reason:</strong> {appt.cancellationReason}
                              </div>
                            )}
                          </div>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {(() => {
                            const existingReview = reviewsByAppointmentId[appt._id] || null;
                            const docMeta = doctorMetaById[appt.doctorId] || null;
                            const canCancel = appt.status === 'scheduled';
                            const hasReviewUi =
                              Boolean(existingReview) || isAppointmentEligibleForReview(appt);

                            if (!canCancel && !hasReviewUi) {
                              return (
                                <span style={{ fontSize: '0.75rem', color: 'var(--slate-400)' }}>
                                  —
                                </span>
                              );
                            }

                            return (
                              <div
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'flex-end',
                                  gap: '0.5rem',
                                  flexWrap: 'wrap',
                                }}
                              >
                                {canCancel && (
                                  <>
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      style={{
                                        padding: '0.25rem 0.625rem',
                                        fontSize: '0.75rem',
                                        fontWeight: 600,
                                      }}
                                      onClick={() => setReschedulingAppointment(appt)}
                                    >
                                      Reschedule
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-danger btn-sm"
                                      style={{
                                        padding: '0.25rem 0.625rem',
                                        fontSize: '0.75rem',
                                        fontWeight: 600,
                                      }}
                                      onClick={() => setCancellingAppointment(appt)}
                                    >
                                      Cancel
                                    </button>
                                  </>
                                )}
                                <PatientReviewActions
                                  appointment={appt}
                                  review={existingReview}
                                  doctorMeta={docMeta}
                                  onWriteReview={(a, meta) => {
                                    setReviewActionError(null);
                                    setReviewModalState({
                                      mode: 'write',
                                      appointment: a,
                                      review: null,
                                      doctorMeta: meta,
                                    });
                                  }}
                                  onViewReview={(rev, a, meta) => {
                                    setReviewActionError(null);
                                    setReviewModalState({
                                      mode: 'view',
                                      appointment: a,
                                      review: rev,
                                      doctorMeta: meta,
                                    });
                                  }}
                                  onEditReview={(rev, a, meta) => {
                                    setReviewActionError(null);
                                    setReviewModalState({
                                      mode: 'edit',
                                      appointment: a,
                                      review: rev,
                                      doctorMeta: meta,
                                    });
                                  }}
                                  onDeleteReview={(rev, a, meta) => {
                                    setReviewActionError(null);
                                    setReviewModalState({
                                      mode: 'delete',
                                      appointment: a,
                                      review: rev,
                                      doctorMeta: meta,
                                    });
                                  }}
                                />
                              </div>
                            );
                          })()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {hasMoreAppointments && (
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: '1rem' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowAllAppointments((prev) => !prev)}
                  >
                    {showAllAppointments
                      ? 'Show Less'
                      : `Show More (${displayedAppointments.length - APPOINTMENTS_PREVIEW_COUNT} more)`}
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* My Payment History */}
        <PaymentHistorySection
          payments={payments}
          loading={loadingPayments}
          error={paymentsError}
          onRefresh={fetchPaymentHistory}
          doctorMetaById={doctorMetaById}
          onBookAppointment={() => {
            setStep(STEP.HOSPITALS);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onRetryPayment={(tx) => {
            if (tx?.holdId) {
              navigate(`/checkout?holdId=${encodeURIComponent(tx.holdId)}`);
            } else {
              setStep(STEP.HOSPITALS);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
          }}
        />
      </main>

      {/* 5-Minute Slot Hold Booking Modal */}
      {isBookingModalOpen && activeHold && (
        <BookingModal
          isOpen={isBookingModalOpen}
          onClose={() => {
            setIsBookingModalOpen(false);
            setActiveHold(null);
            if (selectedDoctor?.doctorId) {
              fetchSlots(selectedDoctor.doctorId, selectedDate);
            }
          }}
          hold={activeHold}
          patient={user}
          doctor={selectedDoctor}
          hospital={selectedHospital}
          initialDependent={preselectedDependent}
          onConfirmed={handleBookingConfirmed}
          onExpired={() => {
            if (selectedDoctor?.doctorId) {
              fetchSlots(selectedDoctor.doctorId, selectedDate);
            }
          }}
        />
      )}

      {/* Appointment Cancellation Modal */}
      {cancellingAppointment && (
        <CancellationModal
          isOpen={!!cancellingAppointment}
          onClose={() => setCancellingAppointment(null)}
          appointment={cancellingAppointment}
          onSuccess={handleCancellationSuccess}
          role="patient"
          user={user}
          token={accessToken}
        />
      )}

      {reschedulingAppointment && (
        <RescheduleModal
          isOpen={!!reschedulingAppointment}
          appointment={reschedulingAppointment}
          onClose={() => setReschedulingAppointment(null)}
          onRescheduled={() => {
            setBookingSuccess('Appointment rescheduled successfully.');
            fetchAppointments();
          }}
        />
      )}

      {/* Patient Appointment History Review Modals */}
      {reviewModalState?.mode === 'write' && (
        <ReviewModal
          isOpen
          onClose={closeReviewModal}
          onMaybeLater={closeReviewModal}
          onSubmit={handleWriteReviewSubmit}
          doctorName={reviewModalState.doctorMeta?.doctorName || 'Doctor'}
          specialization={reviewModalState.doctorMeta?.specialization || 'Consultation'}
          hospitalName={reviewModalState.doctorMeta?.hospitalName || 'MediLink Hospital'}
          consultationDate={
            reviewModalState.appointment?.completedAt || reviewModalState.appointment?.date
          }
          isCaregiverReview={reviewModalState.appointment?.patientType === 'DEPENDENT'}
          isSubmitting={reviewActionSubmitting}
          error={reviewActionError}
        />
      )}

      <ViewReviewModal
        isOpen={reviewModalState?.mode === 'view'}
        onClose={closeReviewModal}
        review={reviewModalState?.review}
        doctorMeta={reviewModalState?.doctorMeta}
        appointment={reviewModalState?.appointment}
      />

      <EditReviewModal
        isOpen={reviewModalState?.mode === 'edit'}
        onClose={closeReviewModal}
        review={reviewModalState?.review}
        doctorMeta={reviewModalState?.doctorMeta}
        onSubmit={handleEditReviewSubmit}
        isSubmitting={reviewActionSubmitting}
        error={reviewActionError}
      />

      <DeleteReviewModal
        isOpen={reviewModalState?.mode === 'delete'}
        onClose={closeReviewModal}
        onConfirm={handleDeleteReviewConfirm}
        review={reviewModalState?.review}
        doctorMeta={reviewModalState?.doctorMeta}
        isDeleting={reviewActionSubmitting}
        error={reviewActionError}
      />

      {reviewSuccessNotice && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'fixed',
            bottom: '1.25rem',
            left: '1.25rem',
            zIndex: 1100,
            background: '#065f46',
            color: '#ffffff',
            padding: '0.8rem 1rem',
            borderRadius: '12px',
            boxShadow: '0 10px 25px rgba(6, 78, 59, 0.25)',
            display: 'flex',
            alignItems: 'center',
            gap: '0.65rem',
            fontSize: '0.875rem',
            fontWeight: 600,
          }}
        >
          <span>{reviewSuccessNotice}</span>
          <button
            type="button"
            onClick={() => setReviewSuccessNotice(null)}
            style={{
              background: 'transparent',
              border: 0,
              color: '#d1fae5',
              cursor: 'pointer',
              fontWeight: 700,
            }}
            aria-label="Dismiss notice"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}

function BackBar({ onBack, label }) {
  return (
    <button
      type="button"
      onClick={onBack}
      className="btn btn-secondary btn-sm"
      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', marginBottom: '1.25rem' }}
    >
      <ArrowLeft size={16} />
      <span>{label}</span>
    </button>
  );
}