import React, { useEffect, useState } from 'react';
import {
  Building2,
  Compass,
  Landmark,
  MapPin,
  Navigation,
  Search,
  X,
} from 'lucide-react';
import { useLocation } from '../context/LocationContext';
import {
  fetchCitiesByState,
  fetchStates,
  POPULAR_INDIAN_CITIES,
  searchLocationsApi,
} from '../utils/locationsApi';

const CITY_ICONS = [Landmark, Building2, Compass, MapPin];

export default function LocationSelectorModal({
  isOpenOverride,
  onCloseOverride,
} = {}) {
  let locContext = null;
  try {
    locContext = useLocation();
  } catch {
    locContext = null;
  }

  const isOpen = isOpenOverride !== undefined ? isOpenOverride : Boolean(locContext?.isModalOpen);
  const close = onCloseOverride || locContext?.closeLocationModal || (() => {});
  const detectLocation = locContext?.detectLocation || (async () => false);
  const selectCity = locContext?.selectCity || (() => {});
  const selectState = locContext?.selectState || (() => {});
  const clearLocation = locContext?.clearLocation || (() => {});
  const detecting = Boolean(locContext?.detecting);
  const detectError = locContext?.detectError || '';
  const currentLocation = locContext?.location || { mode: 'UNSELECTED' };

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);

  const [states, setStates] = useState([]);
  const [selectedStateCode, setSelectedStateCode] = useState(currentLocation.stateCode || '');
  const [cities, setCities] = useState([]);
  const [selectedCityId, setSelectedCityId] = useState(currentLocation.cityId || '');
  const [refError, setRefError] = useState('');

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        close();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, close]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const controller = new AbortController();
    setRefError('');
    fetchStates({ signal: controller.signal })
      .then((data) => {
        setStates(data?.states || []);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setRefError('Could not load states list.');
        }
      });
    return () => controller.abort();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !selectedStateCode) {
      setCities([]);
      return undefined;
    }
    const controller = new AbortController();
    fetchCitiesByState(selectedStateCode, { signal: controller.signal })
      .then((data) => {
        setCities(data?.cities || []);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setCities([]);
        }
      });
    return () => controller.abort();
  }, [isOpen, selectedStateCode]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!isOpen || q.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return undefined;
    }
    const controller = new AbortController();
    setSearching(true);
    const timer = setTimeout(() => {
      searchLocationsApi(q, { signal: controller.signal })
        .then((res) => {
          setSearchResults(res || []);
        })
        .catch(() => {})
        .finally(() => setSearching(false));
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, searchQuery]);

  if (!isOpen) return null;

  const handleConfirmDropdown = () => {
    const stateObj = states.find((s) => s.stateCode === selectedStateCode);
    if (selectedCityId) {
      const cityObj = cities.find((c) => c.cityId === selectedCityId);
      if (cityObj && stateObj) {
        selectCity({
          cityId: cityObj.cityId,
          city: cityObj.name,
          stateCode: stateObj.stateCode,
          state: stateObj.name,
        });
        return;
      }
    }
    if (stateObj) {
      selectState({
        stateCode: stateObj.stateCode,
        state: stateObj.name,
      });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="location-modal-title"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(15, 23, 42, 0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '640px',
          maxHeight: '90vh',
          overflowY: 'auto',
          background: '#ffffff',
          borderRadius: '18px',
          boxShadow: '0 24px 48px rgba(15, 23, 42, 0.2)',
          padding: '22px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <MapPin size={20} style={{ color: '#0d9488' }} />
            <h2 id="location-modal-title" style={{ margin: 0, fontSize: '1.25rem', color: '#0f172a' }}>
              Select Your Location
            </h2>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close location modal"
            style={{
              background: '#f1f5f9',
              border: 'none',
              borderRadius: '8px',
              width: '34px',
              height: '34px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: '#334155',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Search + Detect My Location */}
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
          <div style={{ position: 'relative', flex: 1, minWidth: '220px' }}>
            <Search
              size={16}
              style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#64748b' }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search city or state (e.g. Mohali, SAS Nagar, Bengaluru)"
              aria-label="Search city or state"
              style={{
                width: '100%',
                padding: '10px 12px 10px 36px',
                borderRadius: '10px',
                border: '1px solid #cbd5e1',
                fontSize: '0.9rem',
                boxSizing: 'border-box',
              }}
            />
          </div>

          <button
            type="button"
            onClick={detectLocation}
            disabled={detecting}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '10px 14px',
              borderRadius: '10px',
              border: '1px solid #0d9488',
              background: '#f0fdfa',
              color: '#0f766e',
              fontWeight: 700,
              fontSize: '0.86rem',
              cursor: detecting ? 'not-allowed' : 'pointer',
            }}
          >
            <Navigation size={15} />
            <span>{detecting ? 'Detecting...' : 'Detect My Location'}</span>
          </button>
        </div>

        {detectError && (
          <div
            role="alert"
            style={{
              marginBottom: '12px',
              padding: '10px 12px',
              borderRadius: '10px',
              background: '#fef2f2',
              color: '#b91c1c',
              border: '1px solid #fecaca',
              fontSize: '0.84rem',
            }}
          >
            {detectError}
          </div>
        )}

        {refError && (
          <p style={{ margin: '0 0 10px', fontSize: '0.82rem', color: '#b91c1c' }}>{refError}</p>
        )}

        {/* Search Results */}
        {searchQuery.trim().length >= 2 && (
          <div style={{ marginBottom: '16px', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '8px', maxHeight: '180px', overflowY: 'auto' }}>
            {searching ? (
              <div style={{ padding: '8px', fontSize: '0.84rem', color: '#64748b' }}>Searching...</div>
            ) : searchResults.length === 0 ? (
              <div style={{ padding: '8px', fontSize: '0.84rem', color: '#64748b' }}>No matching cities or states found.</div>
            ) : (
              searchResults.map((item, idx) => (
                <button
                  key={`${item.kind}-${item.cityId || item.stateCode}-${idx}`}
                  type="button"
                  onClick={() => {
                    if (item.kind === 'city') {
                      selectCity({
                        cityId: item.cityId,
                        city: item.name,
                        stateCode: item.stateCode,
                        state: item.stateName,
                      });
                    } else {
                      selectState({
                        stateCode: item.stateCode,
                        state: item.stateName,
                      });
                    }
                  }}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'transparent',
                    cursor: 'pointer',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: '0.88rem',
                    color: '#0f172a',
                  }}
                >
                  <span>
                    <strong>{item.kind === 'city' ? item.name : item.stateName}</strong>
                    {item.kind === 'city' && (
                      <span style={{ color: '#64748b' }}> · {item.stateName}</span>
                    )}
                    {item.aliases?.length > 0 && (
                      <span style={{ color: '#94a3b8', fontSize: '0.78rem' }}> ({item.aliases.join(', ')})</span>
                    )}
                  </span>
                  <span style={{ fontSize: '0.75rem', color: '#0d9488', fontWeight: 600 }}>
                    {item.kind === 'city' ? 'City' : 'State/UT'}
                  </span>
                </button>
              ))
            )}
          </div>
        )}

        {/* Popular Cities */}
        <div style={{ marginBottom: '18px' }}>
          <div style={{ fontSize: '0.8rem', fontWeight: 700, textTransform: 'uppercase', color: '#64748b', marginBottom: '10px' }}>
            Popular Cities
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: '8px' }}>
            {POPULAR_INDIAN_CITIES.map((c, idx) => {
              const Icon = CITY_ICONS[idx % CITY_ICONS.length];
              const isSelected = currentLocation.mode === 'CITY' && currentLocation.cityId === c.cityId;
              return (
                <button
                  key={c.cityId}
                  type="button"
                  onClick={() =>
                    selectCity({
                      cityId: c.cityId,
                      city: c.name,
                      stateCode: c.stateCode,
                      state: c.state,
                    })
                  }
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '10px 8px',
                    borderRadius: '12px',
                    border: isSelected ? '2px solid #0d9488' : '1px solid #e2e8f0',
                    background: isSelected ? '#f0fdfa' : '#f8fafc',
                    color: '#0f172a',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <Icon size={18} style={{ color: '#0d9488' }} />
                  <span>{c.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Manual State & City Selection */}
        <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '14px' }}>
          <div style={{ fontSize: '0.8rem', fontWeight: 700, textTransform: 'uppercase', color: '#64748b', marginBottom: '10px' }}>
            Browse by State / UT &amp; City
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px', marginBottom: '14px' }}>
            <select
              aria-label="Select State or UT"
              value={selectedStateCode}
              onChange={(e) => {
                setSelectedStateCode(e.target.value);
                setSelectedCityId('');
              }}
              style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.9rem', background: '#fff' }}
            >
              <option value="">Choose State / UT</option>
              {states.map((st) => (
                <option key={st.stateCode} value={st.stateCode}>
                  {st.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Select City"
              value={selectedCityId}
              disabled={!selectedStateCode}
              onChange={(e) => setSelectedCityId(e.target.value)}
              style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.9rem', background: '#fff' }}
            >
              <option value="">All cities in state</option>
              {cities.map((c) => (
                <option key={c.cityId} value={c.cityId}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <button
              type="button"
              onClick={() => {
                clearLocation();
                close();
              }}
              style={{
                padding: '8px 14px',
                borderRadius: '10px',
                border: '1px solid #e2e8f0',
                background: '#fff',
                color: '#475569',
                fontSize: '0.84rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Clear Location
            </button>

            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                onClick={close}
                style={{
                  padding: '9px 16px',
                  borderRadius: '10px',
                  border: '1px solid #cbd5e1',
                  background: '#fff',
                  color: '#334155',
                  fontWeight: 600,
                  fontSize: '0.86rem',
                  cursor: 'pointer',
                }}
              >
                Close
              </button>
              <button
                type="button"
                disabled={!selectedStateCode}
                onClick={handleConfirmDropdown}
                style={{
                  padding: '9px 18px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#0d9488',
                  color: '#fff',
                  fontWeight: 700,
                  fontSize: '0.86rem',
                  cursor: !selectedStateCode ? 'not-allowed' : 'pointer',
                  opacity: !selectedStateCode ? 0.6 : 1,
                }}
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
