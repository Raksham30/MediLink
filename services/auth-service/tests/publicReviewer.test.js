const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = require('../src/app');
const User = require('../src/models/User');

const INTERNAL_SECRET =
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;

let server;
let baseUrl;
const createdUserIds = [];

async function fetchInternal(urlPath, { secret = INTERNAL_SECRET } = {}) {
  const headers = {};
  if (secret !== null) headers['x-internal-secret'] = secret;
  const res = await fetch(`${baseUrl}${urlPath}`, { headers });
  const body = await res.json();
  return { status: res.status, body };
}

before(async () => {
  const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/auth-db';
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(mongoUri);
  }
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (createdUserIds.length > 0) {
    await User.deleteMany({ _id: { $in: createdUserIds } });
  }
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
});

describe('Auth Service — Internal Public Reviewer Endpoint', () => {
  test('1. Rejects missing or invalid internal secret', async () => {
    const fakeId = new mongoose.Types.ObjectId().toString();
    const r1 = await fetchInternal(`/internal/users/${fakeId}/public-reviewer`, {
      secret: null,
    });
    assert.equal(r1.status, 401);

    const r2 = await fetchInternal(`/internal/users/${fakeId}/public-reviewer`, {
      secret: 'wrong-secret',
    });
    assert.equal(r2.status, 403);
  });

  test('2. Returns explicit publicDisplayName and avatarUrl without leaking private fields', async () => {
    const user = await User.create({
      name: 'Priya Sharma',
      publicDisplayName: 'Priya S. (Verified)',
      avatarUrl: 'https://cdn.example.com/priya.png',
      email: `priya-pub-${RUN_ID}@example.com`,
      password: 'Password123!',
      role: 'patient',
    });
    createdUserIds.push(user._id);

    const { status, body } = await fetchInternal(
      `/internal/users/${user._id}/public-reviewer`
    );
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(body.data).sort(), ['avatarUrl', 'displayName']);
    assert.equal(body.data.displayName, 'Priya S. (Verified)');
    assert.equal(body.data.avatarUrl, 'https://cdn.example.com/priya.png');
    assert.equal(body.data.email, undefined);
    assert.equal(body.data.password, undefined);
  });

  test('3. Uses consent-aware fallback (First + Last Initial) when publicDisplayName is empty', async () => {
    const user = await User.create({
      name: 'Rahul Verma',
      email: `rahul-pub-${RUN_ID}@example.com`,
      password: 'Password123!',
      role: 'patient',
    });
    createdUserIds.push(user._id);

    const { status, body } = await fetchInternal(
      `/internal/users/${user._id}/public-reviewer`
    );
    assert.equal(status, 200);
    assert.equal(body.data.displayName, 'Rahul V.');
    assert.equal(body.data.avatarUrl, '');
  });
});
