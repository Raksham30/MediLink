import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { authFetch } from '../utils/api';
import {
  Bell,
  CheckCircle,
  Calendar,
  XCircle,
  Clock,
  CheckCheck,
  RefreshCw,
  Trash2,
  FileText,
  CalendarPlus,
} from 'lucide-react';

const APPOINTMENT_API_URL = import.meta.env.VITE_APPOINTMENT_API_URL || 'http://localhost:5003';

export default function NotificationBell() {
  const { user, accessToken, refreshAccessToken } = useAuth();
  const auth = { accessToken, refreshAccessToken };
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState('all'); // 'all' | 'unread'
  const dropdownRef = useRef(null);

  const fetchNotifications = async () => {
    if (!user?.id) return;
    try {
      setLoading(true);
      const res = await authFetch(`${APPOINTMENT_API_URL}/api/notifications?limit=30`, {}, auth);
      if (!res.ok) return;
      const data = await res.json();
      if (data.success) {
        setNotifications(data.data || []);
        setUnreadCount(data.unreadCount || 0);
      }
    } catch (err) {
      // Background poll failure handled gracefully
    } finally {
      setLoading(false);
    }
  };

  // Poll for notifications every 15s when user is logged in
  useEffect(() => {
    if (!user?.id) return;
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 15000);
    return () => clearInterval(interval);
  }, [user?.id, accessToken, refreshAccessToken]);

  // Handle clicking outside the dropdown to close it
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const markAsRead = async (notificationId) => {
    try {
      const res = await authFetch(`${APPOINTMENT_API_URL}/api/notifications/me/${notificationId}/read`, {
        method: 'PATCH',
      }, auth);
      if (res.ok) {
        setNotifications((prev) =>
          prev.map((n) => (n._id === notificationId ? { ...n, read: true } : n))
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }
    } catch {
      // ignore
    }
  };

  const markAllAsRead = async () => {
    if (!user?.id) return;
    try {
      const res = await authFetch(`${APPOINTMENT_API_URL}/api/notifications/read-all`, { method: 'PATCH' }, auth);
      if (res.ok) {
        setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
        setUnreadCount(0);
      }
    } catch {
      // ignore
    }
  };

  const clearAllNotifications = async () => {
    if (!user?.id) return;
    try {
      const res = await authFetch(`${APPOINTMENT_API_URL}/api/notifications`, { method: 'DELETE' }, auth);
      if (res.ok) {
        setNotifications([]);
        setUnreadCount(0);
      }
    } catch {
      // ignore
    }
  };

  const formatTimeAgo = (dateStr) => {
    if (!dateStr) return '';
    const now = new Date();
    const past = new Date(dateStr);
    const diffMs = now - past;
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHour = Math.floor(diffMin / 60);
    const diffDay = Math.floor(diffHour / 24);

    if (diffMin < 1) return 'Just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    if (diffHour < 24) return `${diffHour}h ago`;
    if (diffDay < 7) return `${diffDay}d ago`;
    return past.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  const filteredNotifications = notifications.filter((n) => {
    if (filter === 'unread') return !n.read;
    return true;
  });

  const getNotificationIcon = (type) => {
    switch (type) {
      case 'BOOKING_CONFIRMED':
        return (
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              background: 'var(--primary-50)',
              color: 'var(--primary-700)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <CheckCircle size={18} />
          </div>
        );
      case 'NEW_APPOINTMENT_BOOKED':
        return (
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              background: 'var(--info-50)',
              color: 'var(--info-700)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Calendar size={18} />
          </div>
        );
      case 'APPOINTMENT_CANCELLED':
        return (
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              background: 'var(--danger-50)',
              color: 'var(--danger-600)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <XCircle size={18} />
          </div>
        );
      case 'APPOINTMENT_REMINDER':
        return (
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              background: 'var(--warning-50)',
              color: 'var(--warning-700)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Clock size={18} />
          </div>
        );
      case 'CONSULTATION_COMPLETED':
        return (
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              background: 'var(--primary-50)',
              color: 'var(--primary-700)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <FileText size={18} />
          </div>
        );
      case 'FOLLOW_UP_REMINDER':
        return (
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              background: 'var(--info-50)',
              color: 'var(--info-700)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <CalendarPlus size={18} />
          </div>
        );
      default:
        return (
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              background: 'var(--slate-100)',
              color: 'var(--slate-600)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Bell size={18} />
          </div>
        );
    }
  };

  return (
    <div className="notification-bell-container" ref={dropdownRef} style={{ position: 'relative' }}>
      {/* Bell Button */}
      <button
        onClick={() => {
          setIsOpen(!isOpen);
          if (!isOpen) fetchNotifications();
        }}
        className="btn-icon"
        style={{
          position: 'relative',
          background: isOpen ? 'var(--slate-100)' : 'transparent',
          border: '1px solid var(--slate-200)',
          borderRadius: 'var(--radius-md)',
          width: '38px',
          height: '38px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          color: unreadCount > 0 ? 'var(--primary-700)' : 'var(--slate-600)',
          transition: 'all 0.15s ease',
        }}
        aria-label="Open notifications"
        title="View Notifications"
      >
        <Bell size={18} />
        {unreadCount > 0 && (
          <span
            style={{
              position: 'absolute',
              top: '-5px',
              right: '-5px',
              background: 'var(--primary-600)',
              color: '#ffffff',
              fontSize: '0.6875rem',
              fontWeight: '700',
              minWidth: '18px',
              height: '18px',
              borderRadius: '999px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '0 4px',
              border: '2px solid #ffffff',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {/* Dropdown Panel */}
      {isOpen && (
        <div
          className="notification-dropdown"
          style={{
            position: 'absolute',
            top: 'calc(100% + 8px)',
            right: 0,
            width: '380px',
            maxWidth: '90vw',
            background: '#ffffff',
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--slate-200)',
            boxShadow: 'var(--shadow-xl)',
            zIndex: 100,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            maxHeight: '480px',
          }}
        >
          {/* Header */}
          <div
            style={{
              padding: '0.875rem 1rem',
              borderBottom: '1px solid var(--slate-200)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: 'var(--slate-50)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span style={{ fontWeight: 700, fontSize: '0.9375rem', color: 'var(--slate-900)' }}>
                Notifications
              </span>
              {unreadCount > 0 && (
                <span
                  style={{
                    background: 'var(--primary-100)',
                    color: 'var(--primary-800)',
                    fontSize: '0.6875rem',
                    fontWeight: 700,
                    padding: '0.125rem 0.5rem',
                    borderRadius: '999px',
                  }}
                >
                  {unreadCount} new
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
              {unreadCount > 0 && (
                <button
                  onClick={markAllAsRead}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--primary-700)',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    cursor: 'pointer',
                    padding: '0.25rem 0.5rem',
                    borderRadius: 'var(--radius-sm)',
                  }}
                  title="Mark all as read"
                >
                  <CheckCheck size={14} />
                  <span>Mark read</span>
                </button>
              )}
              {notifications.length > 0 && (
                <button
                  onClick={clearAllNotifications}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--danger-600, #dc2626)',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    cursor: 'pointer',
                    padding: '0.25rem 0.5rem',
                    borderRadius: 'var(--radius-sm)',
                  }}
                  title="Clear all notifications"
                >
                  <Trash2 size={13} />
                  <span>Clear all</span>
                </button>
              )}
              <button
                onClick={fetchNotifications}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--slate-500)',
                  cursor: 'pointer',
                  padding: '0.25rem',
                  display: 'flex',
                }}
                title="Refresh notifications"
              >
                <RefreshCw size={13} className={loading ? 'spinning' : ''} />
              </button>
            </div>
          </div>

          {/* Filter Tabs */}
          <div
            style={{
              display: 'flex',
              borderBottom: '1px solid var(--slate-200)',
              padding: '0.25rem 0.75rem',
              gap: '0.5rem',
              background: '#ffffff',
            }}
          >
            <button
              onClick={() => setFilter('all')}
              style={{
                background: filter === 'all' ? 'var(--slate-100)' : 'transparent',
                border: 'none',
                padding: '0.25rem 0.625rem',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.75rem',
                fontWeight: filter === 'all' ? 700 : 500,
                color: filter === 'all' ? 'var(--slate-900)' : 'var(--slate-600)',
                cursor: 'pointer',
              }}
            >
              All ({notifications.length})
            </button>
            <button
              onClick={() => setFilter('unread')}
              style={{
                background: filter === 'unread' ? 'var(--primary-50)' : 'transparent',
                border: 'none',
                padding: '0.25rem 0.625rem',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.75rem',
                fontWeight: filter === 'unread' ? 700 : 500,
                color: filter === 'unread' ? 'var(--primary-800)' : 'var(--slate-600)',
                cursor: 'pointer',
              }}
            >
              Unread ({unreadCount})
            </button>
          </div>

          {/* Notifications List */}
          <div
            style={{
              overflowY: 'auto',
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {filteredNotifications.length === 0 ? (
              <div
                style={{
                  padding: '2.5rem 1rem',
                  textAlign: 'center',
                  color: 'var(--slate-400)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '0.5rem',
                }}
              >
                <Bell size={28} strokeWidth={1.5} />
                <span style={{ fontSize: '0.875rem', fontWeight: 500 }}>
                  {filter === 'unread' ? 'No unread notifications' : 'No notifications yet'}
                </span>
                <span style={{ fontSize: '0.75rem' }}>
                  {filter === 'unread'
                    ? "You're all caught up!"
                    : 'Booking updates and reminders will appear here.'}
                </span>
              </div>
            ) : (
              filteredNotifications.map((n) => (
                <div
                  key={n._id}
                  onClick={() => !n.read && markAsRead(n._id)}
                  style={{
                    padding: '0.75rem 1rem',
                    borderBottom: '1px solid var(--slate-100)',
                    background: n.read ? '#ffffff' : 'rgba(236, 253, 245, 0.4)',
                    cursor: n.read ? 'default' : 'pointer',
                    display: 'flex',
                    gap: '0.75rem',
                    alignItems: 'flex-start',
                    transition: 'background 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    if (!n.read) e.currentTarget.style.background = 'var(--primary-50)';
                  }}
                  onMouseLeave={(e) => {
                    if (!n.read) e.currentTarget.style.background = 'rgba(236, 253, 245, 0.4)';
                  }}
                >
                  {getNotificationIcon(n.type)}

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        marginBottom: '0.25rem',
                      }}
                    >
                      <span
                        style={{
                          fontWeight: n.read ? 600 : 700,
                          fontSize: '0.8125rem',
                          color: 'var(--slate-900)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {n.title}
                      </span>
                      <span
                        style={{
                          fontSize: '0.6875rem',
                          color: 'var(--slate-400)',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {formatTimeAgo(n.createdAt)}
                      </span>
                    </div>

                    <p
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--slate-600)',
                        lineHeight: 1.4,
                        margin: 0,
                      }}
                    >
                      {n.message}
                    </p>

                    {/* Cancellation Reason Callout if applicable */}
                    {n.type === 'APPOINTMENT_CANCELLED' && n.details?.cancellationReason && (
                      <div
                        style={{
                          marginTop: '0.375rem',
                          padding: '0.375rem 0.5rem',
                          background: 'var(--danger-50)',
                          borderLeft: '3px solid var(--danger-500)',
                          borderRadius: '0 4px 4px 0',
                          fontSize: '0.6875rem',
                          color: 'var(--danger-700)',
                        }}
                      >
                        <strong>Reason:</strong> {n.details.cancellationReason}
                      </div>
                    )}

                    {/* Action link for Consultation Completed or Follow-Up Reminder */}
                    {(n.type === 'CONSULTATION_COMPLETED' || n.type === 'FOLLOW_UP_REMINDER' || n.type === 'REVIEW_REQUEST') && (
                      <div style={{ marginTop: '0.4rem' }}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!n.read) markAsRead(n._id);
                            setIsOpen(false);
                            if (n.type === 'REVIEW_REQUEST') {
                              navigate('/patient?review=' + encodeURIComponent(n.appointmentId));
                            } else if (n.type === 'FOLLOW_UP_REMINDER') {
                              navigate('/patient', {
                                state: {
                                  preselectFollowUp: {
                                    hospitalId: n.details?.hospitalId,
                                    doctorId: n.details?.doctorId,
                                  },
                                },
                              });
                            } else if (n.details?.consultationId) {
                              navigate(`/patient/medical-records/${n.details.consultationId}`);
                            } else {
                              navigate('/patient/medical-records');
                            }
                          }}
                          style={{
                            background: 'var(--primary-50)',
                            color: 'var(--primary-700)',
                            border: '1px solid var(--primary-200)',
                            borderRadius: '4px',
                            padding: '0.2rem 0.5rem',
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          {n.type === 'REVIEW_REQUEST' ? 'Write a Review' : n.type === 'FOLLOW_UP_REMINDER' ? 'Book Follow-Up' : 'View Medical Record'}
                        </button>
                      </div>
                    )}

                    {/* Delivery Status Indicator */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        marginTop: '0.375rem',
                        fontSize: '0.6875rem',
                        color: 'var(--slate-400)',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                        <span
                          style={{
                            width: '5px',
                            height: '5px',
                            borderRadius: '50%',
                            background: n.read ? 'var(--slate-300)' : 'var(--primary-500)',
                          }}
                        />
                        {n.read ? 'Read' : 'Unread'}
                      </span>
                      {n.deliveryChannels?.email?.status === 'simulated_delivered' && (
                        <span>• Email receipt</span>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
