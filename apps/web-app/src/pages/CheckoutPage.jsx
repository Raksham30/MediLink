import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import { authFetch } from '../utils/api';
import { formatINR } from '../utils/currency';
import { loadRazorpayScript, setRazorpayCheckoutActive } from '../utils/razorpay';
import {
  Calendar,
  Clock,
  Building2,
  Stethoscope,
  User,
  AlertCircle,
  CheckCircle,
  ArrowLeft,
  ShieldCheck,
  CreditCard,
  Check,
  ChevronRight,
  Sparkles,
  Loader2,
  RefreshCw,
} from 'lucide-react';

const APPOINTMENT_API_URL =
  import.meta.env.VITE_APPOINTMENT_API_URL || 'http://localhost:5003';
const PAYMENT_API_URL =
  import.meta.env.VITE_PAYMENT_API_URL || 'http://localhost:5004';

export default function CheckoutPage() {
  const { user, accessToken, refreshAccessToken } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [checkoutData, setCheckoutData] = useState(() => {
    if (location.state?.hold) {
      return location.state;
    }
    try {
      const cached = sessionStorage.getItem('medilink_checkout_data');
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (e) {
      console.warn('Failed to parse cached checkout data:', e);
    }
    return null;
  });

  const [timeLeft, setTimeLeft] = useState(600);
  const [submitting, setSubmitting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [error, setError] = useState(null);
  const [paymentInfoMessage, setPaymentInfoMessage] = useState(null);
  const [paymentRecord, setPaymentRecord] = useState(null);
  const [bookingSuccess, setBookingSuccess] = useState(null);

  const razorpayModalRef = useRef(null);
  const isSubmittingRef = useRef(false);

  const holdId = checkoutData?.hold?.holdId || checkoutData?.hold?._id;
  const lockedAmount =
    checkoutData?.hold?.amount !== undefined && checkoutData?.hold?.amount !== null
      ? Number(checkoutData.hold.amount)
      : 200;
  const isFreeConsultation = lockedAmount === 0;

  // Countdown timer for slot hold expiration
  useEffect(() => {
    const expiresAt =
      checkoutData?.expiresAt || checkoutData?.hold?.expiresAt;
    if (!expiresAt) return;

    const calculateRemaining = () => {
      const expiresMs = new Date(expiresAt).getTime();
      return Math.max(0, Math.ceil((expiresMs - Date.now()) / 1000));
    };

    const initial = calculateRemaining();
    setTimeLeft(initial);

    if (initial <= 0) return;

    const interval = setInterval(() => {
      const remaining = calculateRemaining();
      setTimeLeft(remaining);
      if (remaining <= 0) {
        clearInterval(interval);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [checkoutData?.expiresAt, checkoutData?.hold?.expiresAt]);

  const isExpired = timeLeft <= 0;
  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  // Ensure Razorpay blocking flag is cleared if user leaves checkout
  useEffect(() => {
    return () => {
      setRazorpayCheckoutActive(false);
    };
  }, []);

  // Close Razorpay modal if hold expires while user hasn't paid yet
  useEffect(() => {
    if (isExpired && razorpayModalRef.current && typeof razorpayModalRef.current.close === 'function') {
      try {
        razorpayModalRef.current.close();
      } catch {
        // ignore if already closed
      }
    }
  }, [isExpired]);

  // Reconcile payment status on mount / page refresh
  const reconcilePaymentStatus = useCallback(async () => {
    if (!holdId || !accessToken || isFreeConsultation) return null;

    try {
      const res = await authFetch(
        `${PAYMENT_API_URL}/api/payments/hold/${encodeURIComponent(holdId)}`,
        { method: 'GET' },
        { accessToken, refreshAccessToken }
      );
      if (!res.ok) return null;
      const data = await res.json();
      const payment = data.data;
      if (!payment) return null;

      setPaymentRecord(payment);

      if (payment.status === 'captured' && payment.bookingStatus === 'confirmed' && payment.appointmentId) {
        try {
          sessionStorage.removeItem('medilink_checkout_data');
        } catch {
          // ignore
        }
        setBookingSuccess({
          _id: payment.appointmentId,
          date: checkoutData?.hold?.date || payment.appointmentDate,
          patientName: checkoutData?.patientName || payment.patientName,
          issueDescription: checkoutData?.issueDescription || '',
          amount: payment.amount,
          paymentStatus: 'paid',
          razorpayPaymentId: payment.razorpayPaymentId,
          paymentId: payment.paymentId,
        });
      } else if (payment.bookingStatus === 'refund_required' || payment.status === 'refund_pending' || payment.status === 'refunded') {
        setError(
          `Your payment (${formatINR(payment.amount)}) was captured, but the appointment slot could not be confirmed (${payment.refundReason || 'slot unavailable'}). A full refund has been initiated (Status: ${payment.refundStatus}).`
        );
        setPaymentInfoMessage(null);
      } else if (payment.status === 'captured' && payment.bookingStatus === 'confirmation_failed') {
        setPaymentInfoMessage(
          `Your payment (${payment.razorpayPaymentId || payment.paymentId}) was captured successfully, and we are finalizing your appointment confirmation.`
        );
      } else if (payment.status === 'authorized') {
        setPaymentInfoMessage(
          'Your payment has been authorized and is awaiting capture confirmation from Razorpay.'
        );
      }
      return payment;
    } catch {
      return null;
    }
  }, [holdId, accessToken, refreshAccessToken, isFreeConsultation, checkoutData]);

  useEffect(() => {
    reconcilePaymentStatus();
  }, [reconcilePaymentStatus]);

  // Poll automatically when payment is authorized or confirmation is retrying
  useEffect(() => {
    if (
      !paymentRecord ||
      bookingSuccess ||
      (paymentRecord.status !== 'authorized' &&
        !(paymentRecord.status === 'captured' && paymentRecord.bookingStatus === 'confirmation_failed'))
    ) {
      return;
    }

    const timer = setInterval(() => {
      reconcilePaymentStatus();
    }, 3500);

    return () => clearInterval(timer);
  }, [paymentRecord, bookingSuccess, reconcilePaymentStatus]);

  // Handle slot hold release and return to patient dashboard
  const handleCancelAndRelease = async () => {
    try {
      setReleasing(true);
      if (holdId) {
        await authFetch(
          `${APPOINTMENT_API_URL}/api/appointments/slots/hold/${holdId}/release`,
          {
            method: 'POST',
            body: JSON.stringify({ patientId: user?.id }),
          },
          { accessToken, refreshAccessToken }
        );
      }
    } catch (err) {
      console.warn('Could not cleanly release hold:', err);
    } finally {
      try {
        sessionStorage.removeItem('medilink_checkout_data');
      } catch {
        // ignore
      }
      setReleasing(false);
      navigate('/patient');
    }
  };

  // Handle Confirm Free Booking (only when backend resolved fee === 0)
  const handleConfirmFreeBooking = async () => {
    if (isSubmittingRef.current) return;
    setError(null);

    if (isExpired) {
      setError(
        'Your 10-minute hold has expired. The slot has been released back to availability. Please select a slot again.'
      );
      return;
    }

    if (!checkoutData || !checkoutData.hold) {
      setError('Checkout session information is missing. Please select a slot again.');
      return;
    }

    const doctorId = checkoutData.doctor?.doctorId || checkoutData.hold.doctorId;
    const hospitalId = checkoutData.hospital?._id || checkoutData.hold.hospitalId;
    const categoryId = checkoutData.hold.categoryId || checkoutData.doctor?.specialization;
    const date = checkoutData.hold.date;
    const patientName =
      checkoutData.patientName || checkoutData.hold.patientName || user?.name;
    const issueDescription =
      checkoutData.issueDescription || checkoutData.hold.issueDescription || '';

    isSubmittingRef.current = true;
    setSubmitting(true);
    setRazorpayCheckoutActive(true);

    try {
      const res = await authFetch(
        `${APPOINTMENT_API_URL}/api/appointments`,
        {
          method: 'POST',
          body: JSON.stringify({
            doctorId,
            hospitalId,
            categoryId,
            date,
            holdId,
            patientType: checkoutData.patientType || checkoutData.hold?.patientType || 'SELF',
            dependentId: checkoutData.dependentId || checkoutData.hold?.dependentId || null,
            patientName,
            issueDescription,
          }),
        },
        { accessToken, refreshAccessToken }
      );

      const data = await res.json();

      if (!res.ok) {
        throw new Error(
          data.message || 'Failed to complete free booking. Please try again.'
        );
      }

      try {
        sessionStorage.removeItem('medilink_checkout_data');
      } catch {
        // ignore
      }

      setBookingSuccess({
        ...data.data,
        amount: 0,
      });
    } catch (err) {
      if (err instanceof TypeError) {
        setError(
          'Could not reach the Appointment Service. Please check your connection and try again.'
        );
      } else {
        setError(err.message);
      }
    } finally {
      isSubmittingRef.current = false;
      setRazorpayCheckoutActive(false);
      setSubmitting(false);
    }
  };

  // Verify Razorpay Checkout callback result on backend
  const verifyRazorpayPayment = async (rpResult) => {
    setVerifying(true);
    setError(null);
    setPaymentInfoMessage('Verifying payment with Razorpay and confirming your appointment...');

    try {
      const res = await authFetch(
        `${PAYMENT_API_URL}/api/payments/verify`,
        {
          method: 'POST',
          body: JSON.stringify({
            razorpay_order_id: rpResult.razorpay_order_id,
            razorpay_payment_id: rpResult.razorpay_payment_id,
            razorpay_signature: rpResult.razorpay_signature,
          }),
        },
        { accessToken, refreshAccessToken }
      );

      const data = await res.json().catch(() => ({}));
      const payment = data.data?.payment;
      const appointment = data.data?.appointment;

      if (payment) {
        setPaymentRecord(payment);
      }

      if (res.status === 202) {
        setPaymentInfoMessage(
          data.message || 'Payment authorized and awaiting capture confirmation...'
        );
        return;
      }

      if (!res.ok) {
        throw new Error(data.message || 'Payment verification failed.');
      }

      if (payment?.bookingStatus === 'confirmed' && appointment) {
        try {
          sessionStorage.removeItem('medilink_checkout_data');
        } catch {
          // ignore
        }
        setPaymentInfoMessage(null);
        setBookingSuccess({
          ...appointment,
          date: appointment.date || checkoutData.hold.date,
          patientName: appointment.patientName || checkoutData.patientName,
          issueDescription: appointment.issueDescription || checkoutData.issueDescription,
          amount: payment.amount,
          razorpayPaymentId: payment.razorpayPaymentId,
          paymentId: payment.paymentId,
        });
      } else if (payment?.bookingStatus === 'refund_required' || payment?.status === 'refund_pending' || payment?.status === 'refunded') {
        setPaymentInfoMessage(null);
        setError(
          data.message ||
            'Payment was captured, but the slot was no longer available. A full refund has been initiated.'
        );
      } else if (payment?.bookingStatus === 'confirmation_failed') {
        setPaymentInfoMessage(
          'Your payment was captured! Appointment confirmation is being finalized automatically. Please wait a moment.'
        );
      } else {
        throw new Error(data.message || 'Unable to confirm appointment after payment.');
      }
    } catch (err) {
      setPaymentInfoMessage(null);
      if (err instanceof TypeError) {
        setError(
          'Network error while verifying payment. Click "Check Payment Status" to reconcile.'
        );
      } else {
        setError(err.message);
      }
    } finally {
      setRazorpayCheckoutActive(false);
      setVerifying(false);
    }
  };

  // Handle Paid Consultation via Razorpay Standard Checkout
  const handlePayWithRazorpay = async () => {
    if (isSubmittingRef.current || verifying) return;
    setError(null);
    setPaymentInfoMessage(null);

    if (isExpired) {
      setError(
        'Your 10-minute hold has expired. Please select another available slot.'
      );
      return;
    }

    if (!holdId) {
      setError('Checkout session hold is missing. Please select a slot again.');
      return;
    }

    isSubmittingRef.current = true;
    setSubmitting(true);
    setRazorpayCheckoutActive(true);

    try {
      // 1. Create or reuse Razorpay order on backend
      const orderRes = await authFetch(
        `${PAYMENT_API_URL}/api/payments/order`,
        {
          method: 'POST',
          body: JSON.stringify({ holdId }),
        },
        { accessToken, refreshAccessToken }
      );

      const orderData = await orderRes.json().catch(() => ({}));
      if (!orderRes.ok) {
        if (orderData.code === 'FREE_CONSULTATION') {
          await handleConfirmFreeBooking();
          return;
        }
        throw new Error(orderData.message || 'Unable to create Razorpay payment order.');
      }

      // 2. Load official Razorpay Checkout script
      const scriptLoaded = await loadRazorpayScript();
      if (!scriptLoaded || !window.Razorpay) {
        throw new Error(
          'Could not load Razorpay Checkout (https://checkout.razorpay.com/v1/checkout.js). Please check your internet connection or disable ad-blockers and try again.'
        );
      }

      // 3. Open Razorpay Standard Checkout
      const options = {
        key: orderData.razorpayKeyId,
        amount: orderData.amount,
        currency: orderData.currency || 'INR',
        name: 'MediLink',
        description: `Doctor Appointment - ${checkoutData?.doctor?.name || 'Consultation'}`,
        order_id: orderData.razorpayOrderId,
        handler: async function (result) {
          razorpayModalRef.current = null;
          await verifyRazorpayPayment(result);
        },
        prefill: {
          name: checkoutData?.patient?.name || user?.name || '',
          email: checkoutData?.patient?.email || user?.email || '',
        },
        theme: {
          color: '#059669',
        },
        modal: {
          ondismiss: function () {
            razorpayModalRef.current = null;
            isSubmittingRef.current = false;
            setRazorpayCheckoutActive(false);
            setSubmitting(false);
            setPaymentInfoMessage(
              'Payment checkout was closed. You can safely retry payment before your reservation expires.'
            );
          },
        },
      };

      const checkout = new window.Razorpay(options);
      razorpayModalRef.current = checkout;

      checkout.on('payment.failed', function (response) {
        setRazorpayCheckoutActive(false);
        const desc =
          response?.error?.description ||
          response?.error?.reason ||
          'Payment failed in Razorpay Checkout. Please try again.';
        setError(desc);
        setPaymentInfoMessage(null);
      });

      checkout.open();
    } catch (err) {
      if (err instanceof TypeError) {
        setError('Could not reach the Payment Service. Please try again.');
      } else {
        setError(err.message);
      }
      isSubmittingRef.current = false;
      setRazorpayCheckoutActive(false);
      setSubmitting(false);
      return;
    }

    isSubmittingRef.current = false;
    setSubmitting(false);
  };

  // No active checkout session
  if (!checkoutData && !bookingSuccess) {
    return (
      <div className="app-layout">
        <Navbar />
        <main className="main-content" style={{ maxWidth: '640px' }}>
          <div
            className="card"
            style={{
              padding: '2.5rem',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '1.25rem',
            }}
          >
            <div
              className="stat-icon-wrapper"
              style={{
                width: '56px',
                height: '56px',
                borderRadius: '50%',
                backgroundColor: 'var(--slate-100)',
                color: 'var(--slate-600)',
                margin: '0 auto',
              }}
            >
              <CreditCard size={28} />
            </div>
            <div>
              <h2
                style={{
                  fontSize: '1.375rem',
                  fontWeight: 700,
                  color: 'var(--slate-900)',
                  marginBottom: '0.5rem',
                }}
              >
                No Active Checkout Session
              </h2>
              <p
                style={{
                  color: 'var(--slate-500)',
                  fontSize: '0.9375rem',
                  lineHeight: 1.5,
                  maxWidth: '460px',
                }}
              >
                There is currently no appointment slot in checkout. Please visit
                the doctor appointment schedule to select an available slot.
              </p>
            </div>
            <Link
              to="/patient"
              className="btn btn-primary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
            >
              <ArrowLeft size={16} />
              <span>Go to Doctor Schedule</span>
            </Link>
          </div>
        </main>
      </div>
    );
  }

  // Confirmed booking success view (ONLY shown after backend confirmation!)
  if (bookingSuccess) {
    const apptDateObj = new Date(bookingSuccess.date);
    const formattedApptDate = apptDateObj.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    });
    const formattedApptTime = apptDateObj.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'UTC',
    });

    const doctorName = checkoutData?.doctor?.name || 'Assigned Doctor';
    const specialization = checkoutData?.doctor?.specialization || 'General Medicine';
    const hospitalName = checkoutData?.hospital?.name || 'Selected Hospital';
    const hospitalAddress = checkoutData?.hospital?.address;
    const paidAmount = bookingSuccess.amount ?? lockedAmount;

    return (
      <div className="app-layout">
        <Navbar />
        <main className="main-content" style={{ maxWidth: '780px' }}>
          <div
            className="card"
            style={{
              padding: '2.5rem',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: '1.5rem',
              border: '1px solid var(--primary-200)',
              backgroundColor: '#ffffff',
              boxShadow: 'var(--shadow-lg)',
            }}
          >
            <div
              style={{
                width: '68px',
                height: '68px',
                borderRadius: '50%',
                backgroundColor: 'var(--primary-100)',
                color: 'var(--primary-700)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 0 0 8px var(--primary-50)',
              }}
            >
              <CheckCircle size={38} strokeWidth={2.5} />
            </div>

            <div>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.375rem',
                  backgroundColor: 'var(--primary-50)',
                  color: 'var(--primary-800)',
                  border: '1px solid var(--primary-200)',
                  padding: '0.25rem 0.75rem',
                  borderRadius: '9999px',
                  fontSize: '0.8125rem',
                  fontWeight: 700,
                  marginBottom: '0.75rem',
                }}
              >
                <Sparkles size={14} />
                <span>
                  {paidAmount === 0
                    ? 'Free Booking Confirmed'
                    : `Payment Verified • ${formatINR(paidAmount)}`}
                </span>
              </div>
              <h1
                style={{
                  fontSize: '1.75rem',
                  fontWeight: 800,
                  color: 'var(--slate-900)',
                  marginBottom: '0.5rem',
                  letterSpacing: '-0.02em',
                }}
              >
                Appointment Booked Successfully!
              </h1>
              <p
                style={{
                  color: 'var(--slate-600)',
                  fontSize: '0.9375rem',
                  maxWidth: '520px',
                  margin: '0 auto',
                  lineHeight: 1.5,
                }}
              >
                Your consultation has been officially scheduled with{' '}
                <strong>{doctorName}</strong> at{' '}
                <strong>{hospitalName}</strong>.
              </p>
            </div>

            <div
              style={{
                width: '100%',
                backgroundColor: 'var(--slate-50)',
                border: '1px solid var(--slate-200)',
                borderRadius: 'var(--radius-lg)',
                padding: '1.5rem',
                textAlign: 'left',
                display: 'flex',
                flexDirection: 'column',
                gap: '1rem',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                  paddingBottom: '0.875rem',
                  borderBottom: '1px solid var(--slate-200)',
                }}
              >
                <div>
                  <span
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--slate-500)',
                      fontWeight: 600,
                      textTransform: 'uppercase',
                    }}
                  >
                    Appointment Reference
                  </span>
                  <div style={{ marginTop: '0.2rem' }}>
                    <span
                      className="code-chip"
                      style={{
                        fontSize: '0.875rem',
                        fontWeight: 700,
                        letterSpacing: '0.04em',
                      }}
                    >
                      {bookingSuccess._id}
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span className="badge status-scheduled">Scheduled</span>
                  <span
                    className="badge"
                    style={{
                      backgroundColor: 'var(--primary-100)',
                      color: 'var(--primary-800)',
                      borderColor: 'var(--primary-300)',
                    }}
                  >
                    {paidAmount === 0
                      ? 'Free (₹0.00)'
                      : `Paid ${formatINR(paidAmount)}`}
                  </span>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                  gap: '1rem',
                }}
              >
                <div>
                  <span
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--slate-500)',
                      fontWeight: 600,
                      textTransform: 'uppercase',
                    }}
                  >
                    Doctor &amp; Specialization
                  </span>
                  <div
                    style={{
                      fontWeight: 700,
                      color: 'var(--slate-900)',
                      marginTop: '0.2rem',
                    }}
                  >
                    {doctorName}
                  </div>
                  <div
                    style={{
                      fontSize: '0.8125rem',
                      color: 'var(--primary-700)',
                      fontWeight: 600,
                    }}
                  >
                    {specialization}
                  </div>
                </div>

                <div>
                  <span
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--slate-500)',
                      fontWeight: 600,
                      textTransform: 'uppercase',
                    }}
                  >
                    Hospital Location
                  </span>
                  <div
                    style={{
                      fontWeight: 700,
                      color: 'var(--slate-900)',
                      marginTop: '0.2rem',
                    }}
                  >
                    {hospitalName}
                  </div>
                  {hospitalAddress && (
                    <div
                      style={{
                        fontSize: '0.8125rem',
                        color: 'var(--slate-500)',
                      }}
                    >
                      {hospitalAddress}
                    </div>
                  )}
                </div>

                <div>
                  <span
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--slate-500)',
                      fontWeight: 600,
                      textTransform: 'uppercase',
                    }}
                  >
                    Date &amp; Time
                  </span>
                  <div
                    style={{
                      fontWeight: 700,
                      color: 'var(--slate-900)',
                      marginTop: '0.2rem',
                    }}
                  >
                    {formattedApptDate}
                  </div>
                  <div
                    style={{
                      fontSize: '0.875rem',
                      color: 'var(--primary-700)',
                      fontWeight: 600,
                    }}
                  >
                    {formattedApptTime}
                  </div>
                </div>

                <div>
                  <span
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--slate-500)',
                      fontWeight: 600,
                      textTransform: 'uppercase',
                    }}
                  >
                    Patient Information
                  </span>
                  <div
                    style={{
                      fontWeight: 700,
                      color: 'var(--slate-900)',
                      marginTop: '0.2rem',
                    }}
                  >
                    {bookingSuccess.patientSnapshot?.fullName ||
                      bookingSuccess.patientName ||
                      checkoutData?.patientSnapshot?.fullName ||
                      checkoutData?.patientName ||
                      user?.name}
                  </div>
                  {(bookingSuccess.patientType === 'DEPENDENT' ||
                    checkoutData?.patientType === 'DEPENDENT') && (
                    <div style={{ fontSize: '0.75rem', color: 'var(--primary-700)', marginTop: '0.2rem', fontWeight: 600 }}>
                      Relationship:{' '}
                      {bookingSuccess.patientSnapshot?.relationship ||
                        checkoutData?.patientSnapshot?.relationship ||
                        'Family / Friend'}{' '}
                      • Booked by {user?.name}
                    </div>
                  )}
                  {(bookingSuccess.patientSnapshot?.phoneNumber ||
                    checkoutData?.patientSnapshot?.phoneNumber) && (
                    <div style={{ fontSize: '0.75rem', color: 'var(--slate-500)', marginTop: '0.15rem' }}>
                      Contact:{' '}
                      {bookingSuccess.patientSnapshot?.phoneNumber ||
                        checkoutData?.patientSnapshot?.phoneNumber}
                    </div>
                  )}
                  {bookingSuccess.razorpayPaymentId && (
                    <div
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--slate-500)',
                        marginTop: '0.25rem',
                      }}
                    >
                      Payment ID:{' '}
                      <span className="code-chip" style={{ fontSize: '0.7rem' }}>
                        {bookingSuccess.razorpayPaymentId}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                gap: '0.875rem',
                flexWrap: 'wrap',
                justifyContent: 'center',
                width: '100%',
                marginTop: '0.5rem',
              }}
            >
              <button
                type="button"
                onClick={() =>
                  navigate('/patient', {
                    state: {
                      bookingSuccess: `Appointment confirmed with ${doctorName} on ${formattedApptDate} at ${formattedApptTime}.`,
                    },
                  })
                }
                className="btn btn-primary btn-lg"
                style={{
                  minWidth: '220px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem',
                }}
              >
                <span>View in Patient Portal</span>
                <ChevronRight size={18} />
              </button>

              <button
                type="button"
                onClick={() => navigate('/patient')}
                className="btn btn-secondary btn-lg"
              >
                Book Another Appointment
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Checkout Review & Payment View
  const slotDateObj = new Date(checkoutData.hold.date);
  const formattedDate = slotDateObj.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const formattedSlotTime = slotDateObj.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'UTC',
  });

  const patientDisplayName =
    checkoutData.patientName || checkoutData.patient?.name || user?.name;

  return (
    <div className="app-layout">
      <Navbar />

      <main className="main-content">
        {/* Navigation & Back Bar */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '1.25rem',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          <button
            type="button"
            onClick={handleCancelAndRelease}
            disabled={submitting || verifying || releasing}
            className="btn btn-secondary btn-sm"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.375rem',
            }}
          >
            <ArrowLeft size={16} />
            <span>Back to Slot Selection</span>
          </button>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              color: isExpired
                ? 'var(--danger-700, #b91c1c)'
                : 'var(--danger-600, #dc2626)',
              backgroundColor: isExpired
                ? 'var(--danger-100, #fee2e2)'
                : 'var(--danger-50, #fef2f2)',
              border: '1px solid var(--danger-200, #fecaca)',
              padding: '0.375rem 0.875rem',
              borderRadius: 'var(--radius-md, 8px)',
              fontWeight: 700,
              fontSize: '0.875rem',
            }}
            title="10-minute hold reservation countdown"
          >
            <Clock size={16} style={{ color: 'var(--danger-600, #dc2626)' }} />
            <span>
              {isExpired
                ? 'Hold Expired (Slot Released)'
                : `10-Min Hold: ${formattedTime}`}
            </span>
          </div>
        </div>

        {/* Page Header */}
        <div className="page-header" style={{ marginBottom: '1.5rem' }}>
          <div>
            <h1 className="page-title">Appointment Checkout</h1>
            <p className="page-subtitle">
              Review your appointment details and complete payment to confirm your booking.
            </p>
          </div>
        </div>

        {/* Error Alert */}
        {error && (
          <div
            className="alert alert-error"
            style={{
              marginBottom: '1.5rem',
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: '0.75rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.625rem' }}>
              <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
              <div>
                <strong>Payment / Booking Notice:</strong> {error}
              </div>
            </div>
            {!isFreeConsultation && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={reconcilePaymentStatus}
                style={{ flexShrink: 0 }}
              >
                <RefreshCw size={14} />
                <span>Check Status</span>
              </button>
            )}
          </div>
        )}

        {/* Info / Verification Alert */}
        {paymentInfoMessage && (
          <div
            className="alert alert-info"
            style={{
              marginBottom: '1.5rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
              {verifying ? (
                <Loader2 size={18} className="spin" style={{ flexShrink: 0 }} />
              ) : (
                <Clock size={18} style={{ flexShrink: 0 }} />
              )}
              <div>{paymentInfoMessage}</div>
            </div>
            {!verifying && !isFreeConsultation && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={reconcilePaymentStatus}
                style={{ flexShrink: 0 }}
              >
                <RefreshCw size={14} />
                <span>Refresh</span>
              </button>
            )}
          </div>
        )}

        {/* Hold Expired Notice */}
        {isExpired && !error && !paymentInfoMessage && (
          <div
            className="alert alert-error"
            style={{
              marginBottom: '1.5rem',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.625rem',
            }}
          >
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>
              <strong>Hold Expired:</strong> Your 10-minute temporary hold has
              elapsed and the slot was released back to the schedule. Please
              return to the doctor appointment page to choose an available slot.
            </div>
          </div>
        )}

        {/* Two-Column Checkout Layout */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
            gap: '1.5rem',
            alignItems: 'start',
          }}
        >
          {/* Left Column: Appointment & Patient Details */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div className="card">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.625rem',
                  paddingBottom: '0.875rem',
                  marginBottom: '1rem',
                  borderBottom: '1px solid var(--slate-200)',
                }}
              >
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--primary-100)',
                    color: 'var(--primary-700)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Calendar size={18} />
                </div>
                <div>
                  <h3
                    style={{
                      fontSize: '1rem',
                      fontWeight: 700,
                      color: 'var(--slate-900)',
                      margin: 0,
                    }}
                  >
                    Appointment Details
                  </h3>
                  <span style={{ fontSize: '0.75rem', color: 'var(--slate-500)' }}>
                    Reserved medical consultation slot
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem' }}>
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '8px',
                      backgroundColor: 'var(--slate-100)',
                      color: 'var(--primary-700)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Stethoscope size={18} />
                  </div>
                  <div>
                    <span
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--slate-500)',
                        fontWeight: 600,
                        textTransform: 'uppercase',
                      }}
                    >
                      Doctor &amp; Category
                    </span>
                    <div style={{ fontWeight: 700, color: 'var(--slate-900)', fontSize: '0.9375rem' }}>
                      {checkoutData.doctor?.name || 'Selected Doctor'}
                    </div>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--primary-700)', fontWeight: 600 }}>
                      {checkoutData.doctor?.specialization || 'General Medicine'}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem' }}>
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '8px',
                      backgroundColor: 'var(--info-50)',
                      color: 'var(--info-700)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Building2 size={18} />
                  </div>
                  <div>
                    <span
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--slate-500)',
                        fontWeight: 600,
                        textTransform: 'uppercase',
                      }}
                    >
                      Hospital Location
                    </span>
                    <div style={{ fontWeight: 700, color: 'var(--slate-900)', fontSize: '0.9375rem' }}>
                      {checkoutData.hospital?.name || 'Selected Hospital'}
                    </div>
                    {checkoutData.hospital?.address && (
                      <div style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>
                        {checkoutData.hospital.address}
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem' }}>
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '8px',
                      backgroundColor: 'var(--primary-50)',
                      color: 'var(--primary-700)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Clock size={18} />
                  </div>
                  <div>
                    <span
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--slate-500)',
                        fontWeight: 600,
                        textTransform: 'uppercase',
                      }}
                    >
                      Appointment Date &amp; Time
                    </span>
                    <div style={{ fontWeight: 700, color: 'var(--slate-900)', fontSize: '0.9375rem' }}>
                      {formattedDate}
                    </div>
                    <div style={{ fontSize: '0.875rem', color: 'var(--primary-700)', fontWeight: 700 }}>
                      {formattedSlotTime}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="card">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.625rem',
                  paddingBottom: '0.875rem',
                  marginBottom: '1rem',
                  borderBottom: '1px solid var(--slate-200)',
                }}
              >
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--slate-100)',
                    color: 'var(--slate-700)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <User size={18} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--slate-900)', margin: 0 }}>
                    Patient Details
                  </h3>
                  <span style={{ fontSize: '0.75rem', color: 'var(--slate-500)' }}>
                    Patient receiving clinical consultation
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--slate-500)', fontWeight: 600, textTransform: 'uppercase' }}>
                    Patient Information
                  </span>
                  <div style={{ fontWeight: 700, color: 'var(--slate-900)', fontSize: '1rem', marginTop: '0.2rem' }}>
                    {checkoutData.patientSnapshot?.fullName || patientDisplayName}
                  </div>
                  {checkoutData.patientType === 'DEPENDENT' ? (
                    <div style={{ fontSize: '0.8rem', color: 'var(--primary-700)', marginTop: '0.2rem', fontWeight: 600 }}>
                      Relationship: {checkoutData.patientSnapshot?.relationship || 'Family / Friend'}
                      {checkoutData.patientSnapshot?.phoneNumber
                        ? ` • Contact: ${checkoutData.patientSnapshot.phoneNumber}`
                        : ''}
                    </div>
                  ) : (
                    <div style={{ fontSize: '0.8rem', color: 'var(--slate-500)', marginTop: '0.2rem' }}>
                      Relationship: Self
                    </div>
                  )}
                </div>

                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--slate-500)', fontWeight: 600, textTransform: 'uppercase' }}>
                    Booking Information (Booked By)
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.2rem' }}>
                    <span style={{ fontWeight: 600, color: 'var(--slate-800)' }}>{user?.name}</span>
                    <span className="code-chip" style={{ fontSize: '0.75rem' }}>
                      {user?.email || user?.id?.slice(-8) || 'ID'}
                    </span>
                  </div>
                </div>

                <div
                  style={{
                    backgroundColor: 'var(--primary-50)',
                    border: '1px solid var(--primary-200)',
                    borderRadius: 'var(--radius-md)',
                    padding: '0.625rem 0.875rem',
                    fontSize: '0.8rem',
                    color: 'var(--primary-900)',
                  }}
                >
                  <strong>Shared Medical Reports:</strong>{' '}
                  {(checkoutData.sharedReportIds?.length ||
                    checkoutData.hold?.pendingSharedReportIds?.length ||
                    0) > 0 ? (
                    <>
                      <span>
                        {checkoutData.sharedReportIds?.length ||
                          checkoutData.hold?.pendingSharedReportIds?.length}{' '}
                        selected • Consent confirmed (activates after booking confirmation)
                      </span>
                      {Array.isArray(checkoutData.sharedReportsMeta) &&
                        checkoutData.sharedReportsMeta.length > 0 && (
                          <ul style={{ margin: '0.35rem 0 0 1.1rem', padding: 0 }}>
                            {checkoutData.sharedReportsMeta.map((rep) => (
                              <li key={rep.id}>{rep.title}</li>
                            ))}
                          </ul>
                        )}
                    </>
                  ) : (
                    <span>None selected</span>
                  )}
                </div>

                {checkoutData.issueDescription ? (
                  <div>
                    <span style={{ fontSize: '0.75rem', color: 'var(--slate-500)', fontWeight: 600, textTransform: 'uppercase' }}>
                      Reported Symptoms / Notes
                    </span>
                    <div
                      style={{
                        backgroundColor: 'var(--slate-50)',
                        border: '1px solid var(--slate-200)',
                        borderRadius: 'var(--radius-md)',
                        padding: '0.625rem 0.875rem',
                        fontSize: '0.875rem',
                        color: 'var(--slate-700)',
                        marginTop: '0.25rem',
                        lineHeight: 1.4,
                      }}
                    >
                      {checkoutData.issueDescription}
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: '0.8125rem', color: 'var(--slate-400)', fontStyle: 'italic' }}>
                    No additional symptoms or notes provided.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Payment & Confirmation Card */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div
              className="card"
              style={{
                border: '1px solid var(--slate-200)',
                boxShadow: 'var(--shadow-md)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.625rem',
                  paddingBottom: '0.875rem',
                  marginBottom: '1rem',
                  borderBottom: '1px solid var(--slate-200)',
                }}
              >
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--primary-100)',
                    color: 'var(--primary-700)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <CreditCard size={18} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--slate-900)', margin: 0 }}>
                    Payment &amp; Billing Summary
                  </h3>
                  <span style={{ fontSize: '0.75rem', color: 'var(--slate-500)' }}>
                    {isFreeConsultation
                      ? 'Free consultation'
                      : 'Secured by Razorpay Checkout (UPI, Cards, NetBanking)'}
                  </span>
                </div>
              </div>

              {/* Price Breakdown */}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.625rem',
                  marginBottom: '1.25rem',
                  fontSize: '0.875rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--slate-600)' }}>
                  <span>Consultation fee</span>
                  <span style={{ fontWeight: 600 }}>{formatINR(lockedAmount)}</span>
                </div>

                <div
                  style={{
                    borderTop: '1px dashed var(--slate-200)',
                    paddingTop: '0.75rem',
                    marginTop: '0.25rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'baseline',
                  }}
                >
                  <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--slate-900)' }}>
                    Total payable
                  </span>
                  <div style={{ textAlign: 'right' }}>
                    <span style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--primary-700)' }}>
                      {formatINR(lockedAmount)}
                    </span>
                    {isFreeConsultation && (
                      <span
                        style={{
                          marginLeft: '0.375rem',
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          color: 'var(--primary-600)',
                          backgroundColor: 'var(--primary-50)',
                          padding: '0.15rem 0.4rem',
                          borderRadius: '4px',
                        }}
                      >
                        FREE
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {isFreeConsultation ? (
                  <button
                    type="button"
                    id="confirm-free-booking-btn"
                    onClick={handleConfirmFreeBooking}
                    disabled={submitting || releasing || isExpired}
                    className="btn btn-primary btn-lg"
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.5rem',
                      fontWeight: 700,
                    }}
                  >
                    <Check size={18} strokeWidth={2.5} />
                    <span>
                      {submitting ? 'Confirming Free Booking...' : 'Confirm Free Booking'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    id="pay-razorpay-btn"
                    onClick={handlePayWithRazorpay}
                    disabled={submitting || verifying || releasing || isExpired}
                    className="btn btn-primary btn-lg"
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.5rem',
                      fontWeight: 700,
                    }}
                  >
                    {submitting || verifying ? (
                      <Loader2 size={18} className="spin" />
                    ) : (
                      <CreditCard size={18} />
                    )}
                    <span>
                      {verifying
                        ? 'Verifying Payment...'
                        : submitting
                        ? 'Preparing Razorpay Checkout...'
                        : `Pay ${formatINR(lockedAmount)} & Confirm Appointment`}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleCancelAndRelease}
                  disabled={submitting || verifying || releasing}
                  className="btn btn-secondary"
                  style={{ width: '100%' }}
                >
                  {releasing ? 'Releasing Hold...' : 'Cancel & Release Hold'}
                </button>
              </div>

              <div
                style={{
                  marginTop: '1.25rem',
                  paddingTop: '1rem',
                  borderTop: '1px solid var(--slate-100)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  fontSize: '0.75rem',
                  color: 'var(--slate-500)',
                }}
              >
                <ShieldCheck size={16} style={{ color: 'var(--primary-600)', flexShrink: 0 }} />
                <span>
                  Locked Consultation Price • Verified Razorpay &amp; Slot Hold Protection
                </span>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
