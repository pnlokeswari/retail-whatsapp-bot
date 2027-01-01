const crypto = require("crypto");

function getConfig() {
  return {
    keyId: process.env.RAZORPAY_KEY_ID || "",
    keySecret: process.env.RAZORPAY_KEY_SECRET || "",
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || "",
  };
}

function isConfigured() {
  const { keyId, keySecret } = getConfig();
  return Boolean(keyId && keySecret && !keyId.startsWith("your_"));
}

async function createPaymentLink({ orderId, amountInr, customerName, phone }) {
  if (!isConfigured()) return null;

  const { keyId, keySecret } = getConfig();
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const cleanPhone = String(phone || "").replace(/[^\d]/g, "");

  const payload = {
    amount: Math.round(Number(amountInr) * 100), // Razorpay uses paise
    currency: "INR",
    accept_partial: false,
    reference_id: orderId,
    description: `Store Order ${orderId}`,
    customer: {
      name: customerName || "Customer",
      contact: cleanPhone ? `+${cleanPhone}` : undefined,
    },
    notify: { sms: false, email: false },
    reminder_enable: false,
    notes: {
      orderId,
      phone: cleanPhone,
    },
  };

  const res = await fetch("https://api.razorpay.com/v1/payment_links", {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  if (!res.ok) {
    console.error("[Razorpay Error]", res.status, JSON.stringify(data));
    throw new Error(data?.error?.description || `Razorpay error ${res.status}`);
  }

  return {
    id: data.id,
    shortUrl: data.short_url,
  };
}

function verifyWebhookSignature(rawBody, signature) {
  const { webhookSecret } = getConfig();
  if (!webhookSecret) return true; // Skip only if secret not set
  if (!signature || !rawBody) return false;

  const expected = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");

  const sigBuf = Buffer.from(String(signature));
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

module.exports = {
  isConfigured,
  createPaymentLink,
  verifyWebhookSignature,
};
