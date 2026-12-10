import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { detectIpLocationApi, reverseGeocodeApi, savePreferredLocationToAuth } from '../utils/locationsApi';

const STORAGE_KEY = 'medilink_location_pref_v1';
const GPS_SESSION_KEY = 'medilink_gps_session_v1';

const EMPTY_LOCATION = {
  mode: 'UNSELECTED', // 'GPS' | 'CITY' | 'STATE' | 'UNSELECTED'
  city: null,
  state: null,
  cityId: null,
  stateCode: null,
  latitude: null,
  longitude: null,
  permissionStatus: 'prompt', // 'prompt' | 'granted' | 'denied' | 'unavailable' | 'timeout' | 'unsupported'
  updatedAt: null,
};

const LocationContext = createContext(null);

function loadPersistedLocation() {
  if (typeof window === 'undefined') return EMPTY_LOCATION;
  try {
    const rawSession = window.sessionStorage?.getItem(GPS_SESSION_KEY);
    if (rawSession) {
      const gps = JSON.parse(rawSession);
      if (gps && gps.mode === 'GPS' && typeof gps.latitude === 'number' && typeof gps.longitude === 'number') {
        return { ...EMPTY_LOCATION, ...gps };
      }
    }
    const rawLocal = window.localStorage?.getItem(STORAGE_KEY);
    if (rawLocal) {
      const saved = JSON.parse(rawLocal);
      if (saved && (saved.mode === 'CITY' || saved.mode === 'STATE')) {
        return {
          ...EMPTY_LOCATION,
          mode: saved.mode,
          city: saved.city || null,
          state: saved.state || null,
          cityId: saved.cityId || null,
          stateCode: saved.stateCode || null,
          updatedAt: saved.updatedAt || null,
        };
      }
    }
  } catch {
    // Ignore malformed storage
  }
  return EMPTY_LOCATION;
}

