import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Building2, MapPin, Search } from 'lucide-react';
import { useLocation } from '../context/LocationContext';
import { discoverHospitalsApi, getDiscoveryDefaultLimit } from '../utils/locationsApi';
import HospitalDiscoveryCard from './HospitalDiscoveryCard';

const QUICK_FILTERS = ['All', 'General Medicine', 'Cardiology', 'Pediatrics', '< 5 km'];
const INITIAL_HOSPITALS_LIMIT = 6;

export default function HospitalDiscoverySection({ onSelectHospital, selectingHospitalId = null }) {
  let locContext = null;
  try {
    locContext = useLocation();
  } catch {
    locContext = null;
  }

  const location = locContext?.location || { mode: 'UNSELECTED' };
  const openLocationModal = locContext?.openLocationModal || (() => {});
  const selectState = locContext?.selectState || (() => {});

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [hospitals, setHospitals] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: getDiscoveryDefaultLimit(),
    total: 0,
    hasMore: false,
  });
  const [resolvedMode, setResolvedMode] = useState('general');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [activeFilter, setActiveFilter] = useState('All');
  const [showAllHospitals, setShowAllHospitals] = useState(false);

  const requestIdRef = useRef(0);
  const abortRef = useRef(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchPage = useCallback(
    async ({ pageToLoad = 1, append = false } = {}) => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;
      const myReqId = ++requestIdRef.current;

      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setHospitals([]);
      }
      setError('');

      try {
        const params = {
          page: pageToLoad,
          limit: getDiscoveryDefaultLimit(),
          search: debouncedSearch,
        };

        if (location.mode === 'GPS' && typeof location.latitude === 'number' && typeof location.longitude === 'number') {
          params.lat = location.latitude;
          params.lng = location.longitude;
        } else if (location.mode === 'CITY' && (location.cityId || location.city)) {
          params.city = location.cityId || location.city;
          if (location.stateCode || location.state) {
            params.state = location.stateCode || location.state;
          }
        } else if (location.mode === 'STATE' && (location.stateCode || location.state)) {
          params.state = location.stateCode || location.state;
        }

        const data = await discoverHospitalsApi(params, { signal: controller.signal });
        if (myReqId !== requestIdRef.current) return;

        const incoming = data?.hospitals || [];
        setResolvedMode(data?.location?.mode || 'general');
        setPagination(data?.pagination || { page: pageToLoad, limit: getDiscoveryDefaultLimit(), total: incoming.length, hasMore: false });

        if (append) {
          setHospitals((prev) => {
            const seen = new Set(prev.map((h) => h.id));
            const uniqueNew = incoming.filter((h) => !seen.has(h.id));
            return [...prev, ...uniqueNew];
          });
        } else {
          setHospitals(incoming);
        }
      } catch (err) {
        if (err.name === 'AbortError' || myReqId !== requestIdRef.current) return;
        setError(err.message || 'Could not load hospitals.');
      } finally {
        if (myReqId === requestIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [location.mode, location.latitude, location.longitude, location.cityId, location.city, location.stateCode, location.state, debouncedSearch]
  );

  useEffect(() => {
    fetchPage({ pageToLoad: 1, append: false });
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, [fetchPage]);

  const locationHeading =
    location.mode === 'GPS'
      ? 'Hospitals near you'
      : location.mode === 'CITY' && location.city
      ? `Hospitals in ${location.city}`
      : location.mode === 'STATE' && location.state
      ? `Hospitals in ${location.state}`
      : 'All Available Hospitals';

  return (
    <div>
      <style>{`
        .medilink-discovery-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 1.25rem;
        }
        @media (max-width: 1024px) {
          .medilink-discovery-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }
        @media (max-width: 640px) {
          .medilink-discovery-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>

      {/* Heading + Subtitle */}
      <div style={{ marginBottom: '1rem' }}>
        <h2 style={{ margin: '0 0 4px', fontSize: '1.35rem', fontWeight: 800, color: '#0f172a' }}>
          Find the right care, near you.
        </h2>
        <p style={{ margin: 0, fontSize: '0.88rem', color: '#64748b' }}>
          Select a hospital to browse specialties, doctors, and available consultation slots.
        </p>
      </div>

      {/* Location Header + Search Bar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
          marginBottom: '1.25rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 700, fontSize: '1.05rem', color: '#0f172a' }}>
            {locationHeading}
          </span>
          {!loading && (
            <span
              style={{
                fontSize: '0.78rem',
                fontWeight: 700,
                padding: '3px 10px',
                borderRadius: '999px',
                background: '#f0fdfa',
                color: '#0f766e',
              }}
            >
              {pagination.total} {pagination.total === 1 ? 'hospital' : 'hospitals'}
            </span>
          )}
          <button
            type="button"
            onClick={openLocationModal}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              background: 'none',
              border: 'none',
              padding: 0,
              color: '#0d9488',
              fontSize: '0.84rem',
              fontWeight: 700,
              cursor: 'pointer',
              textDecoration: 'underline',
            }}
          >
            <MapPin size={14} aria-hidden="true" />
            <span>Change location</span>
          </button>
        </div>

        <div style={{ position: 'relative', minWidth: '240px', flex: '0 1 320px' }}>
          <Search
            size={16}
            style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#64748b' }}
          />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
              setShowAllHospitals(false);
            }}
            placeholder="Search by hospital name or locality"
            aria-label="Search hospitals by name or locality"
            style={{
              width: '100%',
              padding: '9px 12px 9px 36px',
              borderRadius: '10px',
              border: '1px solid #cbd5e1',
              fontSize: '0.88rem',
              boxSizing: 'border-box',
            }}
          />
        </div>
      </div>

      {/* Quick Filter Pills */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'wrap',
          marginBottom: '1.125rem',
        }}
        role="group"
        aria-label="Quick hospital filters"
      >
        {QUICK_FILTERS.map((pill) => {
          const isActive = activeFilter === pill;
          return (
            <button
              key={pill}
              type="button"
              onClick={() => {
                setActiveFilter(pill);
                setShowAllHospitals(false);
              }}
              style={{
                padding: '6px 14px',
                borderRadius: '999px',
                border: isActive ? '1px solid #0d9488' : '1px solid #e2e8f0',
                background: isActive ? '#ecfdf5' : '#ffffff',
                color: isActive ? '#047857' : '#475569',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              {pill}
            </button>
          );
        })}
      </div>

      {/* Loading Skeletons */}
      {loading && (
        <div className="medilink-discovery-grid" aria-busy="true" aria-label="Loading hospitals">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <div
              key={idx}
              style={{
                height: '280px',
                borderRadius: '16px',
                border: '1px solid #e2e8f0',
                background: 'linear-gradient(90deg, #f8fafc 25%, #f1f5f9 50%, #f8fafc 75%)',
              }}
            />
          ))}
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div className="alert alert-error" style={{ margin: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => fetchPage({ pageToLoad: 1, append: false })}
          >
            Retry
          </button>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && hospitals.length === 0 && (
        <div className="placeholder-box" style={{ minHeight: '200px', padding: '24px' }}>
          <div className="placeholder-icon">
            <Building2 size={26} />
          </div>
          <div className="placeholder-title">
            {location.mode === 'CITY'
              ? 'No hospitals are currently available in this city.'
              : 'No matching hospitals found.'}
          </div>
          <p className="placeholder-text" style={{ marginBottom: '14px' }}>
            {location.mode === 'CITY' && location.state
              ? `Try searching another city or viewing hospitals across ${location.state}.`
              : 'Try changing your location or clearing your search query.'}
          </p>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={openLocationModal}
              style={{
                padding: '9px 16px',
                borderRadius: '10px',
                border: 'none',
                background: '#0d9488',
                color: '#ffffff',
                fontWeight: 700,
                fontSize: '0.86rem',
                cursor: 'pointer',
              }}
            >
              Change Location
            </button>
            {location.mode === 'CITY' && (location.stateCode || location.state) && (
              <button
                type="button"
                onClick={() =>
                  selectState({
                    stateCode: location.stateCode,
                    state: location.state,
                  })
                }
                style={{
                  padding: '9px 16px',
                  borderRadius: '10px',
                  border: '1px solid #0d9488',
                  background: '#ffffff',
                  color: '#0f766e',
                  fontWeight: 700,
                  fontSize: '0.86rem',
                  cursor: 'pointer',
                }}
              >
                View Hospitals in This State
              </button>
            )}
          </div>
        </div>
      )}

      {/* Hospital Grid */}
      {!loading && !error && hospitals.length > 0 && (() => {
        const filteredHospitals = hospitals.filter((hospital) => {
          if (activeFilter === 'All') return true;
          if (activeFilter === '< 5 km') {
            return typeof hospital.distanceMeters === 'number' && hospital.distanceMeters <= 5000;
          }
          const specs = Array.isArray(hospital.specializations) ? hospital.specializations : [];
          return specs.some((s) => String(s).toLowerCase() === activeFilter.toLowerCase());
        });

        if (filteredHospitals.length === 0) {
          return (
            <div className="placeholder-box" style={{ minHeight: '160px', padding: '24px' }}>
              <div className="placeholder-title">No hospitals match &ldquo;{activeFilter}&rdquo;</div>
              <p className="placeholder-text" style={{ marginBottom: '12px' }}>
                Try another filter pill or clear the filter to view all available hospitals.
              </p>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setActiveFilter('All')}
              >
                Show All Hospitals
              </button>
            </div>
          );
        }

        const visibleHospitals = showAllHospitals
          ? filteredHospitals
          : filteredHospitals.slice(0, INITIAL_HOSPITALS_LIMIT);
        const totalDisplayCount =
          activeFilter === 'All' ? Math.max(pagination.total || 0, filteredHospitals.length) : filteredHospitals.length;

        return (
          <>
            <div className="medilink-discovery-grid">
              {visibleHospitals.map((hospital) => (
                <HospitalDiscoveryCard
                  key={hospital.id}
                  hospital={hospital}
                  mode={resolvedMode}
                  busy={selectingHospitalId === hospital.id}
                  onViewDoctors={onSelectHospital}
                />
              ))}
            </div>

            {(filteredHospitals.length > INITIAL_HOSPITALS_LIMIT || pagination.hasMore) && (
              <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', marginTop: '1.5rem', flexWrap: 'wrap' }}>
                {filteredHospitals.length > INITIAL_HOSPITALS_LIMIT && (
                  <button
                    type="button"
                    onClick={() => setShowAllHospitals((prev) => !prev)}
                    style={{
                      padding: '10px 24px',
                      borderRadius: '10px',
                      border: '1px solid #0d9488',
                      background: '#ffffff',
                      color: '#0f766e',
                      fontWeight: 700,
                      fontSize: '0.9rem',
                      cursor: 'pointer',
                    }}
                  >
                    {showAllHospitals ? 'Show Fewer Hospitals' : `View All ${totalDisplayCount} Hospitals`}
                  </button>
                )}

                {showAllHospitals && pagination.hasMore && (
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => fetchPage({ pageToLoad: (pagination.page || 1) + 1, append: true })}
                    style={{
                      padding: '10px 24px',
                      borderRadius: '10px',
                      border: 'none',
                      background: '#0d9488',
                      color: '#ffffff',
                      fontWeight: 700,
                      fontSize: '0.9rem',
                      cursor: loadingMore ? 'not-allowed' : 'pointer',
                    }}
                  >
                    {loadingMore ? 'Loading more...' : 'Load More Hospitals'}
                  </button>
                )}
              </div>
            )}
          </>
        );
      })()}
    </div>
  );
}
