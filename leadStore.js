const fs = require("fs");
const path = require("path");

const LEADS_JSON_PATH = path.join(__dirname, "leads.json");
const LEADS_CSV_PATH = path.join(__dirname, "leads.csv");
const ORDERS_JSON_PATH = path.join(__dirname, "orders.json");
const ORDERS_CSV_PATH = path.join(__dirname, "orders.csv");

function ensureFiles() {
  if (!fs.existsSync(LEADS_JSON_PATH)) {
    fs.writeFileSync(LEADS_JSON_PATH, "[]", "utf8");
  }
  if (!fs.existsSync(LEADS_CSV_PATH)) {
    fs.writeFileSync(
      LEADS_CSV_PATH,
      "timestamp,phone,profileName,customerName,requirement,preferredTime,source,productId,status\n",
      "utf8"
    );
  }
  if (!fs.existsSync(ORDERS_JSON_PATH)) {
    fs.writeFileSync(ORDERS_JSON_PATH, "[]", "utf8");
  }
  if (!fs.existsSync(ORDERS_CSV_PATH)) {
    fs.writeFileSync(
      ORDERS_CSV_PATH,
      "orderId,timestamp,phone,customerName,deliveryNote,itemsSummary,totalAmount,status\n",
      "utf8"
    );
  }
}

function escapeCsv(value) {
  const str = String(value ?? "").replace(/"/g, '""');
  return `"${str}"`;
}

async function syncToGoogleSheets(payload) {
  const sheetsUrl = process.env.GOOGLE_SHEETS_WEBHOOK_URL;
  if (!sheetsUrl || !sheetsUrl.startsWith("https://")) return;

  try {
    await fetch(sheetsUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    console.error("[Google Sheets Sync Error]", err.message);
  }
}

async function saveLead(lead) {
  ensureFiles();

  const record = {
    type: "lead",
    timestamp: new Date().toISOString(),
    phone: lead.phone || "",
    profileName: lead.profileName || "",
    customerName: lead.customerName || "",
    requirement: lead.requirement || "",
    preferredTime: lead.preferredTime || "Anytime",
    source: lead.source || "WhatsApp Bot",
    productId: lead.productId || "",
    status: lead.status || "NEW",
  };

  const existing = JSON.parse(fs.readFileSync(LEADS_JSON_PATH, "utf8"));
  existing.push(record);
  fs.writeFileSync(LEADS_JSON_PATH, JSON.stringify(existing, null, 2), "utf8");

  const csvRow =
    [
      escapeCsv(record.timestamp),
      escapeCsv(record.phone),
      escapeCsv(record.profileName),
      escapeCsv(record.customerName),
      escapeCsv(record.requirement),
      escapeCsv(record.preferredTime),
      escapeCsv(record.source),
      escapeCsv(record.productId),
      escapeCsv(record.status),
    ].join(",") + "\n";
  fs.appendFileSync(LEADS_CSV_PATH, csvRow, "utf8");

  await syncToGoogleSheets(record);
  return record;
}

async function saveOrder(order) {
  ensureFiles();

  const orders = JSON.parse(fs.readFileSync(ORDERS_JSON_PATH, "utf8"));
  const dateTag = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const rand = Math.floor(1000 + Math.random() * 9000);
  const orderId = order.orderId || `ORD-${dateTag}-${rand}`;

  const itemsSummary = (order.items || [])
    .map((i) => `${i.name} x${i.qty} (₹${i.price * i.qty})`)
    .join("; ");

  const record = {
    type: "order",
    orderId,
    timestamp: new Date().toISOString(),
    phone: order.phone || "",
    profileName: order.profileName || "",
    customerName: order.customerName || "",
    deliveryNote: order.deliveryNote || "Store Pickup / Call to confirm",
    items: order.items || [],
    itemsSummary,
    totalAmount: Number(order.totalAmount) || 0,
    status: "NEW",
    source: "WhatsApp Catalog Bot",
  };

  orders.push(record);
  fs.writeFileSync(ORDERS_JSON_PATH, JSON.stringify(orders, null, 2), "utf8");

  const csvRow =
    [
      escapeCsv(record.orderId),
      escapeCsv(record.timestamp),
      escapeCsv(record.phone),
      escapeCsv(record.customerName),
      escapeCsv(record.deliveryNote),
      escapeCsv(record.itemsSummary),
      escapeCsv(record.totalAmount),
      escapeCsv(record.status),
    ].join(",") + "\n";
  fs.appendFileSync(ORDERS_CSV_PATH, csvRow, "utf8");

  await syncToGoogleSheets(record);
  return record;
}

function getLeads() {
  ensureFiles();
  return JSON.parse(fs.readFileSync(LEADS_JSON_PATH, "utf8"));
}

function getOrders() {
  ensureFiles();
  return JSON.parse(fs.readFileSync(ORDERS_JSON_PATH, "utf8"));
}

async function markOrderPaid(orderId, paymentId = "") {
  ensureFiles();
  const orders = JSON.parse(fs.readFileSync(ORDERS_JSON_PATH, "utf8"));
  const target = orders.find((o) => o.orderId === orderId);
  if (target) {
    target.status = "PAID";
    target.paymentId = paymentId;
    fs.writeFileSync(ORDERS_JSON_PATH, JSON.stringify(orders, null, 2), "utf8");
  }

  await syncToGoogleSheets({
    type: "payment_update",
    orderId,
    paymentId,
    status: "PAID",
    timestamp: new Date().toISOString(),
  });
  return target || { orderId, status: "PAID", paymentId };
}

let cachedOrders = null;
let cachedOrdersAt = 0;
const ORDERS_CACHE_TTL_MS = 10 * 1000;

async function getLiveOrders(forceRefresh = false) {
  if (!forceRefresh && cachedOrders && Date.now() - cachedOrdersAt < ORDERS_CACHE_TTL_MS) {
    return cachedOrders;
  }

  const local = getOrders().slice().reverse();
  const sheetsUrl = process.env.GOOGLE_SHEETS_WEBHOOK_URL;
  if (!sheetsUrl || !sheetsUrl.startsWith("https://")) {
    return local;
  }
  try {
    const res = await fetch(`${sheetsUrl}?action=orders`, { method: "GET" });
    if (!res.ok) return cachedOrders || local;
    const data = await res.json();
    if (Array.isArray(data?.orders)) {
      cachedOrders = data.orders;
      cachedOrdersAt = Date.now();
      return data.orders;
    }
  } catch (err) {
    console.warn("[Live Orders Fallback]", err.message);
  }
  return cachedOrders || local;
}

function formatIstTimestamp(date = new Date()) {
  return date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }) + " IST";
}

