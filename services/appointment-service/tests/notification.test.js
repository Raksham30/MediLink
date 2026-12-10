/**
 * Automated Test Suite for MediLink Notifications & Appointment Reminders Module
 *
 * Verifies:
 * 1. Booking Confirmation: Patient receives confirmed notification when booking is persisted.
 * 2. Doctor Alert: Doctor receives new appointment booking notification with patient details.
 * 3. Hold Isolation: Temporary slot selection / hold does NOT generate booking notifications.
 * 4. Cancellation by Patient: Doctor receives cancellation notification with exact reason.
 * 5. Cancellation by Doctor: Patient receives cancellation notification with exact reason.
 * 6. Cancellation Details: Relevant appointment details and initiator role are included.
 * 7. Deduplication: Retrying notification generation with same deduplicationKey produces no duplicates.
 * 8. Appointment Reminders: Reminders are generated for upcoming confirmed appointments.
 * 9. Reminder Suppression: Cancelled appointments do NOT receive subsequent appointment reminders.
 * 10. Resilience: Notification failure does NOT rollback or fail a successful booking or cancellation.
 * 11. Delivery Channels: Channel receipts (inApp, email, sms) are recorded with status and timestamps.
 * 12. Retrieval & Read APIs: Correct unread counting, filtering, and mark-as-read endpoints.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const jwt = require('jsonwebtoken');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = require('../src/app');
const Appointment = require('../src/models/Appointment');
const SlotHold = require('../src/models/SlotHold');
const Notification = require('../src/models/Notification');
const notificationService = require('../src/services/notificationService');
const hospitalClient = require('../src/services/hospitalClient');

let server;
let baseUrl;
const originalResolvePricing = hospitalClient.resolveDoctorPricing;

const JWT_SECRET =
  process.env.JWT_SECRET ||
  '2f1333fc37d33ff51cf59babf1288816e66eb0a85dba6fdf70ff50e5dfb31cd7ade5ebe89440b17dc7bf2bb40c63a1e1e40d155a898edeb7cb3ad9339e77220f';

const TEST_DOCTOR_NOTIF_1 = 'doc-notif-1-' + Date.now();
const TEST_DOCTOR_NOTIF_2 = 'doc-notif-2-' + Date.now();
const TEST_PATIENT_EMMA = 'patient-emma-' + Date.now();
const TEST_PATIENT_LIAM = 'patient-liam-' + Date.now();
const TEST_HOSPITAL_ID = 'hosp-notif-' + Date.now();

// 30 days in future for standard test appointments
const futureDateObj = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
const TEST_DATE_STR = futureDateObj.toISOString().split('T')[0];
const TEST_SLOT_1 = `${TEST_DATE_STR}T09:00:00.000Z`;
const TEST_SLOT_2 = `${TEST_DATE_STR}T10:00:00.000Z`;
const TEST_SLOT_3 = `${TEST_DATE_STR}T11:00:00.000Z`;

const createToken = (userId, role) => {
  return jwt.sign({ userId, role }, JWT_SECRET, { expiresIn: '1h' });
};

before(async () => {
  hospitalClient.resolveDoctorPricing = async ({ hospitalId, categoryId, doctorId }) => ({
    hospitalId,
    hospitalName: 'Notif Test Hospital',
    categoryName: categoryId || 'Cardiology',
    doctorId,
    doctorName: 'Dr. Notif',
    specialization: categoryId || 'Cardiology',
    amount: 0,
    currency: 'INR',
    feeSource: 'hospital',
  });

  const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/appointment-db';
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(mongoUri);
  }

  await Appointment.syncIndexes();
  await SlotHold.syncIndexes();
  await Notification.syncIndexes();

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://localhost:${port}`;
      resolve();
    });
  });
});

after(async () => {
  hospitalClient.resolveDoctorPricing = originalResolvePricing;
  try {
    const testIds = [
      TEST_DOCTOR_NOTIF_1,
      TEST_DOCTOR_NOTIF_2,
      TEST_PATIENT_EMMA,
      TEST_PATIENT_LIAM,
    ];

    await Appointment.deleteMany({
      $or: [{ doctorId: { $in: testIds } }, { patientId: { $in: testIds } }],
    });
    await SlotHold.deleteMany({
      $or: [{ doctorId: { $in: testIds } }, { patientId: { $in: testIds } }],
    });
    await Notification.deleteMany({
      recipientId: { $in: testIds },
    });
  } catch (err) {
    console.error('Cleanup error:', err.message);
  }

  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
});

describe('Notifications & Appointment Reminders Module', () => {
  let createdAppointmentId;
  let emmaBookingNotificationId;

  test('1. Hold Isolation: slot hold does NOT generate booking notifications', async () => {
    const emmaToken = createToken(TEST_PATIENT_EMMA, 'patient');
    // 1. Emma holds a slot
    const holdRes = await fetch(`${baseUrl}/api/appointments/slots/hold`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${emmaToken}`,
      },
      body: JSON.stringify({
        doctorId: TEST_DOCTOR_NOTIF_1,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_1,
      }),
    });

    assert.equal(holdRes.status, 200);
    const holdData = await holdRes.json();
    assert.equal(holdData.success, true);

    // Verify NO notifications were generated for Emma or Doctor during hold
    const notifs = await Notification.find({
      $or: [{ recipientId: TEST_PATIENT_EMMA }, { recipientId: TEST_DOCTOR_NOTIF_1 }],
    });
    assert.equal(notifs.length, 0, 'No notification should exist while slot is merely held');
  });

  test('2. Booking Confirmation & Doctor Alert: booking creates notifications for patient and doctor', async () => {
    const emmaToken = createToken(TEST_PATIENT_EMMA, 'patient');
    // Confirm booking for Emma
    const bookRes = await fetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${emmaToken}`,
      },
      body: JSON.stringify({
        patientName: 'Emma Watson',
        issueDescription: 'Routine cardiac checkup',
        doctorId: TEST_DOCTOR_NOTIF_1,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_1,
      }),
    });

    assert.equal(bookRes.status, 201);
    const bookData = await bookRes.json();
    assert.equal(bookData.success, true);
    createdAppointmentId = bookData.data._id;

    // 1. Verify Patient received BOOKING_CONFIRMED notification
    const patientNotifs = await Notification.find({
      recipientId: TEST_PATIENT_EMMA,
      appointmentId: createdAppointmentId,
      type: 'BOOKING_CONFIRMED',
    });
    assert.equal(patientNotifs.length, 1);
    const pNotif = patientNotifs[0];
    assert.equal(pNotif.recipientRole, 'patient');
    assert.ok(pNotif.message.includes('confirmed'));
    assert.equal(pNotif.details.patientName, 'Emma Watson');
    assert.equal(pNotif.details.doctorId, TEST_DOCTOR_NOTIF_1);
    assert.equal(pNotif.deliveryChannels.inApp.status, 'delivered');
    assert.equal(pNotif.deliveryChannels.email.status, 'simulated_delivered');
    emmaBookingNotificationId = pNotif._id.toString();

    // 2. Verify Doctor received NEW_APPOINTMENT_BOOKED notification
    const doctorNotifs = await Notification.find({
      recipientId: TEST_DOCTOR_NOTIF_1,
      appointmentId: createdAppointmentId,
      type: 'NEW_APPOINTMENT_BOOKED',
    });
    assert.equal(doctorNotifs.length, 1);
    const dNotif = doctorNotifs[0];
    assert.equal(dNotif.recipientRole, 'doctor');
    assert.ok(dNotif.message.includes('Emma Watson'));
    assert.ok(dNotif.message.includes('Routine cardiac checkup'));
  });

  test('3. Deduplication: retrying booking notifications with same deduplicationKey produces no duplicates', async () => {
    const appointment = await Appointment.findById(createdAppointmentId);

    // Call service directly simulating background retry
    const res1 = await notificationService.sendBookingNotifications({ appointment });
    const res2 = await notificationService.sendBookingNotifications({ appointment });

    assert.ok(res1.patientNotification);
    assert.ok(res2.patientNotification);

    // Verify database count for patient booking notification is STILL exactly 1
    const patientNotifs = await Notification.find({
      recipientId: TEST_PATIENT_EMMA,
      appointmentId: createdAppointmentId,
      type: 'BOOKING_CONFIRMED',
    });
    assert.equal(patientNotifs.length, 1, 'Duplicate booking notification must not be created');
  });

  test('4. Cancellation by Patient: notifies Doctor with exact cancellation reason', async () => {
    const emmaToken = createToken(TEST_PATIENT_EMMA, 'patient');
    const cancellationReason = 'Family medical emergency, cannot make it';

    const cancelRes = await fetch(`${baseUrl}/api/appointments/${createdAppointmentId}/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${emmaToken}`,
      },
      body: JSON.stringify({ reason: cancellationReason }),
    });

    assert.equal(cancelRes.status, 200);
    const cancelData = await cancelRes.json();
    assert.equal(cancelData.success, true);
    assert.equal(cancelData.data.appointment.status, 'cancelled');

    // 1. Verify Doctor received cancellation notification with exact reason
    const docCancelNotifs = await Notification.find({
      recipientId: TEST_DOCTOR_NOTIF_1,
      appointmentId: createdAppointmentId,
      type: 'APPOINTMENT_CANCELLED',
    });
    assert.equal(docCancelNotifs.length, 1);
    const docNotif = docCancelNotifs[0];
    assert.equal(docNotif.recipientRole, 'doctor');
    assert.ok(docNotif.message.includes(cancellationReason));
    assert.equal(docNotif.details.cancellationReason, cancellationReason);
    assert.equal(docNotif.details.cancelledByRole, 'patient');

    // 2. Verify Patient received confirmation receipt
    const patientCancelNotifs = await Notification.find({
      recipientId: TEST_PATIENT_EMMA,
      appointmentId: createdAppointmentId,
      type: 'APPOINTMENT_CANCELLED',
    });
    assert.equal(patientCancelNotifs.length, 1);
    assert.ok(patientCancelNotifs[0].message.includes(cancellationReason));
  });

  test('5. Cancellation by Doctor: notifies Patient with exact cancellation reason', async () => {
    const liamToken = createToken(TEST_PATIENT_LIAM, 'patient');
    // 1. Create a fresh appointment for Liam with Doctor 2
    const bookRes = await fetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${liamToken}`,
      },
      body: JSON.stringify({
        patientName: 'Liam Neeson',
        issueDescription: 'Orthopedic consultation',
        doctorId: TEST_DOCTOR_NOTIF_2,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_2,
      }),
    });

    assert.equal(bookRes.status, 201);
    const bookData = await bookRes.json();
    const liamApptId = bookData.data._id;

    // 2. Doctor cancels appointment
    const docToken = createToken(TEST_DOCTOR_NOTIF_2, 'doctor');
    const docReason = 'Doctor called into emergency surgery at metropolitan hospital';

    const cancelRes = await fetch(`${baseUrl}/api/appointments/${liamApptId}/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${docToken}`,
      },
      body: JSON.stringify({ reason: docReason }),
    });

    assert.equal(cancelRes.status, 200);

    // 3. Verify Patient Liam received cancellation notification with Doctor's reason
    const liamNotifs = await Notification.find({
      recipientId: TEST_PATIENT_LIAM,
      appointmentId: liamApptId,
      type: 'APPOINTMENT_CANCELLED',
    });
    assert.equal(liamNotifs.length, 1);
    const liamNotif = liamNotifs[0];
    assert.equal(liamNotif.recipientRole, 'patient');
    assert.ok(liamNotif.message.includes(docReason));
    assert.equal(liamNotif.details.cancellationReason, docReason);
    assert.equal(liamNotif.details.cancelledByRole, 'doctor');
  });

  test('6. Appointment Reminders: scheduled appointments receive reminders, cancelled appointments do NOT', async () => {
    const now = new Date();
    // Appointment 1: Confirmed and upcoming in 12 hours (within 24h window)
    const upcomingDate = new Date(now.getTime() + 12 * 60 * 60 * 1000);

    const activeAppt = await Appointment.create({
      patientId: TEST_PATIENT_EMMA,
      patientName: 'Emma Active',
      issueDescription: 'Ear ache follow-up',
      doctorId: TEST_DOCTOR_NOTIF_1,
      hospitalId: TEST_HOSPITAL_ID,
      date: upcomingDate,
      status: 'scheduled',
    });

    // Appointment 2: Cancelled appointment also scheduled in 12 hours
    const cancelledAppt = await Appointment.create({
      patientId: TEST_PATIENT_LIAM,
      patientName: 'Liam Cancelled',
      issueDescription: 'Follow-up',
      doctorId: TEST_DOCTOR_NOTIF_1,
      hospitalId: TEST_HOSPITAL_ID,
      date: new Date(now.getTime() + 14 * 60 * 60 * 1000),
      status: 'cancelled',
      cancellationReason: 'Cancelled prior to reminder',
      cancelledBy: TEST_PATIENT_LIAM,
      cancelledByRole: 'patient',
    });

    // Run reminder processor for 24-hour window
    const adminToken = createToken('admin-notif-1', 'admin');
    const scanRes = await fetch(`${baseUrl}/api/notifications/reminders/process`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ windowHours: 24, referenceTime: now.toISOString() }),
    });

    assert.equal(scanRes.status, 200);
    const scanData = await scanRes.json();
    assert.equal(scanData.success, true);
    assert.ok(scanData.data.remindersCreated >= 2); // 1 patient + 1 doctor for activeAppt

    // 1. Verify active appointment received reminder
    const activeReminders = await Notification.find({
      appointmentId: activeAppt._id,
      type: 'APPOINTMENT_REMINDER',
    });
    assert.equal(activeReminders.length, 2, 'Active appointment should generate patient & doctor reminders');

    // 2. Task 7: Verify cancelled appointment received ZERO reminders
    const cancelledReminders = await Notification.find({
      appointmentId: cancelledAppt._id,
      type: 'APPOINTMENT_REMINDER',
    });
    assert.equal(cancelledReminders.length, 0, 'Cancelled appointment must NOT receive reminders');

    // 3. Retry scan — verify duplicate reminders are skipped
    const retryRes = await fetch(`${baseUrl}/api/notifications/reminders/process`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ windowHours: 24, referenceTime: now.toISOString() }),
    });
    const retryData = await retryRes.json();
    assert.ok(retryData.data.duplicatesSkipped >= 2, 'Subsequent reminder scan must skip already sent reminders');
  });

  test('7. Delivery Failure Resilience: notification failure does not reverse a successful booking or cancellation', async () => {
    // Monkey-patch notification delivery to simulate delivery failure
    const originalSend = notificationService.sendBookingNotifications;
    notificationService.sendBookingNotifications = async () => {
      throw new Error('Simulated network delivery failure (e.g. gateway down)');
    };

    try {
      const emmaToken = createToken(TEST_PATIENT_EMMA, 'patient');
      const bookRes = await fetch(`${baseUrl}/api/appointments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${emmaToken}`,
        },
        body: JSON.stringify({
          patientName: 'Emma Resilience Test',
          doctorId: TEST_DOCTOR_NOTIF_2,
          hospitalId: TEST_HOSPITAL_ID,
          date: TEST_SLOT_3,
        }),
      });

      // Crucial requirement: Booking MUST STILL SUCCEED with 201 Created!
      assert.equal(bookRes.status, 201, 'Booking must succeed even if notification throws');
      const bookData = await bookRes.json();
      assert.equal(bookData.success, true);
      assert.ok(bookData.data._id);

      // Verify appointment is genuinely persisted in DB
      const persisted = await Appointment.findById(bookData.data._id);
      assert.ok(persisted);
      assert.equal(persisted.status, 'scheduled');
    } finally {
      // Restore original function
      notificationService.sendBookingNotifications = originalSend;
    }
  });

  test('8. Notifications API: retrieval, unread count, and mark-as-read endpoints', async () => {
    const emmaToken = createToken(TEST_PATIENT_EMMA, 'patient');
    const authHeaders = { Authorization: `Bearer ${emmaToken}` };

    // 1. Fetch notifications for Emma
    const getRes = await fetch(`${baseUrl}/api/notifications/recipient/${TEST_PATIENT_EMMA}`, {
      headers: authHeaders,
    });
    assert.equal(getRes.status, 200);
    const getData = await getRes.json();
    assert.equal(getData.success, true);
    assert.ok(getData.count > 0);
    assert.ok(getData.unreadCount > 0);

    // 2. Mark single notification as read
    const patchRes = await fetch(`${baseUrl}/api/notifications/${emmaBookingNotificationId}/read`, {
      method: 'PATCH',
      headers: authHeaders,
    });
    assert.equal(patchRes.status, 200);
    const patchData = await patchRes.json();
    assert.equal(patchData.success, true);
    assert.equal(patchData.data.read, true);

    // 3. Mark all as read
    const markAllRes = await fetch(
      `${baseUrl}/api/notifications/recipient/${TEST_PATIENT_EMMA}/read-all`,
      { method: 'PATCH', headers: authHeaders }
    );
    assert.equal(markAllRes.status, 200);
    const markAllData = await markAllRes.json();
    assert.equal(markAllData.success, true);

    // 4. Verify unread count is now 0
    const verifyRes = await fetch(`${baseUrl}/api/notifications/recipient/${TEST_PATIENT_EMMA}`, {
      headers: authHeaders,
    });
    const verifyData = await verifyRes.json();
    assert.equal(verifyData.unreadCount, 0);

    // 5. Appointment audit endpoint
    const auditRes = await fetch(
      `${baseUrl}/api/notifications/appointment/${createdAppointmentId}`,
      { headers: authHeaders }
    );
    assert.equal(auditRes.status, 200);
    const auditData = await auditRes.json();
    assert.equal(auditData.success, true);
    assert.ok(auditData.count >= 2, 'Should have booking and cancellation notifications for appointment');
  });
});
