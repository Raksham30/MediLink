const DEFAULT_SPECIALIZATIONS = [
  'General Medicine',
  'Cardiology',
  'Neurology',
  'Pediatrics',
  'Orthopedics',
  'Dermatology',
];

function parsePositiveInt(val, fallback) {
  const parsed = Number.parseInt(val, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseNonNegativeInt(val, fallback) {
  const parsed = Number.parseInt(val, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function parseTemperature(val, fallback = 0.2) {
  const parsed = Number.parseFloat(val);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(1, Math.max(0, parsed));
}

function parseFloatWithFallback(val, fallback) {
  const parsed = Number.parseFloat(val);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function getAiConfig() {
  return {
    port: parsePositiveInt(process.env.PORT, 5006),
    groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
    groqModel: (process.env.GROQ_MODEL || 'openai/gpt-oss-20b').trim(),
    temperature: parseTemperature(process.env.AI_TEMPERATURE, 0.2),
    maxOutputTokens: parsePositiveInt(process.env.AI_MAX_OUTPUT_TOKENS, 1000),
    timeoutMs: parsePositiveInt(process.env.AI_TIMEOUT_MS, 30000),
    maxRetries: parseNonNegativeInt(process.env.AI_MAX_RETRIES, 1),
    retentionDays: parsePositiveInt(process.env.AI_CONVERSATION_RETENTION_DAYS, 30),
    maxContextMessages: parsePositiveInt(process.env.AI_MAX_CONTEXT_MESSAGES, 12),
    maxMessageLength: parsePositiveInt(process.env.AI_MAX_MESSAGE_LENGTH, 2000),
    rateLimitPerMinute: parsePositiveInt(process.env.AI_RATE_LIMIT_PER_MINUTE, 10),
    rateLimitPerDay: parsePositiveInt(process.env.AI_RATE_LIMIT_PER_DAY, 50),
    hospitalServiceUrl: (process.env.HOSPITAL_SERVICE_URL || 'http://localhost:5002').trim(),
    appointmentServiceUrl: (process.env.APPOINTMENT_SERVICE_URL || 'http://localhost:5003').trim(),
    internalServiceSecret:
      process.env.INTERNAL_SERVICE_SECRET ||
      process.env.INTERNAL_API_KEY ||
      'medilink_internal_secret_key_2026',
    recommendationLimit: parsePositiveInt(process.env.AI_RECOMMENDATION_LIMIT, 3),
    candidateShortlistLimit: parsePositiveInt(process.env.AI_CANDIDATE_SHORTLIST_LIMIT, 30),
    rankingWeights: {
      rating: parseFloatWithFallback(process.env.AI_WEIGHT_RATING, 0.4),
      distance: parseFloatWithFallback(process.env.AI_WEIGHT_DISTANCE, 0.3),
      availability: parseFloatWithFallback(process.env.AI_WEIGHT_AVAILABILITY, 0.2),
      experience: parseFloatWithFallback(process.env.AI_WEIGHT_EXPERIENCE, 0.1),
    },
    bayesianM: parsePositiveInt(process.env.AI_BAYESIAN_M, 10),
    bayesianNeutralPrior: parseFloatWithFallback(process.env.AI_BAYESIAN_NEUTRAL_PRIOR, 3.5),
    distanceDecayKm: parseFloatWithFallback(process.env.AI_DISTANCE_DECAY_KM, 10) || 10,
    includeDemoRatings: process.env.AI_INCLUDE_DEMO_RATINGS === 'true',
  };
}

function isLlmConfigured() {
  return Boolean((process.env.GROQ_API_KEY || '').trim());
}

module.exports = {
  DEFAULT_SPECIALIZATIONS,
  getAiConfig,
  isLlmConfigured,
};
