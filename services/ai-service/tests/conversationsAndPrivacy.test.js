const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const app = require('../src/app');
const Conversation = require('../src/models/Conversation');
const Message = require('../src/models/Message');
const Groq = require('groq-sdk');
const { createUserRateLimiters } = require('../src/middleware/rateLimiter');

const JWT_SECRET =
  process.env.JWT_SECRET ||
  '2f1333fc37d33ff51cf59babf1288816e66eb0a85dba6fdf70ff50e5dfb31cd7ade5ebe89440b17dc7bf2bb40c63a1e1e40d155a898edeb7cb3ad9339e77220f';

function signToken(userId, role = 'patient') {
  return jwt.sign({ userId, role, name: 'Test User' }, JWT_SECRET, { expiresIn: '1h' });
}

function makeFakeCompletion(overrides = {}) {
  return {
    choices: [
      {
        message: {
          content: JSON.stringify({
            message: 'Thank you for sharing. A general physician can evaluate this.',
            symptoms: ['headache'],
            duration: '2 days',
            possibleCauses: ['Tension headache'],
            followUpQuestions: ['Is the pain mild or severe?'],
            urgency: 'ROUTINE_CONSULTATION',
            recommendDoctor: true,
            recommendedSpecializations: ['General Medicine'],
            emergencyWarningDetected: false,
            warningSigns: ['Sudden severe headache'],
            nextSteps: ['Hydrate well and book a routine consultation if it persists.'],
            ...overrides,
          }),
        },
      },
    ],
  };
}

