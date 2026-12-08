const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  generateHealthResponse,
  sanitizeMessagesForLlm,
  AiUnavailableError,
  AiRateLimitError,
} = require('../src/services/llmService');

function makeValidPayload(overrides = {}) {
  return {
    message: 'A mild headache for a day can have several common causes.',
    symptoms: ['headache'],
    duration: '1 day',
    possibleCauses: ['Tension headache', 'Dehydration'],
    followUpQuestions: ['Are you having any vision changes or fever?'],
    urgency: 'ROUTINE_CONSULTATION',
    recommendDoctor: true,
    recommendedSpecializations: ['General Medicine'],
    emergencyWarningDetected: false,
    warningSigns: ['Sudden severe worst-ever headache', 'Fever with stiff neck'],
    nextSteps: ['Stay hydrated and rest', 'Consult a General Medicine doctor if it persists'],
    ...overrides,
  };
}

function makeMockClient(handler) {
  return {
    chat: {
      completions: {
        create: handler,
      },
    },
  };
}

describe('LLM Service — Structured Output, Retries, Errors & Privacy', () => {
  const origKey = process.env.GROQ_API_KEY;

  afterEach(() => {
    if (origKey === undefined) {
      delete process.env.GROQ_API_KEY;
    } else {
      process.env.GROQ_API_KEY = origKey;
    }
  });

  it('returns validated structured response on valid LLM JSON', async () => {
    const payload = makeValidPayload();
    let capturedArgs = null;
    const client = makeMockClient(async (args) => {
      capturedArgs = args;
      return { choices: [{ message: { content: JSON.stringify(payload) } }] };
    });

    const result = await generateHealthResponse({
      messages: [{ role: 'user', content: 'I have a mild headache since morning.' }],
      availableSpecializations: ['General Medicine', 'Neurology'],
      client,
      configOverride: { groqApiKey: 'test-key' },
    });

    assert.equal(result.urgency, 'ROUTINE_CONSULTATION');
    assert.deepEqual(result.recommendedSpecializations, ['General Medicine']);
    assert.equal(result._meta.fallbackUsed, false);
    assert.equal(result._meta.attempts, 1);
    assert.equal(capturedArgs.response_format.type, 'json_schema');
  });

  it('performs one controlled retry and succeeds when second attempt is valid', async () => {
    let calls = 0;
    const client = makeMockClient(async () => {
      calls += 1;
      if (calls === 1) {
        return { choices: [{ message: { content: '{ invalid json' } }] };
      }
      return { choices: [{ message: { content: JSON.stringify(makeValidPayload()) } }] };
    });

    const result = await generateHealthResponse({
      messages: [{ role: 'user', content: 'Mild headache' }],
      client,
      configOverride: { groqApiKey: 'test-key', maxRetries: 1 },
    });

    assert.equal(calls, 2);
    assert.equal(result._meta.fallbackUsed, false);
    assert.equal(result._meta.attempts, 2);
  });

  it('falls back safely after retry on persistent invalid JSON (never exposes raw JSON)', async () => {
    let calls = 0;
    const client = makeMockClient(async () => {
      calls += 1;
      return { choices: [{ message: { content: '{"broken": [1, 2' } }] };
    });

    const result = await generateHealthResponse({
      messages: [{ role: 'user', content: 'Mild headache' }],
      client,
      configOverride: { groqApiKey: 'test-key', maxRetries: 1 },
    });

    assert.equal(calls, 2);
    assert.equal(result._meta.fallbackUsed, true);
    assert.equal(result.urgency, 'PROMPT_CLINICAL_REVIEW');
    assert.ok(!result.message.includes('broken'));
  });

  it('falls back safely on missing required fields', async () => {
    const client = makeMockClient(async () => ({
      choices: [{ message: { content: JSON.stringify({ message: 'hi', urgency: 'GENERAL_INFORMATION' }) } }],
    }));

    const result = await generateHealthResponse({
      messages: [{ role: 'user', content: 'Hello' }],
      client,
      configOverride: { groqApiKey: 'test-key', maxRetries: 1 },
    });

    assert.equal(result._meta.fallbackUsed, true);
    assert.equal(result.urgency, 'PROMPT_CLINICAL_REVIEW');
  });

  it('falls back safely on bad urgency enum', async () => {
    const bad = makeValidPayload({ urgency: 'SUPER_LOW_SAFE' });
    const client = makeMockClient(async () => ({
      choices: [{ message: { content: JSON.stringify(bad) } }],
    }));

    const result = await generateHealthResponse({
      messages: [{ role: 'user', content: 'Mild cough' }],
      client,
      configOverride: { groqApiKey: 'test-key', maxRetries: 1 },
    });

    assert.equal(result._meta.fallbackUsed, true);
  });

  it('falls back safely on unsupported specialization', async () => {
    const bad = makeValidPayload({ recommendedSpecializations: ['Astrology'] });
    const client = makeMockClient(async () => ({
      choices: [{ message: { content: JSON.stringify(bad) } }],
    }));

    const result = await generateHealthResponse({
      messages: [{ role: 'user', content: 'Mild cough' }],
      availableSpecializations: ['General Medicine', 'Cardiology'],
      client,
      configOverride: { groqApiKey: 'test-key', maxRetries: 1 },
    });

    assert.equal(result._meta.fallbackUsed, true);
  });

  it('falls back safely on urgency/emergencyWarningDetected mismatch', async () => {
    const bad = makeValidPayload({ urgency: 'ROUTINE_CONSULTATION', emergencyWarningDetected: true });
    const client = makeMockClient(async () => ({
      choices: [{ message: { content: JSON.stringify(bad) } }],
    }));

    const result = await generateHealthResponse({
      messages: [{ role: 'user', content: 'Mild cough' }],
      client,
      configOverride: { groqApiKey: 'test-key', maxRetries: 1 },
    });

    assert.equal(result._meta.fallbackUsed, true);
  });

  it('falls back safely on provider timeout', async () => {
    const client = makeMockClient(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve({ choices: [] }), 200);
        })
    );

    const result = await generateHealthResponse({
      messages: [{ role: 'user', content: 'Headache' }],
      client,
      configOverride: { groqApiKey: 'test-key', timeoutMs: 25, maxRetries: 0 },
    });

    assert.equal(result._meta.fallbackUsed, true);
    assert.equal(result._meta.fallbackReason, 'timeout');
  });

  it('throws AiUnavailableError when GROQ_API_KEY is missing', async () => {
    delete process.env.GROQ_API_KEY;
    await assert.rejects(
      () => generateHealthResponse({ messages: [{ role: 'user', content: 'Hi' }] }),
      (err) => err instanceof AiUnavailableError && err.statusCode === 503
    );
  });

  it('throws AiUnavailableError on invalid API key (401)', async () => {
    const client = makeMockClient(async () => {
      const err = new Error('Invalid API Key');
      err.status = 401;
      throw err;
    });

    await assert.rejects(
      () =>
        generateHealthResponse({
          messages: [{ role: 'user', content: 'Hi' }],
          client,
          configOverride: { groqApiKey: 'bad-key' },
        }),
      (err) => err instanceof AiUnavailableError
    );
  });

  it('throws AiRateLimitError on provider 429', async () => {
    const client = makeMockClient(async () => {
      const err = new Error('Rate limit exceeded');
      err.status = 429;
      throw err;
    });

    await assert.rejects(
      () =>
        generateHealthResponse({
          messages: [{ role: 'user', content: 'Hi' }],
          client,
          configOverride: { groqApiKey: 'test-key' },
        }),
      (err) => err instanceof AiRateLimitError && err.statusCode === 503
    );
  });

  it('bounds context window to maxContextMessages and truncates message length, stripping sensitive fields', async () => {
    const manyMessages = Array.from({ length: 20 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `msg-${i} ` + 'x'.repeat(2500),
      userId: 'secret-user-123',
      jwt: 'eyJhbGciOiJIUzI1NiJ9.secret',
      coordinates: { lat: 28.6139, lng: 77.209 },
      phone: '+919999999999',
    }));

    const sanitized = sanitizeMessagesForLlm(manyMessages, {
      maxContextMessages: 12,
      maxMessageLength: 2000,
    });

    assert.equal(sanitized.length, 12);
    assert.ok(sanitized[0].content.startsWith('msg-8'));
    for (const msg of sanitized) {
      assert.deepEqual(Object.keys(msg).sort(), ['content', 'role']);
      assert.ok(msg.content.length <= 2000);
    }

    let sentMessages = null;
    const client = makeMockClient(async (args) => {
      sentMessages = args.messages;
      return { choices: [{ message: { content: JSON.stringify(makeValidPayload()) } }] };
    });

    await generateHealthResponse({
      messages: manyMessages,
      client,
      configOverride: { groqApiKey: 'test-key', maxContextMessages: 12, maxMessageLength: 2000 },
    });

    const serialized = JSON.stringify(sentMessages);
    assert.ok(!serialized.includes('secret-user-123'));
    assert.ok(!serialized.includes('eyJhbGciOiJIUzI1NiJ9'));
    assert.ok(!serialized.includes('28.6139'));
    assert.ok(!serialized.includes('+919999999999'));
  });
});
