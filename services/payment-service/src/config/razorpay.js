const Razorpay = require('razorpay');

let cachedClient = null;
let cachedKeyId = null;
let cachedKeySecret = null;

/**
 * Returns a configured Razorpay SDK instance using environment variables.
 * Never logs or exposes the Key Secret.
 */
function getRazorpayClient() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    const err = new Error('Razorpay API credentials are not configured on the server.');
    err.statusCode = 503;
    err.code = 'RAZORPAY_NOT_CONFIGURED';
    throw err;
  }

  if (!cachedClient || cachedKeyId !== keyId || cachedKeySecret !== keySecret) {
    cachedClient = new Razorpay({
      key_id: keyId,
      key_secret: keySecret,
    });
    cachedKeyId = keyId;
    cachedKeySecret = keySecret;
  }

  return cachedClient;
}

function getRazorpayKeyId() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  if (!keyId) {
    const err = new Error('Razorpay Key ID is not configured on the server.');
    err.statusCode = 503;
    err.code = 'RAZORPAY_NOT_CONFIGURED';
    throw err;
  }
  return keyId;
}

module.exports = {
  getRazorpayClient,
  getRazorpayKeyId,
};