export function LocationProvider({ children }) {
  let authContext = null;
  try {
    authContext = useAuth();
  } catch {
    authContext = null;
  }

  const accessToken = authContext?.accessToken || null;
  const refreshAccessToken = authContext?.refreshAccessToken || null;

  const [location, setLocation] = useState(loadPersistedLocation);
  const [isModalOpen, setIsModalOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    const initial = loadPersistedLocation();
    return initial.mode === 'UNSELECTED';
  });
  const [detecting, setDetecting] = useState(false);
  const [detectError, setDetectError] = useState('');

  const requestCounterRef = useRef(0);

  const persistCityState = useCallback(
    (loc) => {
      if (typeof window !== 'undefined') {
        try {
          if (loc.mode === 'CITY' || loc.mode === 'STATE') {
            window.localStorage?.setItem(
              STORAGE_KEY,
              JSON.stringify({
                mode: loc.mode,
                city: loc.city,
                state: loc.state,
                cityId: loc.cityId,
                stateCode: loc.stateCode,
                updatedAt: loc.updatedAt,
              })
            );
          } else if (loc.mode === 'UNSELECTED') {
            window.localStorage?.removeItem(STORAGE_KEY);
          }
          if (loc.mode !== 'GPS') {
            window.sessionStorage?.removeItem(GPS_SESSION_KEY);
          }
        } catch {
          // Ignore storage quota errors
        }
      }

      if (accessToken && (loc.mode === 'CITY' || loc.mode === 'STATE' || loc.mode === 'GPS')) {
        savePreferredLocationToAuth(
          {
            cityId: loc.cityId || null,
            city: loc.city || null,
            stateCode: loc.stateCode || null,
            state: loc.state || null,
          },
          { accessToken, refreshAccessToken }
        );
      }
    },
    [accessToken, refreshAccessToken]
  );

  const selectCity = useCallback(
    ({ cityId, city, stateCode, state }) => {
      const next = {
        ...EMPTY_LOCATION,
        mode: 'CITY',
        cityId: cityId || null,
        city: city || null,
        stateCode: stateCode || null,
        state: state || null,
        updatedAt: new Date().toISOString(),
      };
      setDetectError('');
      setLocation(next);
      persistCityState(next);
      setIsModalOpen(false);
    },
    [persistCityState]
  );

  const selectState = useCallback(
    ({ stateCode, state }) => {
      const next = {
        ...EMPTY_LOCATION,
        mode: 'STATE',
        stateCode: stateCode || null,
        state: state || null,
        updatedAt: new Date().toISOString(),
      };
      setDetectError('');
      setLocation(next);
      persistCityState(next);
      setIsModalOpen(false);
    },
    [persistCityState]
  );

  const clearLocation = useCallback(() => {
    setDetectError('');
    setLocation(EMPTY_LOCATION);
    persistCityState(EMPTY_LOCATION);
  }, [persistCityState]);

  const applyDetectedCoordinates = useCallback(
    (lat, lng, resolved, reqId) => {
      if (reqId !== requestCounterRef.current) return false;
      const next = {
        mode: 'GPS',
        city: resolved.city || 'Current Location',
        state: resolved.state || null,
        cityId: resolved.cityId || null,
        stateCode: resolved.stateCode || null,
        latitude: lat,
        longitude: lng,
        permissionStatus: 'granted',
        updatedAt: new Date().toISOString(),
      };

      try {
        window.sessionStorage?.setItem(GPS_SESSION_KEY, JSON.stringify(next));
      } catch {
        // Ignore sessionStorage error
      }

      setLocation(next);
      persistCityState(next);
      setDetecting(false);
      setIsModalOpen(false);
      return true;
    },
    [persistCityState]
  );

  const tryIpLocationFallback = useCallback(
    async (reqId) => {
      try {
        const ipGeo = await detectIpLocationApi({
          signal:
            typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
              ? AbortSignal.timeout(5000)
              : undefined,
        });
        if (reqId !== requestCounterRef.current) return false;
        if (typeof ipGeo?.latitude === 'number' && typeof ipGeo?.longitude === 'number') {
          return applyDetectedCoordinates(
            ipGeo.latitude,
            ipGeo.longitude,
            {
              cityId: ipGeo.cityId || null,
              city: ipGeo.city || ipGeo.displayName || 'Current Location',
              stateCode: ipGeo.stateCode || null,
              state: ipGeo.state || null,
            },
            reqId
          );
        }
      } catch {
        // Ignore IP fallback error and surface manual selection message
      }
      return false;
    },
    [applyDetectedCoordinates]
  );

  const detectLocation = useCallback(async () => {
    setDetectError('');
    const reqId = ++requestCounterRef.current;

    const canUseBrowserGeo =
      typeof window !== 'undefined' &&
      Boolean(navigator?.geolocation) &&
      !(window.isSecureContext === false && window.location?.hostname !== 'localhost');

    if (!canUseBrowserGeo) {
      setDetecting(true);
      const ok = await tryIpLocationFallback(reqId);
      if (ok) return true;
      setLocation((prev) => ({ ...prev, permissionStatus: 'unsupported' }));
      setDetectError("We couldn't detect your location. Please select your city manually.");
      setDetecting(false);
      return false;
    }

    setDetecting(true);

    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          if (reqId !== requestCounterRef.current) {
            resolve(false);
            return;
          }
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;

          let resolved = {
            cityId: null,
            city: 'Current Location',
            stateCode: null,
            state: null,
          };

          try {
            const geo = await reverseGeocodeApi(lat, lng);
            if (reqId !== requestCounterRef.current) {
              resolve(false);
              return;
            }
            resolved = {
              cityId: geo?.cityId || null,
              city: geo?.city || geo?.displayName || 'Current Location',
              stateCode: geo?.stateCode || null,
              state: geo?.state || null,
            };
          } catch {
            // Reverse geocoding failure still allows GPS discovery with "Current Location"
          }

          resolve(applyDetectedCoordinates(lat, lng, resolved, reqId));
        },
        async (err) => {
          if (reqId !== requestCounterRef.current) {
            resolve(false);
            return;
          }

          // Fall back to IP-based location when browser/OS geolocation is blocked or unavailable
          const fallbackOk = await tryIpLocationFallback(reqId);
          if (fallbackOk) {
            resolve(true);
            return;
          }

          let perm = 'unavailable';
          if (err?.code === 1) perm = 'denied';
          else if (err?.code === 3) perm = 'timeout';

          setLocation((prev) => ({ ...prev, permissionStatus: perm }));
          setDetectError(
            err?.code === 1
              ? 'Location permission is blocked in your browser or OS settings. Please enable it or select your city manually.'
              : "We couldn't detect your location. Please select your city manually."
          );
          setDetecting(false);
          resolve(false);
        },
        {
          enableHighAccuracy: false,
          timeout: 8000,
          maximumAge: 300000,
        }
      );
    });
  }, [applyDetectedCoordinates, tryIpLocationFallback]);

  const refreshLocation = useCallback(() => {
    if (location.mode === 'GPS') {
      return detectLocation();
    }
    setLocation((prev) => ({ ...prev, updatedAt: new Date().toISOString() }));
    return Promise.resolve(true);
  }, [location.mode, detectLocation]);

  useEffect(() => {
    return () => {
      requestCounterRef.current += 1;
    };
  }, []);

  return (
    <LocationContext.Provider
      value={{
        location,
        isModalOpen,
        setIsModalOpen,
        openLocationModal: () => {
          setDetectError('');
          setIsModalOpen(true);
        },
        closeLocationModal: () => setIsModalOpen(false),
        detecting,
        detectError,
        detectLocation,
        selectCity,
        selectState,
        clearLocation,
        refreshLocation,
      }}
    >
      {children}
    </LocationContext.Provider>
  );
}

export function useLocation() {
  const ctx = useContext(LocationContext);
  if (!ctx) {
    throw new Error('useLocation must be used within a LocationProvider');
  }
  return ctx;
}
