/**
 * Performs an authenticated fetch with automatic single-retry token refresh on 401.
 */
export async function authFetch(url, options = {}, { accessToken, refreshAccessToken } = {}) {
  const makeHeaders = (token) => ({
    'Content-Type': 'application/json',
    ...(options.headers || {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });

  let res = await fetch(url, {
    ...options,
    headers: makeHeaders(accessToken),
  });

  if (res.status === 401 && typeof refreshAccessToken === 'function') {
    const freshToken = await refreshAccessToken();
    if (freshToken) {
      res = await fetch(url, {
        ...options,
        headers: makeHeaders(freshToken),
      });
    }
  }

  return res;
}
