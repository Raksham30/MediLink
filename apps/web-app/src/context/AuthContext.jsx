import React, { createContext, useContext, useState, useEffect } from 'react';

const AUTH_API_URL = import.meta.env.VITE_AUTH_API_URL || 'http://localhost:5001';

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
  const refreshAccessToken = async () => {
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
  };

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
      sessionStorage.removeItem('medilink_review_prompt_' + user?.id);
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

    const token = data.data.accessToken;
    const userData = data.data.user;

    setAccessToken(token);
    setUser(userData);
    sessionStorage.setItem('medilink_token', token);
    sessionStorage.setItem('medilink_user', JSON.stringify(userData));

    return { token, user: userData };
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

    return data;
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
      sessionStorage.removeItem('medilink_review_prompt_' + user?.id);
      setAccessToken(null);
      setUser(null);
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