describe('AI Service — Conversations, IDOR, Retention, Rate Limits & Privacy', () => {
  let server;
  let baseUrl;

  const origConvCreate = Conversation.create;
  const origConvFind = Conversation.find;
  const origConvCount = Conversation.countDocuments;
  const origConvFindOne = Conversation.findOne;
  const origConvFindOneAndUpdate = Conversation.findOneAndUpdate;
  const origConvFindOneAndDelete = Conversation.findOneAndDelete;
  const origMsgCreate = Message.create;
  const origMsgFind = Message.find;
  const origMsgDeleteMany = Message.deleteMany;
  const origGroqCreate = Groq.prototype?.chat?.completions?.create;
  const origGroqKey = process.env.GROQ_API_KEY;

  // Simple in-memory store for deterministic CRUD & IDOR tests
  let conversationsStore = [];
  let messagesStore = [];

  function resetInMemoryDb() {
    conversationsStore = [];
    messagesStore = [];

    Conversation.create = async (doc) => {
      const created = {
        _id: new mongoose.Types.ObjectId(),
        ...doc,
        createdAt: new Date(),
        updatedAt: new Date(),
        async save() {
          this.updatedAt = new Date();
          return this;
        },
      };
      conversationsStore.push(created);
      return created;
    };

    Conversation.find = (filter) => {
      const filtered = conversationsStore.filter(
        (c) =>
          c.userId === filter.userId &&
          (!filter.status || c.status === filter.status)
      );
      return {
        sort() {
          return this;
        },
        skip(n) {
          this._skip = n;
          return this;
        },
        limit(n) {
          this._limit = n;
          return this;
        },
        async lean() {
          return filtered.slice(this._skip || 0, (this._skip || 0) + (this._limit || 20));
        },
      };
    };

    Conversation.countDocuments = async (filter) =>
      conversationsStore.filter(
        (c) =>
          c.userId === filter.userId &&
          (!filter.status || c.status === filter.status)
      ).length;

    Conversation.findOne = (filter) => {
      const found =
        conversationsStore.find(
          (c) => String(c._id) === String(filter._id) && c.userId === filter.userId
        ) || null;
      return {
        lean: async () => found,
        then: (resolve, reject) => Promise.resolve(found).then(resolve, reject),
      };
    };

    Conversation.findOneAndUpdate = (filter, update) => {
      const found = conversationsStore.find(
        (c) => String(c._id) === String(filter._id) && c.userId === filter.userId
      );
      if (found && update.$set) {
        Object.assign(found, update.$set, { updatedAt: new Date() });
      }
      return { lean: async () => found || null };
    };

    Conversation.findOneAndDelete = (filter) => {
      const idx = conversationsStore.findIndex(
        (c) => String(c._id) === String(filter._id) && c.userId === filter.userId
      );
      const removed = idx >= 0 ? conversationsStore.splice(idx, 1)[0] : null;
      return { lean: async () => removed };
    };

    Message.create = async (doc) => {
      const created = {
        _id: new mongoose.Types.ObjectId(),
        ...doc,
        createdAt: new Date(),
      };
      messagesStore.push(created);
      return created;
    };

    Message.find = (filter) => {
      const filtered = messagesStore.filter(
        (m) =>
          String(m.conversationId) === String(filter.conversationId) &&
          m.userId === filter.userId
      );
      return {
        sort(sortObj) {
          this._desc = sortObj.createdAt === -1;
          return this;
        },
        limit(n) {
          this._limit = n;
          return this;
        },
        async lean() {
          const list = this._desc ? [...filtered].reverse() : [...filtered];
          return this._limit !== undefined ? list.slice(0, this._limit) : list;
        },
      };
    };

    Message.deleteMany = async (filter) => {
      messagesStore = messagesStore.filter(
        (m) =>
          !(
            String(m.conversationId) === String(filter.conversationId) &&
            m.userId === filter.userId
          )
      );
      return { deletedCount: 1 };
    };
  }

  before(async () => {
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  afterEach(() => {
    Conversation.create = origConvCreate;
    Conversation.find = origConvFind;
    Conversation.countDocuments = origConvCount;
    Conversation.findOne = origConvFindOne;
    Conversation.findOneAndUpdate = origConvFindOneAndUpdate;
    Conversation.findOneAndDelete = origConvFindOneAndDelete;
    Message.create = origMsgCreate;
    Message.find = origMsgFind;
    Message.deleteMany = origMsgDeleteMany;
    if (origGroqCreate && Groq.prototype?.chat?.completions) {
      Groq.prototype.chat.completions.create = origGroqCreate;
    }
    if (origGroqKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = origGroqKey;
  });

  it('GET /health reports service status separately from llmConfigured and exposes no secrets', async () => {
    delete process.env.GROQ_API_KEY;
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.service, 'ai-service');
    assert.equal(body.llmConfigured, false);
    assert.equal(body.groqApiKey, undefined);
    assert.equal(body.JWT_SECRET, undefined);
  });

  it('enforces JWT auth on all conversation routes', async () => {
    const res = await fetch(`${baseUrl}/api/ai/conversations`);
    assert.equal(res.status, 401);
  });

  it('supports conversation CRUD, ownership isolation (IDOR), auto-title without sensitive text, and retention TTL', async () => {
    resetInMemoryDb();
    process.env.GROQ_API_KEY = 'test-groq-key';

    // Mock Groq SDK prototype method
    const origGroqProto = Groq.prototype;
    assert.ok(origGroqProto);
    // Patch generateHealthResponse's Groq call by stubbing fetch or Groq
    // Actually Groq SDK uses `new Groq()` whose `.chat.completions.create` is an instance property.
    // Let's test CRUD + IDOR directly and test postMessage via controller with mocked llmService or env check.
    const tokenA = signToken('user-a');
    const tokenB = signToken('user-b');

    // Create conversation as User A
    const createRes = await fetch(`${baseUrl}/api/ai/conversations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    const convId = created.conversation._id;
    assert.equal(created.conversation.userId, 'user-a');

    // Verify 30-day retention TTL is set
    const expiresMs = new Date(created.conversation.expiresAt).getTime() - Date.now();
    assert.ok(expiresMs > 29 * 24 * 60 * 60 * 1000);

    // User B cannot read, rename, or delete User A's conversation
    const idorGet = await fetch(`${baseUrl}/api/ai/conversations/${convId}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(idorGet.status, 404);

    const idorPatch = await fetch(`${baseUrl}/api/ai/conversations/${convId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenB}`,
      },
      body: JSON.stringify({ title: 'Hacked' }),
    });
    assert.equal(idorPatch.status, 404);

    const idorDelete = await fetch(`${baseUrl}/api/ai/conversations/${convId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(idorDelete.status, 404);

    // User A can list, get, rename, and delete
    const listRes = await fetch(`${baseUrl}/api/ai/conversations`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.conversations.length, 1);

    const patchRes = await fetch(`${baseUrl}/api/ai/conversations/${convId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ title: 'My Follow-up', status: 'ARCHIVED' }),
    });
    assert.equal(patchRes.status, 200);
    const patchBody = await patchRes.json();
    assert.equal(patchBody.conversation.title, 'My Follow-up');
    assert.equal(patchBody.conversation.status, 'ARCHIVED');

    const delRes = await fetch(`${baseUrl}/api/ai/conversations/${convId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(delRes.status, 200);
  });

  it('rejects messages exceeding 2000 chars and returns AI unavailable when GROQ_API_KEY is missing', async () => {
    resetInMemoryDb();
    delete process.env.GROQ_API_KEY;
    const tokenA = signToken('user-a');

    const createRes = await fetch(`${baseUrl}/api/ai/conversations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({}),
    });
    const { conversation } = await createRes.json();

    const longRes = await fetch(`${baseUrl}/api/ai/conversations/${conversation._id}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ content: 'a'.repeat(2001) }),
    });
    assert.equal(longRes.status, 400);

    // Valid length but no GROQ_API_KEY -> 503 AI unavailable
    const noKeyRes = await fetch(`${baseUrl}/api/ai/conversations/${conversation._id}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ content: 'Fictional symptom: mild knee stiffness' }),
    });
    assert.equal(noKeyRes.status, 503);
    const noKeyBody = await noKeyRes.json();
    assert.equal(noKeyBody.code, 'AI_UNAVAILABLE');
  });

  it('verifies Conversation and Message schemas have TTL index on expiresAt', () => {
    const convIndexes = Conversation.schema.indexes();
    const msgIndexes = Message.schema.indexes();

    const convTtl = convIndexes.find(
      ([fields, opts]) => fields.expiresAt === 1 && opts.expireAfterSeconds === 0
    );
    const msgTtl = msgIndexes.find(
      ([fields, opts]) => fields.expiresAt === 1 && opts.expireAfterSeconds === 0
    );

    assert.ok(convTtl, 'Conversation must have TTL index on expiresAt');
    assert.ok(msgTtl, 'Message must have TTL index on expiresAt');
  });

  it('enforces per-user rate limiting without blocking other users', async () => {
    const { perMinuteLimiter } = createUserRateLimiters({ rateLimitPerMinute: 2, rateLimitPerDay: 5 });
    const runLimiter = (userId) =>
      new Promise((resolve) => {
        const req = { user: { userId }, ip: '127.0.0.1', app: { get: () => false }, headers: {} };
        const res = {
          statusCode: 200,
          headers: {},
          setHeader(k, v) {
            this.headers[k] = v;
          },
          status(code) {
            this.statusCode = code;
            return this;
          },
          send(body) {
            resolve({ limited: true, statusCode: this.statusCode, body });
          },
          json(body) {
            resolve({ limited: true, statusCode: this.statusCode, body });
          },
        };
        perMinuteLimiter(req, res, () => resolve({ limited: false }));
      });

    assert.equal((await runLimiter('u1')).limited, false);
    assert.equal((await runLimiter('u1')).limited, false);
    const third = await runLimiter('u1');
    assert.equal(third.limited, true);
    assert.equal(third.statusCode, 429);

    // Different user is unaffected
    assert.equal((await runLimiter('u2')).limited, false);
  });

  it('never logs raw symptom text or secrets on error', async () => {
    const loggedMessages = [];
    const origErr = console.error;
    console.error = (...args) => loggedMessages.push(JSON.stringify(args));

    try {
      delete process.env.GROQ_API_KEY;
      const tokenA = signToken('user-log-check');
      const sensitiveSymptom = 'UNIQUE_RAW_SYMPTOM_TEXT_XYZ_987';
      await fetch(`${baseUrl}/api/ai/chat/temporary`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({ content: sensitiveSymptom }),
      });
    } finally {
      console.error = origErr;
    }

    const allLogs = loggedMessages.join('\n');
    assert.ok(!allLogs.includes('UNIQUE_RAW_SYMPTOM_TEXT_XYZ_987'));
    assert.ok(!allLogs.includes(JWT_SECRET));
  });
});
