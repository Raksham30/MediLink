import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import AddHospitalModal from '../components/AddHospitalModal';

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
} from 'recharts';

const HOSPITAL_API_URL =
  import.meta.env.VITE_HOSPITAL_API_URL || 'http://localhost:5002';

const CHART_COLORS = [
  '#059669',
  '#10b981',
  '#34d399',
  '#0d9488',
  '#14b8a6',
  '#0284c7',
  '#6366f1',
];

function DashboardHospitalCard({ hospital, onDoctorAdded, navigate }) {
  const [doctorId, setDoctorId] = useState('');
  const [name, setName] = useState('');
  const [specialization, setSpecialization] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [is409, setIs409] = useState(false);
  const [success, setSuccess] = useState(null);

  const handleAddDoctor = async (e) => {
    e.preventDefault();
    setError(null);
    setIs409(false);
    setSuccess(null);

    if (!doctorId.trim() || !name.trim()) {
      setError('Doctor ID and Doctor Name are required');
      return;
    }

    setSubmitting(true);

    try {
      const payload = {
        doctorId: doctorId.trim(),
        name: name.trim(),
      };
      if (specialization.trim()) {
        payload.specialization = specialization.trim();
      }

      const res = await fetch(`${HOSPITAL_API_URL}/api/hospitals/${hospital._id}/doctors`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        if (res.status === 409) {
          setIs409(true);
          throw new Error(data.message || 'Doctor is already assigned to this hospital');
        }
        throw new Error(data.message || 'Failed to add doctor');
      }

      setSuccess(data.message || 'Doctor successfully added');
      setDoctorId('');
      setName('');
      setSpecialization('');
      if (onDoctorAdded) await onDoctorAdded();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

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
            display: 'flex',
            gap: '12px',
            marginTop: '22px',
          }}
        >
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
        </div>

        {/* Assigned Doctors List */}
        {hospital.doctors && hospital.doctors.length > 0 && (
          <div style={{ marginTop: '1rem', padding: '0.75rem', background: '#f8fafc', borderRadius: '8px' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
              Assigned Doctors:
            </span>
            <ul style={{ margin: '0.5rem 0 0 0', paddingLeft: '1.25rem', fontSize: '0.85rem', color: '#334155' }}>
              {hospital.doctors.map((doc) => (
                <li key={doc.doctorId} style={{ marginBottom: '0.2rem' }}>
                  <strong>{doc.name}</strong> — <span style={{ color: '#059669' }}>{doc.specialization}</span> (ID: <code>{doc.doctorId}</code>)
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Add Doctor Quick Form */}
        <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid #f1f5f9' }}>
          <h4 style={{ margin: '0 0 0.5rem 0', color: '#334155', fontSize: '0.875rem' }}>+ Add Doctor to {hospital.name}</h4>

          {error && (
            <div
              className="error-banner"
              style={{
                marginBottom: '0.5rem',
                fontSize: '0.8rem',
                backgroundColor: is409 ? '#fffbeb' : undefined,
                borderColor: is409 ? '#fde68a' : undefined,
                color: is409 ? '#b45309' : undefined,
              }}
            >
              {is409 ? `Already Assigned: ${error}` : error}
            </div>
          )}

          {success && (
            <div style={{ backgroundColor: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', padding: '0.4rem 0.6rem', borderRadius: '6px', marginBottom: '0.5rem', fontSize: '0.8rem' }}>
              {success}
            </div>
          )}

          <form onSubmit={handleAddDoctor} style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input
                type="text"
                required
                value={doctorId}
                onChange={(e) => setDoctorId(e.target.value)}
                placeholder="Doctor ID (e.g. doc1)"
                style={{ flex: 1, padding: '0.4rem 0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
              />
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Doctor Name"
                style={{ flex: 1, padding: '0.4rem 0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
              />
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input
                type="text"
                value={specialization}
                onChange={(e) => setSpecialization(e.target.value)}
                placeholder="Specialization (optional)"
                style={{ flex: 1, padding: '0.4rem 0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
              />
              <button
                type="submit"
                disabled={submitting}
                style={{
                  padding: '0.4rem 0.8rem',
                  backgroundColor: submitting ? '#94a3b8' : '#059669',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  fontWeight: 600,
                  fontSize: '0.8rem',
                  cursor: submitting ? 'not-allowed' : 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {submitting ? 'Adding...' : 'Add Doctor'}
              </button>
            </div>
          </form>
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
  const { user, accessToken } = useAuth();
  const navigate = useNavigate();

  const [hospitals, setHospitals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isAddHospitalOpen, setIsAddHospitalOpen] = useState(false);

  const fetchHospitals = async () => {
    try {
      setLoading(true);
      setError(null);

      if (!user?.id) {
        throw new Error('Admin user information is missing.');
      }

      if (!accessToken) {
        throw new Error('Authentication token is missing. Please sign in again.');
      }

      const url = `${HOSPITAL_API_URL}/api/hospitals/by-admin/${user.id}`;

      console.log('🏥 Fetching hospitals from:', url);
      console.log('👤 Admin ID:', user.id);
      console.log('🔐 Access token available:', !!accessToken);

      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        credentials: 'include',
      });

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
  };

  useEffect(() => {
    if (user?.id && accessToken) {
      fetchHospitals();
    }
  }, [user?.id, accessToken]);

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
            <div className="chart-card-header">
              <h3 className="chart-card-title">
                Appointments & Booking Analytics
              </h3>

              <p className="chart-card-subtitle">
                Cross-facility appointment metrics
              </p>
            </div>

            <div
              style={{
                height: '100%',
                minHeight: '300px',
                padding: '20px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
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
                  padding: '30px',
                  background: '#f8fafc',
                }}
              >
                <div
                  style={{
                    width: '58px',
                    height: '58px',
                    borderRadius: '50%',
                    background: '#e2e8f0',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: '18px',
                  }}
                >
                  <Calendar
                    size={26}
                    color="#64748b"
                  />
                </div>

                <h3
                  style={{
                    margin: '0 0 10px',
                    color: '#334155',
                  }}
                >
                  No Booking Data Available
                </h3>

                <p
                  style={{
                    margin: 0,
                    maxWidth: '400px',
                    color: '#64748b',
                    lineHeight: 1.6,
                  }}
                >
                  Appointment analytics will appear here once
                  patient bookings exist in the platform.
                </p>
              </div>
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
                  onDoctorAdded={fetchHospitals}
                  navigate={navigate}
                />
              ))}
            </div>
          )}
        </div>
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
