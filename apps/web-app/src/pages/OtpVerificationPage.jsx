import React, { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  CheckCircle,
  Clock,
  MailCheck,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';

const OTP_LENGTH = 6;

const formatCountdown = (totalSeconds) => {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

export default function OtpVerificationPage() {
  const {
    user,
    verifyLoginOtp,
    resendLoginOtp,
    verifyRegisterOtp,
    resendRegisterOtp,
    getPendingOtpSession,
    clearPendingOtpSession,
  } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [session, setSession] = useState(() => location.state || getPendingOtpSession());
  const [digits, setDigits] = useState(() => Array(OTP_LENGTH).fill(''));
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState(null);
  const [statusMessage, setStatusMessage] = useState(null);
  const [attemptsExhausted, setAttemptsExhausted] = useState(false);

  const [resendSecondsLeft, setResendSecondsLeft] = useState(() => {
    const initial = location.state || getPendingOtpSession();
    if (!initial?.resendAvailableAtMs) return 0;
    return Math.max(0, Math.ceil((initial.resendAvailableAtMs - Date.now()) / 1000));
  });

  const [expirySecondsLeft, setExpirySecondsLeft] = useState(() => {
    const initial = location.state || getPendingOtpSession();
    if (!initial?.expiresAtMs) return 0;
    return Math.max(0, Math.ceil((initial.expiresAtMs - Date.now()) / 1000));
  });

  const inputRefs = useRef([]);

  useEffect(() => {
    inputRefs.current[0]?.focus();
  }, []);

  useEffect(() => {
    if (!session) return undefined;

    const tick = () => {
      const now = Date.now();
      setResendSecondsLeft(
        session.resendAvailableAtMs
          ? Math.max(0, Math.ceil((session.resendAvailableAtMs - now) / 1000))
          : 0
      );
      setExpirySecondsLeft(
        session.expiresAtMs
          ? Math.max(0, Math.ceil((session.expiresAtMs - now) / 1000))
          : 0
      );
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [session]);

  if (user) {
    if (user.role === 'admin') return <Navigate to="/admin" replace />;
    if (user.role === 'doctor') return <Navigate to="/doctor" replace />;
    return <Navigate to="/patient" replace />;
  }

  const isRegisterFlow = session?.flow === 'register' || Boolean(session?.registrationToken);
  const activeToken = isRegisterFlow ? session?.registrationToken : session?.otpToken;

  if (!activeToken) {
    return <Navigate to="/login" replace />;
  }

  const otpCode = digits.join('');
  const isExpired = expirySecondsLeft <= 0;
  const isComplete = otpCode.length === OTP_LENGTH && /^\d{6}$/.test(otpCode);

  const handleDigitChange = (index, rawValue) => {
    const cleaned = rawValue.replace(/\D/g, '');
    if (!cleaned) {
      setDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    // Handle multi-digit input (e.g. mobile SMS/email autofill or paste into change event)
    if (cleaned.length > 1) {
      const sliced = cleaned.slice(0, OTP_LENGTH).split('');
      setDigits(() => {
        const next = Array(OTP_LENGTH).fill('');
        sliced.forEach((char, i) => {
          next[i] = char;
        });
        return next;
      });
      const focusIdx = Math.min(sliced.length, OTP_LENGTH - 1);
      inputRefs.current[focusIdx]?.focus();
      setError(null);
      return;
    }

    setDigits((prev) => {
      const next = [...prev];
      next[index] = cleaned;
      return next;
    });
    setError(null);

    if (index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index, e) => {
    if (e.key === 'Backspace') {
      if (digits[index]) {
        setDigits((prev) => {
          const next = [...prev];
          next[index] = '';
          return next;
        });
      } else if (index > 0) {
        setDigits((prev) => {
          const next = [...prev];
          next[index - 1] = '';
          return next;
        });
        inputRefs.current[index - 1]?.focus();
      }
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
      e.preventDefault();
    } else if (e.key === 'ArrowRight' && index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
      e.preventDefault();
    }
  };

  const handlePaste = (e) => {
    const pastedText = e.clipboardData?.getData('text') || '';
    const pastedDigits = pastedText.replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (!pastedDigits) return;

    e.preventDefault();
    setDigits(() => {
      const next = Array(OTP_LENGTH).fill('');
      for (let i = 0; i < pastedDigits.length; i += 1) {
        next[i] = pastedDigits[i];
      }
      return next;
    });
    setError(null);

    const focusIdx = Math.min(pastedDigits.length, OTP_LENGTH - 1);
    inputRefs.current[focusIdx]?.focus();
  };

  const handleVerifySubmit = async (e) => {
    e.preventDefault();
    if (!isComplete || isExpired || attemptsExhausted || verifying) return;

    setVerifying(true);
    setError(null);
    setStatusMessage(null);

    try {
      if (isRegisterFlow) {
        await verifyRegisterOtp(session.registrationToken, otpCode);
        navigate('/login', {
          replace: true,
          state: {
            registrationSuccessMessage:
              'Registration successful! A welcome email has been sent to your email. Please sign in.',
            email: session.email || '',
          },
        });
        return;
      }

      const { user: verifiedUser } = await verifyLoginOtp(session.otpToken, otpCode);
      if (verifiedUser.role === 'admin') {
        navigate('/admin', { replace: true });
      } else if (verifiedUser.role === 'doctor') {
        navigate('/doctor', { replace: true });
      } else {
        navigate('/patient', { replace: true });
      }
    } catch (err) {
      setError(err.message);
      if (err.status === 429 || err.data?.remainingAttempts === 0) {
        setAttemptsExhausted(true);
      }
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    if (resendSecondsLeft > 0 || resending) return;

    setResending(true);
    setError(null);
    setStatusMessage(null);

    try {
      const updated = isRegisterFlow
        ? await resendRegisterOtp(session.registrationToken, session.email)
        : await resendLoginOtp(session.otpToken);
      setSession(updated);
      setDigits(Array(OTP_LENGTH).fill(''));
      setAttemptsExhausted(false);
      setStatusMessage('A new 6-digit verification code has been sent to your email.');
      setTimeout(() => inputRefs.current[0]?.focus(), 50);
    } catch (err) {
      setError(err.message);
      if (err.data?.retryAfterSeconds) {
        setResendSecondsLeft(err.data.retryAfterSeconds);
      }
    } finally {
      setResending(false);
    }
  };

  const handleBackToLogin = () => {
    clearPendingOtpSession();
    navigate('/login', { replace: true });
  };

  return (
    <div className="auth-wrapper">
      <div className="auth-card otp-auth-card">
        <div className="auth-header" style={{ marginBottom: '1.5rem' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.625rem', marginBottom: '1rem' }}>
            <div className="brand-icon">
              <Activity size={20} strokeWidth={2.5} />
            </div>
            <span style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--primary-700)', letterSpacing: '-0.02em' }}>
              MediLink
            </span>
          </div>

          <div className="otp-shield-badge">
            <MailCheck size={24} />
          </div>

          <h1 style={{ fontSize: '1.375rem', fontWeight: 800, color: 'var(--slate-900)', marginBottom: '0.5rem' }}>
            {isRegisterFlow ? 'Verify Registration' : 'Email Verification'}
          </h1>
          <p style={{ color: 'var(--slate-600)', fontSize: '0.9rem', lineHeight: 1.5 }}>
            We&apos;ve sent a 6-digit verification code to your email.
          </p>
          {session.maskedEmail && (
            <div className="otp-email-pill">
              <ShieldCheck size={14} />
              <span>{session.maskedEmail}</span>
            </div>
          )}
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '1px' }} />
            <div>{error}</div>
          </div>
        )}

        {statusMessage && (
          <div className="alert alert-success" role="status">
            <CheckCircle size={18} style={{ flexShrink: 0, marginTop: '1px' }} />
            <div>{statusMessage}</div>
          </div>
        )}

        {isExpired && (
          <div className="alert alert-warning" role="alert">
            <Clock size={18} style={{ flexShrink: 0, marginTop: '1px' }} />
            <div>This verification code has expired. Please request a new code below.</div>
          </div>
        )}

        <form onSubmit={handleVerifySubmit}>
          <div className="otp-inputs-grid" onPaste={handlePaste} role="group" aria-label="6-digit verification code">
            {digits.map((digit, index) => (
              <input
                key={index}
                ref={(el) => {
                  inputRefs.current[index] = el;
                }}
                type="text"
                inputMode="numeric"
                autoComplete={index === 0 ? 'one-time-code' : 'off'}
                maxLength={1}
                value={digit}
                onChange={(e) => handleDigitChange(index, e.target.value)}
                onKeyDown={(e) => handleKeyDown(index, e)}
                disabled={verifying || attemptsExhausted}
                className={`otp-digit-input ${digit ? 'filled' : ''} ${error ? 'has-error' : ''}`}
                aria-label={`Verification digit ${index + 1} of ${OTP_LENGTH}`}
              />
            ))}
          </div>

          <div className="otp-meta-row">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              <Clock size={14} />
              {isExpired ? 'Code expired' : `Expires in ${formatCountdown(expirySecondsLeft)}`}
            </span>
            <span>Enter or paste 6 digits</span>
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-lg"
            style={{ width: '100%' }}
            disabled={!isComplete || isExpired || attemptsExhausted || verifying}
          >
            {verifying ? 'Verifying OTP...' : 'Verify OTP'}
          </button>
        </form>

        <div className="otp-actions-footer">
          <div style={{ fontSize: '0.85rem', color: 'var(--slate-600)' }}>
            Didn&apos;t receive the code?{' '}
            {resendSecondsLeft > 0 ? (
              <span style={{ fontWeight: 600, color: 'var(--slate-500)' }}>
                Resend OTP in {resendSecondsLeft}s
              </span>
            ) : (
              <button
                type="button"
                className="otp-resend-btn"
                onClick={handleResend}
                disabled={resending}
              >
                <RefreshCw size={13} className={resending ? 'spin' : ''} />
                <span>{resending ? 'Sending...' : 'Resend OTP'}</span>
              </button>
            )}
          </div>

          <button
            type="button"
            className="otp-back-link"
            onClick={handleBackToLogin}
          >
            <ArrowLeft size={14} />
            <span>Back to Sign In</span>
          </button>
        </div>
      </div>
    </div>
  );
}
