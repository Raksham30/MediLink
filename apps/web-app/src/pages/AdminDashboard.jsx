import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import AddHospitalModal from '../components/AddHospitalModal';
import { AdminReviewModeration } from '../components/reviews';
import { authFetch } from '../utils/api';
import { formatFeeDisplay, formatINR } from '../utils/currency';

import {
  Building2,
  Users,
  Layers,
  Calendar,
  Plus,
  ArrowRight,
  MapPin,
  AlertCircle,
  Stethoscope,
  IndianRupee,
  CreditCard,
  RefreshCw,
} from 'lucide-react';

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
  CartesianGrid,
  Legend,
} from 'recharts';

const HOSPITAL_API_URL =
  import.meta.env.VITE_HOSPITAL_API_URL || 'http://localhost:5002';
const APPOINTMENT_API_URL =
  import.meta.env.VITE_APPOINTMENT_API_URL || 'http://localhost:5003';
const PAYMENT_API_URL =
  import.meta.env.VITE_PAYMENT_API_URL || 'http://localhost:5004';

const STATUS_CHART_COLORS = {
  scheduled: '#059669',
  completed: '#0284c7',
  cancelled: '#ef4444',
};

const CHART_COLORS = [
  '#059669',
  '#10b981',
  '#34d399',
  '#0d9488',
  '#14b8a6',
  '#0284c7',
  '#6366f1',
];

function DashboardHospitalCard({ hospital, navigate }) {
  return (
    <div
      style={{
        background: '#ffffff',
        border: '1px solid #e2e8f0',
        borderRadius: '16px',
        padding: '24px',
        boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
      }}
    >
      <div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '15px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
            }}
          >
            <div
              style={{
                width: '48px',
                height: '48px',
                borderRadius: '12px',
                background: '#ecfdf5',
                color: '#059669',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Building2 size={24} />
            </div>

            <div>
              <h3
                style={{
                  margin: 0,
                  color: '#172033',
                  fontSize: '1.05rem',
                }}
              >
                {hospital.name}
              </h3>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  marginTop: '6px',
                  color: '#64748b',
                  fontSize: '0.85rem',
                }}
              >
                <MapPin size={14} />
                <span>{hospital.address || 'N/A'}</span>
              </div>
            </div>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: '10px',
            marginTop: '22px',
          }}
        >
          <div
            style={{
              minWidth: 0,
              padding: '10px',
              background: '#f8fafc',
              borderRadius: '10px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '7px',
                color: '#64748b',
                fontSize: '0.8rem',
              }}
            >
              <Stethoscope size={15} />
              Doctors
            </div>

            <strong
              style={{
                display: 'block',
                marginTop: '5px',
                fontSize: '1.2rem',
                color: '#172033',
              }}
            >
              {(hospital.doctors || []).length}
            </strong>
          </div>

          <div
            style={{
              flex: 1,
              padding: '12px',
              background: '#f8fafc',
              borderRadius: '10px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '7px',
                color: '#64748b',
                fontSize: '0.8rem',
              }}
            >
              <Layers size={15} />
              Departments
            </div>

            <strong
              style={{
                display: 'block',
                marginTop: '5px',
                fontSize: '1.2rem',
                color: '#172033',
              }}
            >
              {(hospital.departments || []).length}
            </strong>
          </div>

          <div
            style={{
              minWidth: 0,
              padding: '10px',
              background: '#ecfdf5',
              borderRadius: '10px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                color: '#047857',
                fontSize: '0.78rem',
                whiteSpace: 'nowrap',
              }}
            >
              <IndianRupee size={14} />
              Default Fee
            </div>

            <strong
              style={{
                display: 'block',
                marginTop: '5px',
                fontSize: '0.98rem',
                color: '#065f46',
                whiteSpace: 'nowrap',
              }}
            >
              {formatFeeDisplay(hospital.defaultFee ?? 200)}
            </strong>
          </div>
        </div>
      </div>

      <button
        className="btn btn-secondary"
        style={{
          width: '100%',
          marginTop: '18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px',
        }}
        onClick={() => navigate(`/admin/hospitals/${hospital._id}`)}
      >
        View Hospital Details
        <ArrowRight size={16} />
      </button>
    </div>
  );
}

