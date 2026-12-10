import React, { createContext, useCallback, useContext, useState, useEffect } from 'react';

const AUTH_API_URL = import.meta.env.VITE_AUTH_API_URL || 'http://localhost:5001';
const PENDING_OTP_STORAGE_KEY = 'medilink_pending_otp';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [accessToken, setAccessToken] = useState(() => {
    return sessionStorage.getItem('medilink_token') || null;
  });
  const [user, setUser] = useState(() => {
    const saved = sessionStorage.getItem('medilink_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [loading, setLoading] = useState(true);

  // Refresh access token via /api/auth/refresh (using httpOnly cookie)
  const refreshAccessToken = useCallback(async () => {
    try {
      const res = await fetch(`${AUTH_API_URL}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
      });

      const data = await res.json();
      if (!res.ok || !data.data?.accessToken) {
        throw new Error(data.message || 'Token refresh failed');
      }

      const newToken = data.data.accessToken;
      setAccessToken(newToken);
      sessionStorage.setItem('medilink_token', newToken);
      return newToken;
    } catch (err) {
      console.warn('Token refresh failed:', err.message);
      return null;
    }
  }, []);

  // Fetch current user details from /api/auth/me
  const fetchMe = async (token) => {
    try {
      let currentToken = token;
      let res = await fetch(`${AUTH_API_URL}/api/auth/me`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${currentToken}`,
          'Content-Type': 'application/json',
        },
        credentials: 'include',
      });

      // If token expired, attempt transparent refresh once
      if (res.status === 401) {
        const freshToken = await refreshAccessToken();
        if (freshToken) {
          currentToken = freshToken;
          res = await fetch(`${AUTH_API_URL}/api/auth/me`, {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${currentToken}`,
              'Content-Type': 'application/json',
            },
            credentials: 'include',
          });
        }
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Session expired');
      }

      const userData = data.data.user;
      setUser(userData);
      sessionStorage.setItem('medilink_user', JSON.stringify(userData));
      return userData;
    } catch (err) {
      console.warn('Auth check failed:', err.message);
      // Clear invalid session
      setAccessToken(null);
      setUser(null);
      sessionStorage.removeItem('medilink_token');
      sessionStorage.removeItem('medilink_user');
      return null;
    }
  };

  // On initial mount, verify token if available
  useEffect(() => {
    const initAuth = async () => {
      if (accessToken) {
        await fetchMe(accessToken);
      }
      setLoading(false);
    };

    initAuth();
  }, []);

  const savePendingOtpSession = (payload) => {
    const nowMs = Date.now();
    const pending = {
      flow: payload.flow || (payload.registrationToken ? 'register' : 'login'),
      otpToken: payload.otpToken || null,
      registrationToken: payload.registrationToken || null,
      email: payload.email || null,
      maskedEmail: payload.maskedEmail,
      expiresAtMs: nowMs + (payload.expiresInSeconds || 300) * 1000,
      resendAvailableAtMs: nowMs + (payload.resendCooldownSeconds || 45) * 1000,
      resendCooldownSeconds: payload.resendCooldownSeconds || 45,
      expiresInSeconds: payload.expiresInSeconds || 300,
    };
    sessionStorage.setItem(PENDING_OTP_STORAGE_KEY, JSON.stringify(pending));
    return pending;
  };

  const getPendingOtpSession = () => {
    try {
      const raw = sessionStorage.getItem(PENDING_OTP_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };

  const clearPendingOtpSession = () => {
    sessionStorage.removeItem(PENDING_OTP_STORAGE_KEY);
  };

  const login = async (email, password) => {
    const res = await fetch(`${AUTH_API_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include', // Needed for refresh cookie
      body: JSON.stringify({ email, password }),
    });

    const data = await res.json();

    if (!res.ok) {
      if (data.errors && data.errors.length > 0) {
        throw new Error(data.errors.map((e) => e.message).join('. '));
      }
      throw new Error(data.message || 'Login failed');
    }

    if (data.data?.otpRequired) {
      const pending = savePendingOtpSession(data.data);
      return { otpRequired: true, ...pending };
    }

    const token = data.data.accessToken;
    const userData = data.data.user;

    setAccessToken(token);
    setUser(userData);
    sessionStorage.setItem('medilink_token', token);
    sessionStorage.setItem('medilink_user', JSON.stringify(userData));

    return { otpRequired: false, token, user: userData };
  };

  const verifyLoginOtp = async (otpToken, otp) => {
    const res = await fetch(`${AUTH_API_URL}/api/auth/verify-login-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ otpToken, otp }),
    });

    const data = await res.json();

    if (!res.ok) {
      if (data.errors && data.errors.length > 0) {
        throw new Error(data.errors.map((e) => e.message).join('. '));
      }
      const err = new Error(data.message || 'OTP verification failed');
      err.status = res.status;
      err.data = data.data;
      throw err;
    }

    const token = data.data.accessToken;
    const userData = data.data.user;

    clearPendingOtpSession();
    setAccessToken(token);
    setUser(userData);
    sessionStorage.setItem('medilink_token', token);
    sessionStorage.setItem('medilink_user', JSON.stringify(userData));

    return { token, user: userData };
  };

  const resendLoginOtp = async (otpToken) => {
    const res = await fetch(`${AUTH_API_URL}/api/auth/resend-login-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ otpToken }),
    });

    const data = await res.json();

    if (!res.ok) {
      const err = new Error(data.message || 'Failed to resend verification code');
      err.status = res.status;
      err.data = data.data;
      throw err;
    }

    return savePendingOtpSession(data.data);
  };

  const signupPatient = async (name, email, password) => {
    const res = await fetch(`${AUTH_API_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        name,
        email,
        password,
        role: 'patient',
      }),
    });

    const data = await res.json();

    if (!res.ok) {
      if (data.errors && data.errors.length > 0) {
        throw new Error(data.errors.map((e) => e.message).join('. '));
      }
      throw new Error(data.message || 'Registration failed');
    }

    if (data.data?.otpRequired) {
      const pending = savePendingOtpSession({ ...data.data, flow: 'register', email });
      return { otpRequired: true, ...pending };
    }

    return data;
  };

  const verifyRegisterOtp = async (registrationToken, otp) => {
    const res = await fetch(`${AUTH_API_URL}/api/auth/verify-register-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ registrationToken, otp }),
    });

    const data = await res.json();

    if (!res.ok) {
      if (data.errors && data.errors.length > 0) {
        throw new Error(data.errors.map((e) => e.message).join('. '));
      }
      const err = new Error(data.message || 'Registration OTP verification failed');
      err.status = res.status;
      err.data = data.data;
      throw err;
    }

    clearPendingOtpSession();
    return data;
  };

  const resendRegisterOtp = async (registrationToken, email) => {
    const res = await fetch(`${AUTH_API_URL}/api/auth/resend-register-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ registrationToken }),
    });

    const data = await res.json();

    if (!res.ok) {
      const err = new Error(data.message || 'Failed to resend verification code');
      err.status = res.status;
      err.data = data.data;
      throw err;
    }

    return savePendingOtpSession({ ...data.data, flow: 'register', email });
  };

  const logout = async () => {
    try {
      await fetch(`${AUTH_API_URL}/api/auth/logout`, {
        method: 'POST',
        credentials: 'include',
      });
    } catch (err) {
      console.error('Logout error:', err);
    } finally {
      setAccessToken(null);
      setUser(null);
      clearPendingOtpSession();
      sessionStorage.removeItem('medilink_token');
      sessionStorage.removeItem('medilink_user');
    }
  };

  return (
    <AuthContext.Provider
      value={{
        accessToken,
        user,
        loading,
        login,
        verifyLoginOtp,
        resendLoginOtp,
        verifyRegisterOtp,
        resendRegisterOtp,
        getPendingOtpSession,
        clearPendingOtpSession,
        signupPatient,
        logout,
        fetchMe,
        refreshAccessToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
