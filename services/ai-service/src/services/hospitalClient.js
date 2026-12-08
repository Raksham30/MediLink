const { getAiConfig } = require('../config/env');

async function getCategories() {
  const config = getAiConfig();
  const res = await fetch(`${config.hospitalServiceUrl}/internal/doctors/categories`, {
    method: 'GET',
    headers: {
      'x-internal-secret': config.internalServiceSecret,
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    throw new Error(`Hospital service categories error (${res.status})`);
  }
  const data = await res.json();
  return data.categories || [];
}

async function getRecommendationCandidates({ categoryIds, specializations, location, limit }) {
  const config = getAiConfig();
  const res = await fetch(
    `${config.hospitalServiceUrl}/internal/doctors/recommendation-candidates`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': config.internalServiceSecret,
      },
      body: JSON.stringify({
        categoryIds,
        specializations,
        location,
        limit,
      }),
      signal: AbortSignal.timeout(8000),
    }
  );

  if (!res.ok) {
    throw new Error(`Hospital service candidates error (${res.status})`);
  }
  return res.json();
}

module.exports = {
  getCategories,
  getRecommendationCandidates,
};