export default function AdminDashboard() {
  const { user, accessToken, refreshAccessToken } = useAuth();
  const navigate = useNavigate();

  const [hospitals, setHospitals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isAddHospitalOpen, setIsAddHospitalOpen] = useState(false);

  // Admin transactions state
  const [transactions, setTransactions] = useState([]);
  const [txSummary, setTxSummary] = useState(null);
  const [loadingTx, setLoadingTx] = useState(false);
  const [txError, setTxError] = useState(null);
  const [txHospitalFilter, setTxHospitalFilter] = useState('');
  const [txStatusFilter, setTxStatusFilter] = useState('');
  const [txPage, setTxPage] = useState(1);
  const [txPages, setTxPages] = useState(1);

  // Admin booking analytics state
  const [bookingAnalytics, setBookingAnalytics] = useState(null);
  const [loadingBookingAnalytics, setLoadingBookingAnalytics] = useState(false);
  const [bookingAnalyticsError, setBookingAnalyticsError] = useState(null);
  const [analyticsView, setAnalyticsView] = useState('status'); // 'status' | 'trend' | 'hospital'

  const accessTokenRef = useRef(accessToken);
  accessTokenRef.current = accessToken;
  const hasToken = Boolean(accessToken);

  const fetchHospitals = useCallback(async ({ silent = false } = {}) => {
    try {
      if (!silent) setLoading(true);
      setError(null);

      if (!user?.id) {
        throw new Error('Admin user information is missing.');
      }

      if (!accessTokenRef.current) {
        throw new Error('Authentication token is missing. Please sign in again.');
      }

      const url = `${HOSPITAL_API_URL}/api/hospitals/by-admin/${user.id}`;

      const res = await authFetch(
        url,
        { method: 'GET' },
        { accessToken: accessTokenRef.current, refreshAccessToken }
      );

      let data;

      try {
        data = await res.json();
      } catch (parseErr) {
        throw new Error('Hospital service returned an unreadable response.');
      }

      console.log('🏥 Hospital API response:', data);

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          throw new Error(
            'You are not authorized to view this admin data. Please sign in again.'
          );
        }

        throw new Error(
          data.message || `Hospital service error (HTTP ${res.status})`
        );
      }

      setHospitals(data.data || []);
    } catch (err) {
      console.error('❌ Failed to fetch hospitals:', err);

      if (err instanceof TypeError) {
        setError(
          'Could not reach the Hospital service. Please check your connection or try again shortly.'
        );
      } else {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  }, [user?.id, refreshAccessToken]);

  useEffect(() => {
    if (user?.id && hasToken) {
      fetchHospitals();
    }
  }, [user?.id, hasToken, fetchHospitals]);

  const fetchTransactions = useCallback(async () => {
    if (!user?.id || !accessTokenRef.current) return;
    try {
      setLoadingTx(true);
      setTxError(null);
      const params = new URLSearchParams({
        page: String(txPage),
        limit: '10',
      });
      if (txHospitalFilter) params.set('hospitalId', txHospitalFilter);
      if (txStatusFilter) params.set('status', txStatusFilter);

      const res = await authFetch(
        `${PAYMENT_API_URL}/api/payments/admin/transactions?${params.toString()}`,
        { method: 'GET' },
        { accessToken: accessTokenRef.current, refreshAccessToken }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || `Payment service error (${res.status})`);
      }
      setTransactions(data.data || []);
      setTxSummary(data.summary || null);
      setTxPages(data.pages || 1);
    } catch (err) {
      if (err instanceof TypeError) {
        setTxError('Could not reach the Payment service.');
      } else {
        setTxError(err.message);
      }
    } finally {
      setLoadingTx(false);
    }
  }, [user?.id, hasToken, refreshAccessToken, txPage, txHospitalFilter, txStatusFilter]);

  useEffect(() => {
    fetchTransactions();
  }, [fetchTransactions]);

  const fetchBookingAnalytics = useCallback(async () => {
    if (!user?.id || !accessTokenRef.current) return;
    try {
      setLoadingBookingAnalytics(true);
      setBookingAnalyticsError(null);
      const res = await authFetch(
        `${APPOINTMENT_API_URL}/api/appointments/admin/analytics?days=14`,
        { method: 'GET' },
        { accessToken: accessTokenRef.current, refreshAccessToken }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || `Appointment service error (${res.status})`);
      }
      setBookingAnalytics(data.data || null);
    } catch (err) {
      if (err instanceof TypeError) {
        setBookingAnalyticsError('Could not reach the Appointment service.');
      } else {
        setBookingAnalyticsError(err.message);
      }
    } finally {
      setLoadingBookingAnalytics(false);
    }
  }, [user?.id, hasToken, refreshAccessToken]);

  useEffect(() => {
    fetchBookingAnalytics();
  }, [fetchBookingAnalytics]);

  const totalHospitals = hospitals.length;

  const totalDoctors = hospitals.reduce(
    (acc, hospital) =>
      acc + (hospital.doctors ? hospital.doctors.length : 0),
    0
  );

  const allDepartments = new Set();

  hospitals.forEach((hospital) => {
    (hospital.departments || []).forEach((department) => {
      allDepartments.add(department);
    });
  });

  const totalDepartments = allDepartments.size;

  const specMap = {};

  hospitals.forEach((hospital) => {
    (hospital.doctors || []).forEach((doctor) => {
      const specialization =
        doctor.specialization || 'General Medicine';

      specMap[specialization] =
        (specMap[specialization] || 0) + 1;
    });
  });

  const chartData = Object.entries(specMap).map(
    ([name, count]) => ({
      name,
      doctors: count,
    })
  );

  const handleHospitalAdded = () => {
    setIsAddHospitalOpen(false);
    fetchHospitals();
  };

  return (
    <div className="app-layout">
      <Navbar />

      <main className="main-content">
        <div className="page-header">
          <div>
            <h1 className="page-title">Admin Dashboard</h1>

            <p className="page-subtitle">
              Overview & facility management for your affiliated medical centers
            </p>
          </div>

          <button
            onClick={() => setIsAddHospitalOpen(true)}
            className="btn btn-primary"
          >
            <Plus size={18} />
            <span>Add Hospital</span>
          </button>
        </div>

        {error && (
          <div className="alert alert-error">
            <AlertCircle
              size={18}
              style={{ flexShrink: 0 }}
            />

            <div>
              <strong>Error:</strong> {error}
            </div>
          </div>
        )}

        <div className="stats-grid">
          <div className="stat-card">
            <div className="stat-info">
              <span className="stat-value">
                {loading ? '...' : totalHospitals}
              </span>

              <span className="stat-label">
                Managed Hospitals
              </span>
            </div>

            <div className="stat-icon-wrapper">
              <Building2 size={24} />
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-info">
              <span className="stat-value">
                {loading ? '...' : totalDoctors}
              </span>

              <span className="stat-label">
                Total Assigned Doctors
              </span>
            </div>

            <div
              className="stat-icon-wrapper"
              style={{
                backgroundColor: 'var(--info-50)',
                color: 'var(--info-700)',
              }}
            >
              <Users size={24} />
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-info">
              <span className="stat-value">
                {loading ? '...' : totalDepartments}
              </span>

              <span className="stat-label">
                Active Departments
              </span>
            </div>

            <div
              className="stat-icon-wrapper"
              style={{
                backgroundColor: 'var(--warning-50)',
                color: 'var(--warning-700)',
              }}
            >
              <Layers size={24} />
            </div>
          </div>
        </div>

        <div className="analytics-grid">
          <div className="chart-card">
            <div className="chart-card-header">
              <h3 className="chart-card-title">
                Doctor Specialization Distribution
              </h3>

              <p className="chart-card-subtitle">
                Aggregate doctor count by department across all owned facilities
              </p>
            </div>

            <div className="chart-wrapper">
              {chartData.length === 0 ? (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    height: '100%',
                    color: 'var(--slate-400)',
                    fontSize: '0.875rem',
                  }}
                >
                  {loading
                    ? 'Loading doctor distribution...'
                    : 'No doctors assigned yet to generate distribution.'}
                </div>
              ) : (
                <ResponsiveContainer
                  width="100%"
                  height="100%"
                >
                  <BarChart
                    data={chartData}
                    margin={{
                      top: 10,
                      right: 10,
                      left: -20,
                      bottom: 20,
                    }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="#e2e8f0"
                    />

                    <XAxis
                      dataKey="name"
                      tick={{
                        fill: '#64748b',
                        fontSize: 11,
                      }}
                      interval={0}
                      angle={-15}
                      textAnchor="end"
                    />

                    <YAxis
                      allowDecimals={false}
                      tick={{
                        fill: '#64748b',
                        fontSize: 12,
                      }}
                    />

                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        borderColor: '#e2e8f0',
                        borderRadius: '8px',
                        boxShadow:
                          '0 4px 6px rgba(0,0,0,0.08)',
                      }}
                      formatter={(value) => [
                        `${value} doctor(s)`,
                        'Staff Count',
                      ]}
                    />

                    <Bar
                      dataKey="doctors"
                      radius={[6, 6, 0, 0]}
                    >
                      {chartData.map((entry, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={
                            CHART_COLORS[
                            index % CHART_COLORS.length
                            ]
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          <div className="chart-card">
            <div
              className="chart-card-header"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                flexWrap: 'wrap',
                gap: '0.75rem',
              }}
            >
              <div>
                <h3 className="chart-card-title">
                  Appointments & Booking Analytics
                </h3>
                <p className="chart-card-subtitle">
                  Cross-facility appointment metrics
                </p>
              </div>

              <div style={{ display: 'inline-flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                {[
                  { key: 'status', label: 'By Status' },
                  { key: 'trend', label: 'By Date' },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setAnalyticsView(tab.key)}
                    style={{
                      padding: '0.28rem 0.65rem',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      borderRadius: '8px',
                      border:
                        analyticsView === tab.key
                          ? '1px solid #10b981'
                          : '1px solid #e2e8f0',
                      background:
                        analyticsView === tab.key ? '#ecfdf5' : '#ffffff',
                      color: analyticsView === tab.key ? '#047857' : '#64748b',
                      cursor: 'pointer',
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {bookingAnalytics?.summary && bookingAnalytics.summary.total > 0 && (
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                  marginBottom: '0.75rem',
                }}
              >
                <span className="badge department">
                  Total: <strong>{bookingAnalytics.summary.total}</strong>
                </span>
                <span className="badge status-scheduled">
                  Scheduled: {bookingAnalytics.summary.scheduled}
                </span>
                <span className="badge status-completed">
                  Completed: {bookingAnalytics.summary.completed}
                </span>
                <span className="badge status-cancelled">
                  Cancelled: {bookingAnalytics.summary.cancelled}
                </span>
              </div>
            )}

            <div className="chart-wrapper" style={{ minHeight: '260px' }}>
              {loadingBookingAnalytics ? (
                <div
                  style={{
                    height: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#64748b',
                    fontSize: '0.875rem',
                  }}
                >
                  Loading booking analytics...
                </div>
              ) : bookingAnalyticsError ? (
                <div
                  style={{
                    height: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.75rem',
                    textAlign: 'center',
                    color: '#b91c1c',
                    padding: '1rem',
                  }}
                >
                  <div style={{ fontSize: '0.875rem' }}>{bookingAnalyticsError}</div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={fetchBookingAnalytics}
                  >
                    <RefreshCw size={14} /> Retry
                  </button>
                </div>
              ) : !bookingAnalytics?.summary || bookingAnalytics.summary.total === 0 ? (
                <div
                  style={{
                    width: '100%',
                    height: '100%',
                    border: '2px dashed #cbd5e1',
                    borderRadius: '16px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    textAlign: 'center',
                    padding: '24px',
                    background: '#f8fafc',
                  }}
                >
                  <div
                    style={{
                      width: '52px',
                      height: '52px',
                      borderRadius: '50%',
                      background: '#e2e8f0',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginBottom: '12px',
                    }}
                  >
                    <Calendar size={24} color="#64748b" />
                  </div>
                  <h3 style={{ margin: '0 0 8px', color: '#334155' }}>
                    No Booking Data Available
                  </h3>
                  <p style={{ margin: 0, maxWidth: '380px', color: '#64748b', fontSize: '0.85rem', lineHeight: 1.5 }}>
                    Appointment analytics will appear here once patient bookings exist in the platform.
                  </p>
                </div>
              ) : analyticsView === 'status' ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={bookingAnalytics.byStatus || []}
                    margin={{ top: 10, right: 10, left: -20, bottom: 10 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fill: '#64748b', fontSize: 12 }} />
                    <YAxis allowDecimals={false} tick={{ fill: '#64748b', fontSize: 12 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        borderColor: '#e2e8f0',
                        borderRadius: '8px',
                        boxShadow: '0 4px 6px rgba(0,0,0,0.08)',
                      }}
                      formatter={(value) => [`${value} booking(s)`, 'Count']}
                    />
                    <Bar dataKey="count" maxBarSize={56} radius={[6, 6, 0, 0]}>
                      {(bookingAnalytics.byStatus || []).map((entry) => (
                        <Cell
                          key={entry.status}
                          fill={STATUS_CHART_COLORS[entry.status] || '#059669'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={bookingAnalytics.dailyTrend || []}
                    margin={{ top: 10, right: 10, left: -20, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#64748b', fontSize: 11 }}
                      interval="preserveStartEnd"
                    />
                    <YAxis allowDecimals={false} tick={{ fill: '#64748b', fontSize: 12 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        borderColor: '#e2e8f0',
                        borderRadius: '8px',
                        boxShadow: '0 4px 6px rgba(0,0,0,0.08)',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="scheduled" name="Scheduled" stackId="a" maxBarSize={40} fill="#059669" />
                    <Bar dataKey="completed" name="Completed" stackId="a" maxBarSize={40} fill="#0284c7" />
                    <Bar dataKey="cancelled" name="Cancelled" stackId="a" maxBarSize={40} fill="#ef4444" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>

        <div
          style={{
            marginTop: '40px',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '20px',
            }}
          >
            <h2
              style={{
                margin: 0,
                fontSize: '1.5rem',
                color: '#172033',
              }}
            >
              Managed Facilities ({totalHospitals})
            </h2>

            <span
              style={{
                color: '#64748b',
                fontSize: '0.875rem',
              }}
            >
              Select a facility to view doctors and manage staff
            </span>
          </div>

          {loading ? (
            <div
              style={{
                padding: '50px',
                textAlign: 'center',
                color: '#64748b',
              }}
            >
              Loading hospitals...
            </div>
          ) : hospitals.length === 0 ? (
            <div
              style={{
                padding: '50px',
                textAlign: 'center',
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                borderRadius: '16px',
                color: '#64748b',
              }}
            >
              <Building2
                size={40}
                style={{
                  marginBottom: '12px',
                  opacity: 0.5,
                }}
              />

              <h3
                style={{
                  margin: '0 0 8px',
                  color: '#334155',
                }}
              >
                No hospitals found
              </h3>

              <p style={{ margin: 0 }}>
                Add a hospital to start managing your facilities.
              </p>
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns:
                  'repeat(auto-fit, minmax(320px, 1fr))',
                gap: '20px',
              }}
            >
              {hospitals.map((hospital) => (
                <DashboardHospitalCard
                  key={hospital._id}
                  hospital={hospital}
                  navigate={navigate}
                />
              ))}
            </div>
          )}
        </div>

        {/* Payments & Transactions Section */}
        <div className="card" style={{ marginTop: '2.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
              <div className="stat-icon-wrapper" style={{ width: '40px', height: '40px' }}>
                <CreditCard size={20} />
              </div>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.25rem', color: '#172033' }}>
                  Payments &amp; Transactions
                </h2>
                <p style={{ margin: 0, fontSize: '0.8125rem', color: '#64748b' }}>
                  Collected via MediLink Razorpay account • Hospital-wise records tracked for future settlements
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                className="form-select"
                style={{ width: 'auto', padding: '0.375rem 0.75rem', fontSize: '0.8125rem' }}
                value={txHospitalFilter}
                onChange={(e) => {
                  setTxHospitalFilter(e.target.value);
                  setTxPage(1);
                }}
              >
                <option value="">All My Hospitals</option>
                {hospitals.map((h) => (
                  <option key={h._id} value={h._id}>
                    {h.name}
                  </option>
                ))}
              </select>

              <select
                className="form-select"
                style={{ width: 'auto', padding: '0.375rem 0.75rem', fontSize: '0.8125rem' }}
                value={txStatusFilter}
                onChange={(e) => {
                  setTxStatusFilter(e.target.value);
                  setTxPage(1);
                }}
              >
                <option value="">All Statuses</option>
                <option value="captured">Captured</option>
                <option value="authorized">Authorized</option>
                <option value="pending">Pending</option>
                <option value="failed">Failed</option>
                <option value="refund_pending">Refund Pending</option>
                <option value="refunded">Refunded</option>
              </select>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={fetchTransactions}
                disabled={loadingTx}
              >
                <RefreshCw size={14} className={loadingTx ? 'spin' : ''} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {txSummary && (
            <div className="stats-grid" style={{ marginBottom: '1.25rem' }}>
              <div className="stat-card">
                <div className="stat-info">
                  <span className="stat-value" style={{ fontSize: '1.5rem' }}>
                    {formatINR(txSummary.totalCapturedAmount)}
                  </span>
                  <span className="stat-label">Total Captured ({txSummary.capturedCount} tx)</span>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-info">
                  <span className="stat-value" style={{ fontSize: '1.5rem' }}>
                    {formatINR(txSummary.totalUnsettledAmount)}
                  </span>
                  <span className="stat-label">Tracked Unsettled (Hospital Attribution)</span>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-info">
                  <span className="stat-value" style={{ fontSize: '1.5rem' }}>
                    {formatINR(txSummary.totalRefundedAmount)}
                  </span>
                  <span className="stat-label">Total Refunded</span>
                </div>
              </div>
            </div>
          )}

          {txError ? (
            <div className="alert alert-error" style={{ margin: 0 }}>
              <AlertCircle size={18} style={{ flexShrink: 0 }} />
              <div>{txError}</div>
            </div>
          ) : loadingTx ? (
            <p style={{ color: '#64748b' }}>Loading transactions...</p>
          ) : transactions.length === 0 ? (
            <p style={{ color: '#64748b', margin: 0 }}>No payment transactions match the selected filters.</p>
          ) : (
            <>
              <div className="table-container">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Transaction Ref</th>
                      <th>Hospital</th>
                      <th>Doctor</th>
                      <th>Appointment Date</th>
                      <th>Amount</th>
                      <th>Payment Date</th>
                      <th>Status</th>
                      <th>Booking / Refund</th>
                      <th>Settlement</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transactions.map((tx) => (
                      <tr key={tx.paymentId}>
                        <td>
                          <span className="code-chip" style={{ fontSize: '0.75rem' }}>
                            {tx.razorpayPaymentId || tx.razorpayOrderId || tx.paymentId?.slice(-10)}
                          </span>
                        </td>
                        <td style={{ fontWeight: 600 }}>{tx.hospitalName || tx.hospitalId}</td>
                        <td>{tx.doctorName || tx.doctorId}</td>
                        <td>
                          {tx.appointmentDate ? new Date(tx.appointmentDate).toLocaleString() : '—'}
                        </td>
                        <td style={{ fontWeight: 700 }}>{formatINR(tx.amount)}</td>
                        <td style={{ fontSize: '0.8125rem', color: '#64748b' }}>
                          {tx.paidAt
                            ? new Date(tx.paidAt).toLocaleString()
                            : new Date(tx.createdAt).toLocaleString()}
                        </td>
                        <td>
                          <span
                            className={`badge ${tx.status === 'captured'
                              ? 'status-confirmed'
                              : tx.status === 'failed' || tx.status === 'expired'
                                ? 'status-cancelled'
                                : 'status-pending'
                              }`}
                          >
                            {tx.status}
                          </span>
                        </td>
                        <td>
                          <div>{tx.bookingStatus}</div>
                          {tx.refundStatus && tx.refundStatus !== 'none' && (
                            <div style={{ fontSize: '0.75rem', color: '#1d4ed8' }}>
                              Refund: {tx.refundStatus}
                            </div>
                          )}
                        </td>
                        <td>{tx.settlementStatus}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {txPages > 1 && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.5rem', marginTop: '1rem' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={txPage <= 1}
                    onClick={() => setTxPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </button>
                  <span style={{ fontSize: '0.8125rem', color: '#64748b' }}>
                    Page {txPage} of {txPages}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={txPage >= txPages}
                    onClick={() => setTxPage((p) => Math.min(txPages, p + 1))}
                  >
                    Next
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <AdminReviewModeration auth={{ accessToken, refreshAccessToken }} />
      </main>

      {isAddHospitalOpen && (
        <AddHospitalModal
          isOpen={isAddHospitalOpen}
          onClose={() => setIsAddHospitalOpen(false)}
          onHospitalAdded={handleHospitalAdded}
        />
      )}
    </div>
  );
}
