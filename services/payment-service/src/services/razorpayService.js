const { getRazorpayClient, getRazorpayKeyId } = require('../config/razorpay');

/**
 * Thin wrapper around the official Razorpay Node.js SDK.
 * Exporting methods on an object makes external API calls easy to mock in automated tests.
 */
const razorpayService = {
  getKeyId() {
    return getRazorpayKeyId();
  },

  async createOrder({ amount, currency = 'INR', receipt, notes = {} }) {
    const client = getRazorpayClient();
    return client.orders.create({
      amount,
      currency,
      receipt,
      notes,
    });
  },

  async findOrderByReceipt(receipt) {
    const client = getRazorpayClient();
    const res = await client.orders.all({ receipt, count: 1 });
    if (res && Array.isArray(res.items) && res.items.length > 0) {
      return res.items[0];
    }
    return null;
  },

  async fetchOrder(orderId) {
    const client = getRazorpayClient();
    return client.orders.fetch(orderId);
  },

  async fetchPayment(paymentId) {
    const client = getRazorpayClient();
    return client.payments.fetch(paymentId);
  },

  async refundPayment(paymentId, { amount, notes = {} } = {}) {
    const client = getRazorpayClient();
    const payload = { notes };
    if (amount !== undefined && amount !== null) {
      payload.amount = amount;
    }
    return client.payments.refund(paymentId, payload);
  },
};

module.exports = razorpayService;
