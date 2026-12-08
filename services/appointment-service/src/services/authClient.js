const getAuthServiceUrl = () =>
  process.env.AUTH_SERVICE_URL || 'http://localhost:5001';

const getInternalSecret = () =>
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

/**
 * Internal HTTP client for validating dependent ownership & ACTIVE status
 * against Auth Service.
 */
const authClient = {
  async validateDependentPatient(ownerUserId, dependentId) {
    const base = getAuthServiceUrl();
    const url = `${base}/internal/users/${encodeURIComponent(
      ownerUserId
    )}/family-members/${encodeURIComponent(dependentId)}`;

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
    } catch {
      const err = new Error(
        'Unable to reach Auth Service to verify family member profile.'
      );
      err.statusCode = 503;
      err.code = 'AUTH_SERVICE_UNAVAILABLE';
      throw err;
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(
        data.message || 'Invalid or unauthorized family member profile.'
      );
      err.statusCode = res.status;
      err.code = data.code || res.status;
      throw err;
    }

    return data.data;
  },
};

module.exports = authClient;
