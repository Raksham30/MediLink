const Appointment = require('../models/Appointment');
const isId = (value) => typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);

const completedBooking = {
  status: 'completed',
  consultationId: { $type: 'string', $ne: '' },
  completedAt: { $type: 'date' },
  checkedInAt: { $type: 'date' },
  $expr: { $eq: ['$doctorId', '$completedBy'] },
  paymentStatus: 'paid',
  $or: [
    { amount: 0, paidAt: { $type: 'date' } },
    { amount: { $gt: 0 }, paymentId: { $type: 'string', $ne: '' } },
  ],
};

async function reviewEligibility(req, res, next) {
  try {
    const { patientId, before } = req.query;
    const { appointmentId } = req.params;
    if (!isId(patientId) || (appointmentId && !isId(appointmentId)) || (before !== undefined && !isId(before))) {
      return res.status(400).json({ message: 'Invalid review eligibility query.' });
    }
    const secret = process.env.INTERNAL_SERVICE_SECRET || process.env.INTERNAL_API_KEY;
    if (!secret) return res.status(503).json({ message: 'Review verification is unavailable.' });
    const filter = { ...completedBooking, patientId };
    if (appointmentId) filter._id = appointmentId;
    else if (before) filter._id = { $lt: before };
    const appointments = await Appointment.find(filter).select('doctorId hospitalId consultationId completedAt')
      .sort({ _id: -1 }).limit(100).lean();
    if (!appointments.length) return res.json({ data: [], next: null });

    const service = process.env.CONSULTATION_SERVICE_URL || 'http://localhost:5005';
    const response = await fetch(service + '/internal/consultations/review-verification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-internal-secret': secret },
      body: JSON.stringify({ patientId, appointmentIds: appointments.map((item) => String(item._id)) }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return res.status(503).json({ message: 'Review verification is unavailable.' });
    const { data } = await response.json();
    const finalized = new Map(data.map((item) => [item.appointmentId, item]));
    return res.json({
      data: appointments.filter((item) => {
        const record = finalized.get(String(item._id));
        return record && record.consultationId === item.consultationId && record.doctorId === item.doctorId;
      }).map((item) => ({
        appointmentId: String(item._id), doctorId: item.doctorId,
        hospitalId: item.hospitalId, completedAt: item.completedAt,
      })),
      next: appointments.length === 100 ? String(appointments.at(-1)._id) : null,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { completedBooking, reviewEligibility };
