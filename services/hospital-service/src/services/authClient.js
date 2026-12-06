const getAuthServiceUrl = () =>
  process.env.AUTH_SERVICE_URL || 'http://localhost:5001';

const getInternalSecret = () =>
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

/**
 * Internal HTTP client for fetching ONLY approved public reviewer identity
 * (displayName and avatarUrl) from Auth Service.
 */
const authClient = {
  async getPublicReviewerInfo(patientId) {
    const base = getAuthServiceUrl();
    const url = `${base}/internal/users/${encodeURIComponent(
      patientId
    )}/public-reviewer`;

    let res;
    try {
      res = await fetch(url, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-secret': getInternalSecret(),
        },
        signal: AbortSignal.timeout(8000),
      });
    } catch (networkErr) {
      const err = new Error(
        'Unable to reach Auth Service to retrieve public reviewer profile.'
      );
      err.statusCode = 503;
      err.code = 'AUTH_SERVICE_UNAVAILABLE';
      throw err;
    }

    if (res.status === 404) {
      return {
        displayName: 'Verified Patient',
        avatarUrl: '',
      };
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(
        data.message || `Auth public reviewer lookup failed (${res.status})`
      );
      err.statusCode = res.status;
      err.code = data.code || res.status;
      throw err;
    }

    return {
      displayName:
        (data.data?.displayName && String(data.data.displayName).trim()) ||
        'Verified Patient',
      avatarUrl:
        typeof data.data?.avatarUrl === 'string' ? data.data.avatarUrl.trim() : '',
    };
  },
};

module.exports = authClient;
