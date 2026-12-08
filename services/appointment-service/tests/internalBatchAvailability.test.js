const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const app = require('../src/app');
const Appointment = require('../src/models/Appointment');
const SlotHold = require('../src/models/SlotHold');

const INTERNAL_SECRET =
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

describe('Appointment Service — Internal Batch Availability', () => {
  let server;
  let baseUrl;

  const origApptFind = Appointment.find;
  const origHoldFind = SlotHold.find;

  before(async () => {
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  afterEach(() => {
    Appointment.find = origApptFind;
    SlotHold.find = origHoldFind;
  });

  it('rejects calls without x-internal-secret', async () => {
    const res = await fetch(`${baseUrl}/internal/appointments/availability/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ doctorIds: ['doc-1'] }),
    });
    assert.equal(res.status, 401);
  });

  it('computes earliest available slots across batch without creating slot docs or holds', async () => {
    Appointment.find = () => ({
      select: () => ({ lean: async () => [] }),
    });
    SlotHold.find = () => ({
      select: () => ({ lean: async () => [] }),
    });

    const res = await fetch(`${baseUrl}/internal/appointments/availability/batch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': INTERNAL_SECRET,
      },
      body: JSON.stringify({ doctorIds: ['doc-1', 'doc-2'], daysAhead: 3 }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(body.availability['doc-1']);
    assert.ok(body.availability['doc-2']);
    assert.ok(body.availability['doc-1'].datetime);
    assert.equal(typeof body.availability['doc-1'].daysFromToday, 'number');
  });
});
