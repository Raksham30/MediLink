const { timingSafeEqual } = require('node:crypto');
const User = require('../models/User');

async function reviewIdentity(req, res, next) {
  const secret = process.env.INTERNAL_SERVICE_SECRET || process.env.INTERNAL_API_KEY;
  const provided = Buffer.from(req.get('x-internal-secret') || '');
  const expected = Buffer.from(secret || '');
  if (!secret || provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return res.sendStatus(403);
  }
  if (!/^[a-f0-9]{24}$/i.test(req.params.patientId)) return res.sendStatus(400);
  try {
    const user = await User.findOne({ _id: req.params.patientId, role: 'patient' }).select('name').lean();
    if (!user) return res.sendStatus(404);
    return res.json({ data: { displayName: user.name } });
  } catch (error) {
    next(error);
  }
}

module.exports = reviewIdentity;
