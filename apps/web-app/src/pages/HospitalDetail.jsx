import React, { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import AddDoctorModal from '../components/AddDoctorModal';
import { authFetch } from '../utils/api';
import { DoctorRatingBadge } from '../components/reviews';
import {
  formatFeeDisplay,
  formatINR,
  getFeeSourceLabel,
  paiseToRupeesInput,
  rupeesToPaise,
} from '../utils/currency';
import {
  ArrowLeft,
  Building2,
  MapPin,
  Users,
  Layers,
  Calendar,
  UserPlus,
  Trash2,
  AlertCircle,
  CheckCircle,
  Stethoscope,
  IndianRupee,
  RotateCcw,
  CreditCard,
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

const HOSPITAL_API_URL = import.meta.env.VITE_HOSPITAL_API_URL || 'http://localhost:5002';
const PAYMENT_API_URL = import.meta.env.VITE_PAYMENT_API_URL || 'http://localhost:5004';

const CHART_COLORS = ['#059669', '#10b981', '#34d399', '#0d9488', '#14b8a6', '#0284c7', '#6366f1'];

export default function HospitalDetail() {
  const { hospitalId } = useParams();
  const navigate = useNavigate();
  const { accessToken, refreshAccessToken } = useAuth();

  const [hospital, setHospital] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionSuccess, setActionSuccess] = useState(null);
  const [actionError, setActionError] = useState(null);

  const [isAddDoctorOpen, setIsAddDoctorOpen] = useState(false);
  const [deletingDoctorId, setDeletingDoctorId] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState(null);

  // Pricing editing state (all inputs in rupees, converted to paise at API boundary)
  const [hospitalFeeInput, setHospitalFeeInput] = useState('2');
  const [savingHospitalFee, setSavingHospitalFee] = useState(false);
  const [categoryFeeInputs, setCategoryFeeInputs] = useState({});
  const [savingCategoryKey, setSavingCategoryKey] = useState(null);
  const [doctorFeeInputs, setDoctorFeeInputs] = useState({});
  const [savingDoctorId, setSavingDoctorId] = useState(null);

  // Hospital-scoped transactions
  const [transactions, setTransactions] = useState([]);
  const [txSummary, setTxSummary] = useState(null);
  const [loadingTx, setLoadingTx] = useState(false);

  const syncPricingInputs = (hosp) => {
    if (!hosp) return;
    setHospitalFeeInput(paiseToRupeesInput(hosp.defaultFee ?? 200));

    const catInputs = {};
    (hosp.categories || []).forEach((cat) => {
      catInputs[cat.name] =
        cat.defaultFee !== null && cat.defaultFee !== undefined
          ? paiseToRupeesInput(cat.defaultFee)
          : '';
    });
    setCategoryFeeInputs(catInputs);

    const docInputs = {};
    (hosp.doctors || []).forEach((doc) => {
      docInputs[doc.doctorId] =
        doc.consultationFee !== null && doc.consultationFee !== undefined
          ? paiseToRupeesInput(doc.consultationFee)
          : '';
    });
    setDoctorFeeInputs(docInputs);
  };

  const fetchHospital = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`${HOSPITAL_API_URL}/api/hospitals/${hospitalId}`);
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || 'Hospital not found');
      }

      setHospital(data.data);
      syncPricingInputs(data.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const fetchHospitalTransactions = useCallback(async () => {
    if (!hospitalId || !accessToken) return;
    try {
      setLoadingTx(true);
      const res = await authFetch(
        `${PAYMENT_API_URL}/api/payments/admin/transactions?hospitalId=${encodeURIComponent(
          hospitalId
        )}&limit=10`,
        { method: 'GET' },
        { accessToken, refreshAccessToken }
      );
      if (!res.ok) return;
      const data = await res.json();
      setTransactions(data.data || []);
      setTxSummary(data.summary || null);
    } catch {
      // non-fatal if payment service is offline
    } finally {
      setLoadingTx(false);
    }
  }, [hospitalId, accessToken, refreshAccessToken]);

  useEffect(() => {
    if (hospitalId) {
      fetchHospital();
      fetchHospitalTransactions();
    }
  }, [hospitalId, fetchHospitalTransactions]);

  // Handle Remove Doctor
  const handleRemoveDoctor = async (doctor) => {
    const confirmMsg = `Are you sure you want to remove ${doctor.name} (${doctor.specialization}) from ${hospital.name}?\n\nThis will remove the doctor from this hospital only. Their MediLink login account will remain active.`;

    if (!window.confirm(confirmMsg)) {
      return;
    }

    setDeletingDoctorId(doctor.doctorId);
    setActionSuccess(null);
    setActionError(null);

    try {
      const res = await authFetch(
        `${HOSPITAL_API_URL}/api/hospitals/${hospital._id}/doctors/${doctor.doctorId}`,
        {
          method: 'DELETE',
        },
        { accessToken, refreshAccessToken }
      );

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || 'Failed to remove doctor');
      }

      setHospital(data.data);
      setActionSuccess(`Successfully removed ${doctor.name} from this hospital.`);
    } catch (err) {
      setActionError(err.message);
    } finally {
      setDeletingDoctorId(null);
    }
  };

  // Callback when doctor is added from modal
  const handleDoctorAdded = (updatedHospital) => {
    setHospital(updatedHospital);
    syncPricingInputs(updatedHospital);
    setActionSuccess('Doctor was successfully added and linked to this hospital.');
  };

  // Update Hospital Default Consultation Fee
  const handleSaveHospitalFee = async (e) => {
    e.preventDefault();
    setActionSuccess(null);
    setActionError(null);

    const parsed = rupeesToPaise(hospitalFeeInput);
    if (!parsed.valid) {
      setActionError(parsed.message);
      return;
    }

    try {
      setSavingHospitalFee(true);
      const res = await authFetch(
        `${HOSPITAL_API_URL}/api/hospitals/${hospital._id}/pricing`,
        {
          method: 'PATCH',
          body: JSON.stringify({ defaultFee: parsed.paise }),
        },
        { accessToken, refreshAccessToken }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Failed to update hospital default fee.');
      }
      setHospital(data.data);
      syncPricingInputs(data.data);
      setActionSuccess(
        `Hospital default consultation fee updated to ${formatINR(parsed.paise)}.`
      );
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSavingHospitalFee(false);
    }
  };

  // Update or Reset Category Consultation Fee
  const handleSaveCategoryFee = async (categoryName, resetToDefault = false) => {
    setActionSuccess(null);
    setActionError(null);

    let payloadFee = null;
    if (!resetToDefault) {
      const parsed = rupeesToPaise(categoryFeeInputs[categoryName] ?? '');
      if (!parsed.valid) {
        setActionError(`${categoryName}: ${parsed.message}`);
        return;
      }
      payloadFee = parsed.paise;
    }

    try {
      setSavingCategoryKey(categoryName);
      const res = await authFetch(
        `${HOSPITAL_API_URL}/api/hospitals/${hospital._id}/categories/${encodeURIComponent(
          categoryName
        )}/pricing`,
        {
          method: 'PATCH',
          body: JSON.stringify({ defaultFee: payloadFee }),
        },
        { accessToken, refreshAccessToken }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Failed to update category fee.');
      }
      setHospital(data.data);
      syncPricingInputs(data.data);
      setActionSuccess(
        resetToDefault
          ? `${categoryName} reset to inherit hospital default.`
          : `${categoryName} fee updated to ${formatINR(payloadFee)}.`
      );
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSavingCategoryKey(null);
    }
  };

  // Update or Reset Doctor Consultation Fee
  const handleSaveDoctorFee = async (doctor, resetToDefault = false) => {
    setActionSuccess(null);
    setActionError(null);

    let payloadFee = null;
    if (!resetToDefault) {
      const parsed = rupeesToPaise(doctorFeeInputs[doctor.doctorId] ?? '');
      if (!parsed.valid) {
        setActionError(`${doctor.name}: ${parsed.message}`);
        return;
      }
      payloadFee = parsed.paise;
    }

    const categoryName = doctor.specialization || 'General Medicine';

    try {
      setSavingDoctorId(doctor.doctorId);
      const res = await authFetch(
        `${HOSPITAL_API_URL}/api/hospitals/${hospital._id}/categories/${encodeURIComponent(
          categoryName
        )}/doctors/${encodeURIComponent(doctor.doctorId)}/pricing`,
        {
          method: 'PATCH',
          body: JSON.stringify({ consultationFee: payloadFee }),
        },
        { accessToken, refreshAccessToken }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Failed to update doctor fee.');
      }
      setHospital(data.data);
      syncPricingInputs(data.data);
      setActionSuccess(
        resetToDefault
          ? `${doctor.name} reset to inherit category/hospital fee.`
          : `${doctor.name} consultation fee updated to ${formatINR(payloadFee)}.`
      );
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSavingDoctorId(null);
    }
  };

  // Hospital-Scoped Analytics
  const doctors = hospital?.doctors || [];
  const doctorCount = doctors.length;
  const departmentsCount = hospital?.departments?.length || 0;

  // Department distribution within this hospital
  const specMap = {};
  doctors.forEach((d) => {
    const spec = d.specialization || 'General Medicine';
    specMap[spec] = (specMap[spec] || 0) + 1;
  });

  const chartData = Object.entries(specMap).map(([name, count]) => ({
    name,
    doctors: count,
  }));

  if (loading) {
    return (
      <div className="app-layout">
        <Navbar />
        <main className="main-content">
          <div className="card" style={{ textAlign: 'center', padding: '3rem', color: 'var(--slate-500)' }}>
            Loading hospital details...
          </div>
        </main>
      </div>
    );
  }

  if (error || !hospital) {
    return (
      <div className="app-layout">
        <Navbar />
        <main className="main-content">
          <div className="alert alert-error">
            <AlertCircle size={20} style={{ flexShrink: 0 }} />
            <div>
              <strong>Error:</strong> {error || 'Hospital could not be loaded.'}
            </div>
          </div>
          <Link to="/admin" className="btn btn-secondary">
            <ArrowLeft size={16} />
            <span>Back to Dashboard</span>
          </Link>
        </main>
      </div>
    );
  }

  return (
    <div className="app-layout">
      <Navbar />

      <main className="main-content">
        {/* Back Link */}
        <div style={{ marginBottom: '1.25rem' }}>
          <Link
            to="/admin"
            className="btn btn-secondary btn-sm"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem' }}
          >
            <ArrowLeft size={16} />
            <span>Back to Hospitals</span>
          </Link>
        </div>

        {/* Action Banners */}
        {actionSuccess && (
          <div className="alert alert-success">
            <CheckCircle size={18} style={{ flexShrink: 0 }} />
            <div>{actionSuccess}</div>
          </div>
        )}

        {actionError && (
          <div className="alert alert-error">
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <div>{actionError}</div>
          </div>
        )}

        {/* Hospital Header Summary Card */}
        <div className="card" style={{ marginBottom: '1.75rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', marginBottom: '0.375rem' }}>
                <div className="stat-icon-wrapper" style={{ width: '38px', height: '38px' }}>
                  <Building2 size={20} />
                </div>
                <h1 className="page-title" style={{ fontSize: '1.625rem', margin: 0 }}>
                  {hospital.name}
                </h1>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--slate-500)', fontSize: '0.9375rem', marginTop: '0.5rem' }}>
                <MapPin size={16} style={{ flexShrink: 0 }} />
                <span>{hospital.address || 'Address not specified'}</span>
              </div>
            </div>

            <button
              onClick={() => {
                setActionSuccess(null);
                setActionError(null);
                setIsAddDoctorOpen(true);
              }}
              className="btn btn-primary"
            >
              <UserPlus size={18} />
              <span>Add Doctor</span>
            </button>
          </div>

          <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid var(--slate-100)' }}>
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--slate-500)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.5rem' }}>
              Facility Departments
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem' }}>
              {hospital.departments && hospital.departments.length > 0 ? (
                hospital.departments.map((dept) => (
                  <span key={dept} className="badge department">
                    {dept}
                  </span>
                ))
              ) : (
                <span style={{ color: 'var(--slate-400)', fontSize: '0.875rem' }}>None listed</span>
              )}
            </div>
          </div>
        </div>

        {/* Hospital-Scoped Stats */}
        <div className="stats-grid">
          <div className="stat-card">
            <div className="stat-info">
              <span className="stat-value">{doctorCount}</span>
              <span className="stat-label">Assigned Doctors</span>
            </div>
            <div className="stat-icon-wrapper">
              <Users size={24} />
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-info">
              <span className="stat-value">{departmentsCount}</span>
              <span className="stat-label">Available Departments</span>
            </div>
            <div className="stat-icon-wrapper" style={{ backgroundColor: 'var(--warning-50)', color: 'var(--warning-700)' }}>
              <Layers size={24} />
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-info">
              <span className="stat-value" style={{ fontSize: '1.25rem', color: 'var(--primary-700)' }}>Active</span>
              <span className="stat-label">Facility Operational Status</span>
            </div>
            <div className="stat-icon-wrapper" style={{ backgroundColor: 'var(--primary-50)', color: 'var(--primary-700)' }}>
              <Stethoscope size={24} />
            </div>
          </div>
        </div>

        {/* Hospital-Scoped Analytics */}
        <div className="analytics-grid">
          {/* Department Breakdown */}
          <div className="chart-card">
            <div className="chart-card-header">
              <h3 className="chart-card-title">Specialization Breakdown</h3>
              <p className="chart-card-subtitle">
                Doctor distribution for {hospital.name}
              </p>
            </div>

            <div className="chart-wrapper">
              {chartData.length === 0 ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--slate-400)', fontSize: '0.875rem' }}>
                  No doctors currently assigned to this facility.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: '#64748b', fontSize: 11 }}
                      interval={0}
                      angle={-15}
                      textAnchor="end"
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: '#64748b', fontSize: 12 }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        borderColor: '#e2e8f0',
                        borderRadius: '8px',
                        boxShadow: '0 4px 6px rgba(0,0,0,0.08)',
                      }}
                      formatter={(value) => [`${value} doctor(s)`, 'Staff Count']}
                    />
                    <Bar dataKey="doctors" radius={[6, 6, 0, 0]}>
                      {chartData.map((entry, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={CHART_COLORS[index % CHART_COLORS.length]}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          {/* Appointment Placeholder */}
          <div className="chart-card">
            <div className="chart-card-header">
              <h3 className="chart-card-title">Hospital Bookings & Visits</h3>
              <p className="chart-card-subtitle">Appointment activity for this facility</p>
            </div>

            <div className="placeholder-box">
              <div className="placeholder-icon">
                <Calendar size={24} />
              </div>
              <div className="placeholder-title">No Booking Records Found</div>
              <p className="placeholder-text">
                Appointment analytics will appear here once bookings exist for {hospital.name}.
              </p>
            </div>
          </div>
        </div>

        {/* Consultation Pricing Hierarchy Management */}
        <div className="card" style={{ marginBottom: '2rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem', paddingBottom: '1rem', borderBottom: '1px solid var(--slate-200)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
              <div className="stat-icon-wrapper" style={{ width: '38px', height: '38px' }}>
                <IndianRupee size={20} />
              </div>
              <div>
                <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--slate-900)', margin: 0 }}>
                  Consultation Pricing Hierarchy
                </h2>
                <p style={{ fontSize: '0.8125rem', color: 'var(--slate-500)', margin: 0 }}>
                  Doctor override &gt; Category override &gt; Hospital default (stored as integer paise)
                </p>
              </div>
            </div>

            <form
              onSubmit={handleSaveHospitalFee}
              style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}
            >
              <span className="badge active" style={{ textTransform: 'none' }}>
                Hospital default: {formatFeeDisplay(hospital.defaultFee ?? 200)}
              </span>
              <input
                type="number"
                step="0.01"
                min="0"
                className="form-input"
                style={{ width: '110px', padding: '0.375rem 0.625rem', fontSize: '0.875rem' }}
                value={hospitalFeeInput}
                onChange={(e) => setHospitalFeeInput(e.target.value)}
                aria-label="Hospital default fee in rupees"
              />
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={savingHospitalFee}
              >
                {savingHospitalFee ? 'Saving...' : 'Save Default (₹)'}
              </button>
            </form>
          </div>

          <h3 style={{ fontSize: '0.9375rem', fontWeight: 700, color: 'var(--slate-800)', marginBottom: '0.75rem' }}>
            Category Fee Overrides
          </h3>
          <div className="table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Category / Department</th>
                  <th>Effective Fee</th>
                  <th>Fee Source</th>
                  <th>Custom Override (₹)</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {(hospital.categories || []).map((cat) => {
                  const isCustom = cat.defaultFee !== null && cat.defaultFee !== undefined;
                  const isBusy = savingCategoryKey === cat.name;
                  return (
                    <tr key={cat.name}>
                      <td style={{ fontWeight: 600, color: 'var(--slate-900)' }}>{cat.name}</td>
                      <td style={{ fontWeight: 700, color: 'var(--primary-700)' }}>
                        {formatFeeDisplay(cat.effectiveFee)}
                      </td>
                      <td>
                        <span
                          className={`badge ${isCustom ? 'status-confirmed' : 'department'}`}
                          style={{ textTransform: 'none' }}
                        >
                          {getFeeSourceLabel('category', cat.feeSource)}
                        </span>
                      </td>
                      <td>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          className="form-input"
                          style={{ width: '120px', padding: '0.35rem 0.6rem', fontSize: '0.8125rem' }}
                          placeholder="Inherit"
                          value={categoryFeeInputs[cat.name] ?? ''}
                          onChange={(e) =>
                            setCategoryFeeInputs((prev) => ({
                              ...prev,
                              [cat.name]: e.target.value,
                            }))
                          }
                        />
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: '0.4rem' }}>
                          <button
                            type="button"
                            className="btn btn-outline-primary btn-sm"
                            disabled={isBusy}
                            onClick={() => handleSaveCategoryFee(cat.name, false)}
                          >
                            {isBusy ? 'Saving...' : 'Save'}
                          </button>
                          {isCustom && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={isBusy}
                              onClick={() => handleSaveCategoryFee(cat.name, true)}
                              title="Reset to inherit hospital default"
                            >
                              <RotateCcw size={13} />
                              <span>Reset</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Doctor Management Section */}
        <div style={{ marginTop: '2.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--slate-900)' }}>
                Medical Staff & Doctors ({doctors.length})
              </h2>
              <p style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>
                Registered doctors associated with {hospital.name}
              </p>
            </div>

            <button
              onClick={() => {
                setActionSuccess(null);
                setActionError(null);
                setIsAddDoctorOpen(true);
              }}
              className="btn btn-outline-primary btn-sm"
            >
              <UserPlus size={16} />
              <span>Add Doctor</span>
            </button>
          </div>

          {doctors.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', padding: '3rem' }}>
              <Users size={40} style={{ color: 'var(--slate-400)', margin: '0 auto 1rem' }} />
              <h3 style={{ fontSize: '1.125rem', fontWeight: 700, color: 'var(--slate-700)', marginBottom: '0.5rem' }}>
                No Doctors Assigned
              </h3>
              <p style={{ color: 'var(--slate-500)', fontSize: '0.875rem', maxWidth: '400px', margin: '0 auto 1.5rem' }}>
                Assign medical personnel to this hospital to enable patient appointment bookings.
              </p>
              <button
                onClick={() => setIsAddDoctorOpen(true)}
                className="btn btn-primary btn-sm"
              >
                <UserPlus size={16} />
                <span>Add First Doctor</span>
              </button>
            </div>
          ) : selectedCategory === null ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '1rem' }}>
              {Array.from(
                new Set([...(hospital.departments || []), ...Object.keys(specMap)])
              )
                .filter((dept) => (specMap[dept] || 0) > 0)
                .map((dept) => {
                  const count = specMap[dept];
                  const catObj = (hospital.categories || []).find(
                    (c) => c.name?.toLowerCase() === dept.toLowerCase()
                  );
                  const catEffectiveFee = catObj ? catObj.effectiveFee : (hospital.defaultFee ?? 200);
                  return (
                    <div
                      key={dept}
                      className="card card-clickable"
                      onClick={() => setSelectedCategory(dept)}
                      style={{ textAlign: 'center', padding: '1.5rem 1rem' }}
                    >
                      <Stethoscope size={26} style={{ color: 'var(--primary-600)', margin: '0 auto 0.625rem' }} />
                      <div style={{ fontWeight: 700, color: 'var(--slate-900)' }}>{dept}</div>
                      <div style={{ fontSize: '0.8125rem', color: 'var(--slate-500)', marginTop: '0.25rem' }}>
                        {count} doctor{count !== 1 ? 's' : ''}
                      </div>
                      <div style={{ marginTop: '0.5rem' }}>
                        <span className="badge doctor" style={{ fontSize: '0.75rem', textTransform: 'none' }}>
                          {formatFeeDisplay(catEffectiveFee)}
                        </span>
                      </div>
                    </div>
                  );
                })}
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setSelectedCategory(null)}
                className="btn btn-secondary btn-sm"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', marginBottom: '1rem' }}
              >
                <ArrowLeft size={16} />
                <span>Back to Categories</span>
              </button>

              <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--slate-800)', marginBottom: '1rem' }}>
                {selectedCategory} — Doctors
              </h3>

              {doctors.filter((d) => (d.specialization || 'General Medicine') === selectedCategory).length === 0 ? (
                <div className="placeholder-box" style={{ minHeight: '140px' }}>
                  <div className="placeholder-icon">
                    <Stethoscope size={24} />
                  </div>
                  <div className="placeholder-title">No Doctors Assigned</div>
                  <p className="placeholder-text">
                    No doctors currently assigned to {selectedCategory}.
                  </p>
                </div>
              ) : (
                <div className="table-container">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Doctor Name</th>
                        <th>Specialization</th>
                        <th>Effective Fee</th>
                        <th>Custom Fee (₹)</th>
                        <th>Doctor Account ID</th>
                        <th style={{ textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {doctors
                        .filter((d) => (d.specialization || 'General Medicine') === selectedCategory)
                        .map((doctor) => {
                          const hasCustomFee =
                            doctor.consultationFee !== null && doctor.consultationFee !== undefined;
                          const isSavingDoc = savingDoctorId === doctor.doctorId;
                          return (
                            <tr key={doctor.doctorId}>
                              <td style={{ fontWeight: 600, color: 'var(--slate-900)' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                  <div style={{
                                    width: '32px',
                                    height: '32px',
                                    borderRadius: '50%',
                                    backgroundColor: 'var(--primary-100)',
                                    color: 'var(--primary-800)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    fontSize: '0.8125rem',
                                    fontWeight: 700,
                                  }}>
                                    {doctor.name ? doctor.name.charAt(0) : 'D'}
                                  </div>
                                  <div>
                                    <div>{doctor.name}</div>
                                    <DoctorRatingBadge ratingSummary={doctor.ratingSummary} size={12} />
                                  </div>
                                </div>
                              </td>
                              <td>
                                <span className="badge doctor" style={{ textTransform: 'none', fontWeight: 600 }}>
                                  {doctor.specialization}
                                </span>
                              </td>
                              <td>
                                <div style={{ fontWeight: 700, color: 'var(--primary-700)' }}>
                                  {formatFeeDisplay(doctor.effectiveFee ?? hospital.defaultFee ?? 200)}
                                </div>
                                <div style={{ fontSize: '0.75rem', color: 'var(--slate-500)' }}>
                                  {getFeeSourceLabel('doctor', doctor.feeSource)}
                                </div>
                              </td>
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    className="form-input"
                                    style={{ width: '100px', padding: '0.3rem 0.5rem', fontSize: '0.8125rem' }}
                                    placeholder="Inherit"
                                    value={doctorFeeInputs[doctor.doctorId] ?? ''}
                                    onChange={(e) =>
                                      setDoctorFeeInputs((prev) => ({
                                        ...prev,
                                        [doctor.doctorId]: e.target.value,
                                      }))
                                    }
                                  />
                                  <button
                                    type="button"
                                    className="btn btn-outline-primary btn-sm"
                                    disabled={isSavingDoc}
                                    onClick={() => handleSaveDoctorFee(doctor, false)}
                                  >
                                    {isSavingDoc ? '...' : 'Save'}
                                  </button>
                                  {hasCustomFee && (
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      disabled={isSavingDoc}
                                      onClick={() => handleSaveDoctorFee(doctor, true)}
                                      title="Reset to inherit category/hospital fee"
                                    >
                                      <RotateCcw size={13} />
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td>
                                <span className="code-chip">{doctor.doctorId}</span>
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <button
                                  onClick={() => handleRemoveDoctor(doctor)}
                                  className="btn btn-danger btn-sm"
                                  disabled={deletingDoctorId === doctor.doctorId}
                                  title="Remove doctor from hospital"
                                >
                                  <Trash2 size={14} />
                                  <span>
                                    {deletingDoctorId === doctor.doctorId ? 'Removing...' : 'Remove'}
                                  </span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>

        {/* Hospital Payment Transactions Section */}
        <div className="card" style={{ marginTop: '2.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', marginBottom: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
              <div className="stat-icon-wrapper" style={{ width: '38px', height: '38px' }}>
                <CreditCard size={20} />
              </div>
              <div>
                <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--slate-900)', margin: 0 }}>
                  Facility Payment Transactions
                </h2>
                <p style={{ fontSize: '0.8125rem', color: 'var(--slate-500)', margin: 0 }}>
                  Collected into MediLink Razorpay account (tracked per hospital for future settlements)
                </p>
              </div>
            </div>
            {txSummary && (
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span className="badge status-confirmed" style={{ textTransform: 'none' }}>
                  Captured: {formatINR(txSummary.totalCapturedAmount)}
                </span>
                <span className="badge status-pending" style={{ textTransform: 'none' }}>
                  Unsettled: {formatINR(txSummary.totalUnsettledAmount)}
                </span>
              </div>
            )}
          </div>

          {loadingTx ? (
            <p style={{ color: 'var(--slate-500)' }}>Loading transactions...</p>
          ) : transactions.length === 0 ? (
            <p style={{ color: 'var(--slate-500)', margin: 0 }}>
              No payment transactions recorded for {hospital.name} yet.
            </p>
          ) : (
            <div className="table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Doctor</th>
                    <th>Appointment Date</th>
                    <th>Amount</th>
                    <th>Payment</th>
                    <th>Booking</th>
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
                      <td>{tx.doctorName || tx.doctorId}</td>
                      <td>
                        {tx.appointmentDate ? new Date(tx.appointmentDate).toLocaleString() : '—'}
                      </td>
                      <td style={{ fontWeight: 700 }}>{formatINR(tx.amount)}</td>
                      <td>
                        <span className={`badge ${tx.status === 'captured' ? 'status-confirmed' : tx.status === 'failed' ? 'status-cancelled' : 'status-pending'}`}>
                          {tx.status}
                        </span>
                      </td>
                      <td>{tx.bookingStatus}</td>
                      <td>{tx.settlementStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>

      {/* Add Doctor Modal */}
      <AddDoctorModal
        isOpen={isAddDoctorOpen}
        onClose={() => setIsAddDoctorOpen(false)}
        hospital={hospital}
        onDoctorAdded={handleDoctorAdded}
      />
    </div>
  );
}
