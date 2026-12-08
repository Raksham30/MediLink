const Groq = require('groq-sdk');
const { getAiConfig, isLlmConfigured } = require('../config/env');
const {
  buildHealthResponseSchema,
  buildGroqJsonSchema,
  buildSystemPrompt,
  normalizeSpecializations,
} = require('../prompts/healthAssistantPrompt');

// Models documented on console.groq.com as supporting native strict json_schema constrained decoding.
const STRICT_JSON_SCHEMA_MODELS = new Set([
  'openai/gpt-oss-20b',
  'openai/gpt-oss-120b',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'moonshotai/kimi-k2-instruct',
  'moonshotai/kimi-k2-instruct-0905',
  'qwen/qwen3-32b',
]);

class AiUnavailableError extends Error {
  constructor(message = 'AI assistant is currently unavailable.') {
    super(message);
    this.name = 'AiUnavailableError';
    this.statusCode = 503;
    this.code = 'AI_UNAVAILABLE';
  }
}

class AiRateLimitError extends Error {
  constructor(message = 'AI provider is temporarily busy. Please try again shortly.') {
    super(message);
    this.name = 'AiRateLimitError';
    this.statusCode = 503;
    this.code = 'AI_PROVIDER_RATE_LIMIT';
  }
}

function buildSafeFallbackResponse(reason = 'fallback') {
  return {
    message:
      'I could not safely complete an automated assessment right now. Because your health and safety come first, please consult a qualified doctor for guidance. If you are experiencing severe, worsening, or life-threatening symptoms, call 112 or visit the nearest emergency department immediately.',
    symptoms: [],
    duration: null,
    possibleCauses: [],
    followUpQuestions: [
      'What specific symptoms are you experiencing right now, and when did they start?',
    ],
    urgency: 'PROMPT_CLINICAL_REVIEW',
    recommendDoctor: true,
    recommendedSpecializations: ['General Medicine'],
    emergencyWarningDetected: false,
    warningSigns: [
      'Severe chest pain or difficulty breathing',
      'Sudden weakness, confusion, or trouble speaking',
      'Uncontrolled bleeding or loss of consciousness',
    ],
    nextSteps: [
      'Consult a General Medicine physician for a proper clinical evaluation.',
      'If symptoms are severe or rapidly worsening, call 112 or go to the nearest emergency room.',
    ],
    _meta: {
      fallbackUsed: true,
      fallbackReason: reason,
    },
  };
}

function sanitizeMessagesForLlm(messages, config) {
  const safeList = Array.isArray(messages) ? messages : [];
  const bounded = safeList.slice(-config.maxContextMessages);
  return bounded
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, config.maxMessageLength),
    }))
    .filter((m) => m.content.length > 0);
}

function parseJsonSafely(rawText) {
  if (typeof rawText !== 'string') return null;
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  try {
    return JSON.parse(trimmed);
  } catch {
    // Strip accidental markdown code fences if a non-strict model wrapped JSON
    const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
    if (fenceMatch && fenceMatch[1]) {
      try {
        return JSON.parse(fenceMatch[1].trim());
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callWithTimeout(promiseFactory, timeoutMs) {
  let timerId;
  const controller = new AbortController();
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      controller.abort();
      const err = new Error('AI provider request timed out.');
      err.code = 'ETIMEDOUT';
      reject(err);
    }, timeoutMs);
  });

  try {
    return await Promise.race([promiseFactory(controller.signal), timeoutPromise]);
  } finally {
    clearTimeout(timerId);
  }
}

function isAuthError(err) {
  const status = err?.status || err?.statusCode;
  return status === 401 || status === 403;
}

function isRateLimitError(err) {
  const status = err?.status || err?.statusCode;
  return status === 429;
}

async function generateHealthResponse({
  messages,
  availableSpecializations,
  client,
  configOverride,
} = {}) {
  const config = { ...getAiConfig(), ...(configOverride || {}) };

  if (!client && !isLlmConfigured() && !config.groqApiKey) {
    throw new AiUnavailableError('AI assistant is currently unavailable (provider not configured).');
  }

  const groqClient = client || new Groq({ apiKey: config.groqApiKey });
  const allowedSpecs = normalizeSpecializations(availableSpecializations);
  const schema = buildHealthResponseSchema(allowedSpecs);
  const systemPrompt = buildSystemPrompt(allowedSpecs);
  const sanitizedHistory = sanitizeMessagesForLlm(messages, config);

  const supportsStrictSchema = STRICT_JSON_SCHEMA_MODELS.has(config.groqModel);
  const responseFormat = supportsStrictSchema
    ? {
        type: 'json_schema',
        json_schema: buildGroqJsonSchema(allowedSpecs),
      }
    : { type: 'json_object' };

  const baseMessages = [{ role: 'system', content: systemPrompt }, ...sanitizedHistory];
  const maxAttempts = 1 + Math.min(1, config.maxRetries);

  let lastFailureReason = 'unknown';

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const attemptMessages =
      attempt === 0
        ? baseMessages
        : [
            ...baseMessages,
            {
              role: 'system',
              content: `Your previous output failed JSON schema validation (${lastFailureReason}). Return ONLY a valid JSON object matching the exact schema, using only allowed specializations: ${JSON.stringify(allowedSpecs)}, and ensuring emergencyWarningDetected matches urgency === "EMERGENCY".`,
            },
          ];

    try {
      const completion = await callWithTimeout(
        (signal) =>
          groqClient.chat.completions.create(
            {
              model: config.groqModel,
              messages: attemptMessages,
              temperature: config.temperature,
              max_tokens: config.maxOutputTokens,
              response_format: responseFormat,
            },
            { signal }
          ),
        config.timeoutMs
      );

      const rawContent = completion?.choices?.[0]?.message?.content;
      const parsedJson = parseJsonSafely(rawContent);
      if (!parsedJson || typeof parsedJson !== 'object') {
        lastFailureReason = 'invalid_json';
        continue;
      }

      const validation = schema.safeParse(parsedJson);
      if (!validation.success) {
        lastFailureReason = validation.error.issues
          .map((i) => `${i.path.join('.')}: ${i.message}`)
          .slice(0, 3)
          .join('; ');
        continue;
      }

      return {
        ...validation.data,
        _meta: {
          fallbackUsed: false,
          attempts: attempt + 1,
          model: config.groqModel,
          structuredOutputMode: supportsStrictSchema ? 'json_schema' : 'json_object',
        },
      };
    } catch (err) {
      if (isAuthError(err)) {
        throw new AiUnavailableError('AI assistant is unavailable due to provider authentication failure.');
      }
      if (isRateLimitError(err)) {
        throw new AiRateLimitError();
      }
      lastFailureReason = err?.code === 'ETIMEDOUT' ? 'timeout' : 'provider_error';
      if (attempt === maxAttempts - 1) {
        return buildSafeFallbackResponse(lastFailureReason);
      }
    }
  }

  return buildSafeFallbackResponse(lastFailureReason);
}

module.exports = {
  STRICT_JSON_SCHEMA_MODELS,
  AiUnavailableError,
  AiRateLimitError,
  buildSafeFallbackResponse,
  sanitizeMessagesForLlm,
  generateHealthResponse,
};