async function updateOrderStatus(orderId, status, deliveredBy = "") {
  ensureFiles();
  const deliveredAt = status === "DELIVERED" ? formatIstTimestamp() : "";
  const orders = JSON.parse(fs.readFileSync(ORDERS_JSON_PATH, "utf8"));
  const target = orders.find((o) => o.orderId === orderId);
  if (target) {
    target.status = status;
    if (deliveredAt) target.deliveredAt = deliveredAt;
    if (deliveredBy) target.deliveredBy = deliveredBy;
    fs.writeFileSync(ORDERS_JSON_PATH, JSON.stringify(orders, null, 2), "utf8");
  }

  if (Array.isArray(cachedOrders)) {
    const cachedTarget = cachedOrders.find((o) => o.orderId === orderId);
    if (cachedTarget) {
      cachedTarget.status = status;
      if (deliveredAt) cachedTarget.deliveredAt = deliveredAt;
      if (deliveredBy) cachedTarget.deliveredBy = deliveredBy;
      cachedOrdersAt = Date.now();
    }
  }

  await syncToGoogleSheets({
    type: "status_update",
    orderId,
    status,
    deliveredAt,
    deliveredBy,
    timestamp: new Date().toISOString(),
  });
  return target || { orderId, status, deliveredAt, deliveredBy };
}

async function findCustomerProfile(phone) {
  const clean = String(phone || "").replace(/[^\d]/g, "");
  if (!clean) return null;

  const orders = await getLiveOrders();
  const match = orders.find((o) => String(o.phone || "").replace(/[^\d]/g, "") === clean && o.customerName);
  if (match) {
    return {
      customerName: String(match.customerName).trim(),
      lastDeliveryNote: String(match.deliveryNote || "").trim(),
      isReturning: true,
    };
  }

  const leads = getLeads();
  for (let i = leads.length - 1; i >= 0; i--) {
    if (String(leads[i].phone || "").replace(/[^\d]/g, "") === clean && leads[i].customerName) {
      return {
        customerName: String(leads[i].customerName).trim(),
        lastDeliveryNote: "",
        isReturning: true,
      };
    }
  }
  return null;
}

module.exports = {
  saveLead,
  saveOrder,
  getLeads,
  getOrders,
  getLiveOrders,
  findCustomerProfile,
  markOrderPaid,
  updateOrderStatus,
};
