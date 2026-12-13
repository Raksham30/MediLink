import React, { useEffect, useState } from 'react';
import {
  requestEmailVerification,
  requestPhoneVerification,
  verifyEmailCode,
  verifyPhoneOtp,
} from '../utils/profileApi';

export default function ContactVerificationPanel({ user, auth, onUserUpdated, onToast }) {
  const simulated = user?.phoneVerificationMode === 'simulated';
  const [phoneInput, setPhoneInput] = useState(user?.phoneNumber || '');
  const [otpCode, setOtpCode] = useState('');
  const [phoneCooldown, setPhoneCooldown] = useState(0);
  const [devOtpHint, setDevOtpHint] = useState('');
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [phoneError, setPhoneError] = useState('');

  const [emailCode, setEmailCode] = useState('');
  const [emailCooldown, setEmailCooldown] = useState(0);
  const [devEmailHint, setDevEmailHint] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState('');

  useEffect(() => {
    setPhoneInput(user?.phoneNumber || '');
  }, [user?.phoneNumber]);

  useEffect(() => {
    if (phoneCooldown <= 0) return undefined;
    const t = setTimeout(() => setPhoneCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [phoneCooldown]);

  useEffect(() => {
    if (emailCooldown <= 0) return undefined;
    const t = setTimeout(() => setEmailCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [emailCooldown]);

  const handleSendOtp = async () => {
    setPhoneError('');
    setPhoneBusy(true);
    try {
      const data = await requestPhoneVerification(phoneInput, auth);
      setPhoneCooldown(data.resendCooldownSeconds || 60);
      setDevOtpHint(data.devOtp || '');
      onToast?.(simulated ? 'Simulation only. No SMS sent.' : 'OTP sent to your phone number.');
    } catch (err) {
      setPhoneError(err.message || 'Could not send OTP.');
      if (err.data?.retryAfterSeconds) {
        setPhoneCooldown(err.data.retryAfterSeconds);
      }
    } finally {
      setPhoneBusy(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setPhoneError('');
    setPhoneBusy(true);
    try {
      const updatedUser = await verifyPhoneOtp(otpCode, auth);
      setOtpCode('');
      setDevOtpHint('');
      onUserUpdated?.(updatedUser);
      onToast?.(updatedUser.phoneVerificationMode === 'simulated' ? 'Simulation complete. Phone ownership remains unconfirmed.' : 'Phone number verified!');
    } catch (err) {
      setPhoneError(err.message || 'OTP verification failed.');
    } finally {
      setPhoneBusy(false);
    }
  };

  const handleSendEmailCode = async () => {
    setEmailError('');
    setEmailBusy(true);
    try {
      const data = await requestEmailVerification(auth);
      setEmailCooldown(data.resendCooldownSeconds || 60);
      setDevEmailHint(data.devVerificationCode || '');
      onToast?.('Verification code sent to your email.');
    } catch (err) {
      setEmailError(err.message || 'Could not send verification email.');
      if (err.data?.retryAfterSeconds) {
        setEmailCooldown(err.data.retryAfterSeconds);
      }
    } finally {
      setEmailBusy(false);
    }
  };

  const handleVerifyEmail = async (e) => {
    e.preventDefault();
    setEmailError('');
    setEmailBusy(true);
    try {
      const updatedUser = await verifyEmailCode(emailCode, auth);
      setEmailCode('');
      setDevEmailHint('');
      onUserUpdated?.(updatedUser);
      onToast?.('Email address verified!');
    } catch (err) {
      setEmailError(err.message || 'Email verification failed.');
    } finally {
      setEmailBusy(false);
    }
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
      {/* Phone Verification */}
      <div
        style={{
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '14px',
          padding: '18px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: '#0f172a' }}>
            Phone Verification
          </h4>
          <span
            style={{
              fontSize: '0.75rem',
              fontWeight: 700,
              padding: '3px 10px',
              borderRadius: '999px',
              background: user?.isPhoneVerified ? '#ecfdf5' : '#fef3c7',
              color: user?.isPhoneVerified ? '#047857' : '#b45309',
            }}
          >
            {user?.isPhoneVerified ? 'Verified' : 'Unverified'}
          </span>
        </div>

        {user?.phoneVerificationMode === 'disabled' ? (
          <p role="status">Demo mode ? phone verification is disabled. No SMS will be sent.</p>
        ) : (
          <>
            {simulated && (
              <p role="status">Demo simulation only. Use fictional details. No SMS is sent and phone ownership stays unconfirmed.</p>
            )}
            <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
              <input
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="+919876543210"
                style={{
                  flex: 1,
                  padding: '9px 12px',
                  borderRadius: '10px',
                  border: '1px solid #cbd5e1',
                  fontSize: '0.9rem',
                }}
              />
              <button
                type="button"
                disabled={phoneBusy || phoneCooldown > 0 || !phoneInput.trim()}
                onClick={handleSendOtp}
                style={{
                  padding: '9px 14px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#0d9488',
                  color: '#fff',
                  fontWeight: 600,
                  fontSize: '0.84rem',
                  cursor: phoneBusy || phoneCooldown > 0 ? 'not-allowed' : 'pointer',
                  opacity: phoneBusy || phoneCooldown > 0 ? 0.6 : 1,
                }}
              >
                {phoneCooldown > 0 ? `Resend (${phoneCooldown}s)` : simulated ? 'Simulate OTP' : 'Send OTP'}
              </button>
            </div>

            {devOtpHint && (
              <p style={{ margin: '0 0 8px', fontSize: '0.78rem', color: '#0f766e', background: '#f0fdfa', padding: '6px 10px', borderRadius: '8px' }}>
                Dev OTP code: <strong>{devOtpHint}</strong>
              </p>
            )}

            {!user?.isPhoneVerified && (
              <form onSubmit={handleVerifyOtp} style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="Enter 6-digit OTP"
                  style={{
                    flex: 1,
                    padding: '9px 12px',
                    borderRadius: '10px',
                    border: '1px solid #cbd5e1',
                    fontSize: '0.9rem',
                  }}
                />
                <button
                  type="submit"
                  disabled={phoneBusy || otpCode.length !== 6}
                  style={{
                    padding: '9px 14px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#0f172a',
                    color: '#fff',
                    fontWeight: 600,
                    fontSize: '0.84rem',
                    cursor: 'pointer',
                  }}
                >
                  {simulated ? 'Check demo code' : 'Verify OTP'}
                </button>
              </form>
            )}

            {phoneError && (
              <p style={{ margin: '8px 0 0', fontSize: '0.8rem', color: '#dc2626' }}>{phoneError}</p>
            )}
          </>
        )}
      </div>

      {/* Email Verification */}
      <div
        style={{
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '14px',
          padding: '18px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: '#0f172a' }}>
            Email Verification
          </h4>
          <span
            style={{
              fontSize: '0.75rem',
              fontWeight: 700,
              padding: '3px 10px',
              borderRadius: '999px',
              background: user?.isEmailVerified ? '#ecfdf5' : '#fef3c7',
              color: user?.isEmailVerified ? '#047857' : '#b45309',
            }}
          >
            {user?.isEmailVerified ? 'Verified' : 'Unverified'}
          </span>
        </div>

        <p style={{ margin: '0 0 10px', fontSize: '0.86rem', color: '#475569' }}>
          Current email: <strong>{user?.email || '—'}</strong>
        </p>

        {!user?.isEmailVerified && (
          <>
            <button
              type="button"
              disabled={emailBusy || emailCooldown > 0}
              onClick={handleSendEmailCode}
              style={{
                padding: '8px 14px',
                borderRadius: '10px',
                border: 'none',
                background: '#0d9488',
                color: '#fff',
                fontWeight: 600,
                fontSize: '0.84rem',
                marginBottom: '10px',
                cursor: emailBusy || emailCooldown > 0 ? 'not-allowed' : 'pointer',
                opacity: emailBusy || emailCooldown > 0 ? 0.6 : 1,
              }}
            >
              {emailCooldown > 0 ? `Resend (${emailCooldown}s)` : 'Send Verification Code'}
            </button>

            {devEmailHint && (
              <p style={{ margin: '0 0 8px', fontSize: '0.78rem', color: '#0f766e', background: '#f0fdfa', padding: '6px 10px', borderRadius: '8px' }}>
                Dev Email Code: <strong>{devEmailHint}</strong>
              </p>
            )}

            <form onSubmit={handleVerifyEmail} style={{ display: 'flex', gap: '8px' }}>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={emailCode}
                onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, ''))}
                placeholder="6-digit code"
                style={{
                  flex: 1,
                  padding: '9px 12px',
                  borderRadius: '10px',
                  border: '1px solid #cbd5e1',
                  fontSize: '0.9rem',
                }}
              />
              <button
                type="submit"
                disabled={emailBusy || emailCode.length !== 6}
                style={{
                  padding: '9px 14px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#0f172a',
                  color: '#fff',
                  fontWeight: 600,
                  fontSize: '0.84rem',
                  cursor: 'pointer',
                }}
              >
                Verify Email
              </button>
            </form>
          </>
        )}

        {emailError && (
          <p style={{ margin: '8px 0 0', fontSize: '0.8rem', color: '#dc2626' }}>{emailError}</p>
        )}
      </div>
    </div>
  );
}
