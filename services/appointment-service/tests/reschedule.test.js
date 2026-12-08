const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const app = require('../src/app');
const Appointment = require('../src/models/Appointment');
const SlotHold = require('../src/models/SlotHold');

const JWT_SECRET =
  process.env.JWT_SECRET ||
  '2f1333fc37d33ff51cf59babf1288816e66eb0a85dba6fdf70ff50e5dfb31cd7ade5ebe89440b17dc7bf2bb40c63a1e1e40d155a898edeb7cb3ad9339e77220f';

function signToken(userId, role) {
  return jwt.sign({ userId, role }, JWT_SECRET, { expiresIn: '1h' });
}

describe('Appointment Service — Reschedule Endpoint', () => {
  let server;
  let baseUrl;

  const origStartSession = mongoose.startSession;
  const origApptFindById = Appointment.findById;
  const origApptFindOne = Appointment.findOne;
  const origApptFindOneAndUpdate = Appointment.findOneAndUpdate;
  const origHoldFindOne = SlotHold.findOne;
  const origHoldUpdateMany = SlotHold.updateMany;

  before(async () => {
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  afterEach(() => {
    mongoose.startSession = origStartSession;
    Appointment.findById = origApptFindById;
    Appointment.findOne = origApptFindOne;
    Appointment.findOneAndUpdate = origApptFindOneAndUpdate;
    SlotHold.findOne = origHoldFindOne;
    SlotHold.updateMany = origHoldUpdateMany;
  });

  it('rejects unauthorized users (403) and moves scheduled appointment to a valid future slot (200)', async () => {
    const apptId = new mongoose.Types.ObjectId();
    const oldDate = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
    const newDate = new Date(Date.now() + 12 * 24 * 60 * 60 * 1000);

    mongoose.startSession = async () => {
      throw new Error('No replica set in unit test');
    };
    Appointment.findById = async () => ({
      _id: apptId,
      bookedByUserId: 'pat-1',
      patientId: 'pat-1',
      doctorId: 'doc-1',
      status: 'scheduled',
      date: oldDate,
    });
    Appointment.findOne = async () => null;
    SlotHold.findOne = async () => null;
    Appointment.findOneAndUpdate = async () => ({
      _id: apptId,
      bookedByUserId: 'pat-1',
      doctorId: 'doc-1',
      status: 'scheduled',
      date: newDate,
    });
    SlotHold.updateMany = async () => ({ modifiedCount: 1 });

    // Unauthorized user blocked
    const forbiddenRes = await fetch(`${baseUrl}/api/appointments/${apptId}/reschedule`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${signToken('pat-other', 'patient')}`,
      },
      body: JSON.stringify({ newDate: newDate.toISOString() }),
    });
    assert.equal(forbiddenRes.status, 403);

    // Owner reschedules cleanly
    const okRes = await fetch(`${baseUrl}/api/appointments/${apptId}/reschedule`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${signToken('pat-1', 'patient')}`,
      },
      body: JSON.stringify({ newDate: newDate.toISOString() }),
    });
    assert.equal(okRes.status, 200);
    const body = await okRes.json();
    assert.equal(body.success, true);
    assert.equal(new Date(body.data.date).toISOString(), newDate.toISOString());
  });
});
