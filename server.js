const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const wa = require("./whatsappClient");
const botLogic = require("./botLogic");
const leadStore = require("./leadStore");
const catalogStore = require("./catalogStore");
const razorpay = require("./razorpayClient");
const deliveryPage = require("./deliveryPage");

// Lightweight .env loader (no extra dependency needed)
function loadEnvFile() {
  const envPath = path.join(__dirname, ".env");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const val = trimmed.slice(eqIndex + 1).trim();
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadEnvFile();

const app = express();

// Capture raw body for optional Meta X-Hub-Signature-256 verification
app.use(
  express.json({
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  })
);

function verifyMetaSignature(req) {
  const appSecret = process.env.APP_SECRET;
  if (!appSecret) return true; // Skip if not configured

  const signature = req.headers["x-hub-signature-256"];
  if (!signature || !req.rawBody) return false;

  const expected =
    "sha256=" + crypto.createHmac("sha256", appSecret).update(req.rawBody).digest("hex");

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

// Health check (for Render / UptimeRobot keep-alive)
app.get("/health", (_req, res) => {
  res.status(200).json({ status: "ok", service: "retail-whatsapp-bot" });
});

// View captured leads locally
app.get("/leads", (_req, res) => {
  res.status(200).json({ count: leadStore.getLeads().length, leads: leadStore.getLeads() });
});

// View captured orders locally
app.get("/orders", (_req, res) => {
  res.status(200).json({ count: leadStore.getOrders().length, orders: leadStore.getOrders() });
});

// View live catalog with stock qty & pricing
app.get("/catalog", async (_req, res) => {
  const catalog = await catalogStore.getCatalog();
  res.status(200).json(catalog);
});

function resolveDeliveryPerson(pin) {
  const provided = String(pin || "").trim();
  if (!provided) return null;

  const list = process.env.DELIVERY_PERSONS || "";
  if (list.trim()) {
    for (const entry of list.split(",")) {
      const [code, ...nameParts] = entry.split(":");
      const cleanCode = String(code || "").trim();
      const name = nameParts.join(":").trim() || "Delivery Staff";
      if (cleanCode && cleanCode === provided) {
        return { code: cleanCode, name };
      }
    }
    return null;
  }

  const fallbackPin = process.env.DELIVERY_PIN || "1234";
  if (provided === fallbackPin) {
    return { code: fallbackPin, name: "Delivery Staff" };
  }
  return null;
}

// Mobile Delivery Boy Portal (PIN-protected, supports individual codes)
app.get("/delivery", async (req, res) => {
  const providedPin = String(req.query.pin || "").trim();

  if (!providedPin) {
    return res.status(200).send(deliveryPage.renderPinPrompt());
  }
  const person = resolveDeliveryPerson(providedPin);
  if (!person) {
    return res.status(401).send(deliveryPage.renderPinPrompt("Incorrect code. Please try again."));
  }

  const forceRefresh = req.query.refresh === "1";
  const orders = await leadStore.getLiveOrders(forceRefresh);
  res.set("Cache-Control", "no-store");
  res.status(200).send(deliveryPage.renderDeliveryDashboard(orders, providedPin, person.name));
});

app.post("/delivery/update", async (req, res) => {
  const { pin, orderId, phone, status } = req.body || {};
  const person = resolveDeliveryPerson(pin);
  if (!person) {
    return res.status(401).json({ error: "Invalid delivery code" });
  }
  if (!orderId || !["OUT_FOR_DELIVERY", "DELIVERED"].includes(status)) {
    return res.status(400).json({ error: "Invalid orderId or status" });
  }

  const deliveredBy = `${person.name} (${person.code})`;
  const cleanPhone = String(phone || "").replace(/[^\d]/g, "");
  const workPromise = (async () => {
    await leadStore.updateOrderStatus(orderId, status, deliveredBy);
    if (cleanPhone) {
      const msg =
        status === "OUT_FOR_DELIVERY"
          ? `🚚 *Out for Delivery!*\nYour order *${orderId}* is on the way (${person.name}). Please keep your phone reachable!`
          : `✅ *Order Delivered! (${orderId})*\nDelivered by ${person.name}. Thank you for shopping with us! Reply *Hi* anytime to order again.`;
      await wa.sendText(cleanPhone, msg);
    }
  })().catch((err) => {
    console.warn("[Delivery Background Sync Error]", err.message);
  });

  // In local tests without Google Sheets, await briefly so test assertions see updated status immediately
  if (!process.env.GOOGLE_SHEETS_WEBHOOK_URL || !process.env.GOOGLE_SHEETS_WEBHOOK_URL.startsWith("https://")) {
    await workPromise;
  }

  res.status(200).json({ ok: true, orderId, status, deliveredBy });
});

// Send restock WhatsApp alerts to waiting subscribers (called by Google Sheets)
app.post("/restock-notify", async (req, res) => {
  const expectedToken = process.env.VERIFY_TOKEN || "my_retail_store_verify_token_123";
  const provided = req.body?.secret || req.headers["x-verify-token"];
  if (provided !== expectedToken) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const notifications = Array.isArray(req.body?.notifications) ? req.body.notifications : [];
  const notified = [];
  const failed = [];

  for (const n of notifications) {
    if (!n.phone || !n.productId || !n.productName) continue;
    const priceText = catalogStore.formatPrice(n.price || 0, "₹");
    const body =
      `🎉 *Back in Stock!*\n\n` +
      `*${n.productName}* is available again!\n` +
      `💰 *Price:* ${priceText} per ${n.unit || "pc"}\n` +
      `📦 *Available Qty:* ${n.qty}\n\n` +
      `Tap below to order before it sells out:`;

    try {
      await wa.sendButtons(String(n.phone), body, [
        { id: `item:${n.productId}`, title: "🛍️ Order Now" },
        { id: "btn_products", title: "📋 Full Catalog" },
      ]);
      notified.push({ rowIndex: n.rowIndex, phone: n.phone, productId: n.productId });
    } catch (err) {
      failed.push({ rowIndex: n.rowIndex, phone: n.phone, error: err.message });
    }
  }

  res.status(200).json({ notified, failed });
});

// Razorpay payment webhook (marks order PAID in Google Sheets & notifies customer)
app.post("/razorpay-webhook", async (req, res) => {
  const signature = req.headers["x-razorpay-signature"];
  if (!razorpay.verifyWebhookSignature(req.rawBody, signature)) {
    return res.status(401).json({ error: "Invalid Razorpay signature" });
  }

  res.status(200).json({ received: true });

  try {
    const event = req.body?.event;
    if (event !== "payment_link.paid") return;

    const pl = req.body?.payload?.payment_link?.entity || {};
    const payment = req.body?.payload?.payment?.entity || {};
    const orderId = pl.reference_id || pl.notes?.orderId || "";
    const phone = String(pl.notes?.phone || pl.customer?.contact || "").replace(/[^\d]/g, "");
    const paymentId = payment.id || "";

    if (orderId) {
      await leadStore.markOrderPaid(orderId, paymentId);
    }

    if (phone) {
      await wa.sendText(
        phone,
        `✅ *Payment Received for ${orderId}!*\nThank you for your payment${paymentId ? ` (Ref: ${paymentId})` : ""}. Your order is confirmed for dispatch!`
      );
    }
  } catch (err) {
    console.error("[Razorpay Webhook Error]", err);
  }
});

// 1. Meta Webhook Verification (GET /webhook)
app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  const verifyToken = process.env.VERIFY_TOKEN || "my_retail_store_verify_token_123";

  if (mode === "subscribe" && token === verifyToken) {
    console.log("[Webhook Verified]");
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

// 2. Meta Incoming Messages Webhook (POST /webhook)
app.post("/webhook", async (req, res) => {
  if (!verifyMetaSignature(req)) {
    return res.sendStatus(401);
  }

  // Acknowledge Meta immediately to prevent retries
  res.sendStatus(200);

  try {
    const body = req.body;
    if (body.object !== "whatsapp_business_account") return;

    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value || {};
        const messages = value.messages || [];
        const statuses = value.statuses || [];
        const contacts = value.contacts || [];

        for (const st of statuses) {
          console.log(
            `[Webhook Status] to=${st.recipient_id} status=${st.status}`,
            st.errors ? JSON.stringify(st.errors) : ""
          );
        }

        for (const message of messages) {
          const from = message.from;
          const contact = contacts.find((c) => c.wa_id === from);
          const profileName = contact?.profile?.name || "";

          await wa.markAsRead(message.id).catch(() => {});
          await botLogic.handleIncomingMessage({ from, profileName, message });
        }
      }
    }
  } catch (err) {
    console.error("[Webhook Processing Error]", err);
  }
});

if (require.main === module) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => {
    console.log(`Retail WhatsApp Bot running on port ${port}`);
  });
}

module.exports = app;
