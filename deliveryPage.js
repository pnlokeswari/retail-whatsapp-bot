function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderPinPrompt(errorMsg = "") {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Delivery Partner Login</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f3f4f6; margin: 0; padding: 24px; display: flex; justify-content: center; align-items: center; min-height: 90vh; }
    .card { background: #fff; padding: 24px; border-radius: 14px; box-shadow: 0 4px 16px rgba(0,0,0,0.08); width: 100%; max-width: 360px; text-align: center; }
    h1 { font-size: 20px; margin: 0 0 8px; color: #111827; }
    p { font-size: 14px; color: #6b7280; margin: 0 0 18px; }
    input { width: 100%; box-sizing: border-box; padding: 12px; font-size: 18px; text-align: center; border: 1px solid #d1d5db; border-radius: 10px; margin-bottom: 12px; letter-spacing: 4px; }
    button { width: 100%; padding: 12px; font-size: 16px; font-weight: 600; background: #059669; color: #fff; border: none; border-radius: 10px; cursor: pointer; }
    .err { color: #dc2626; font-size: 13px; margin-bottom: 12px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>🚚 Store Delivery Portal</h1>
    <p>Enter your Delivery PIN to view active orders</p>
    ${errorMsg ? `<div class="err">${escapeHtml(errorMsg)}</div>` : ""}
    <form method="GET" action="/delivery">
      <input type="password" name="pin" inputmode="numeric" placeholder="PIN" required />
      <button type="submit">Open Orders</button>
    </form>
  </div>
</body>
</html>`;
}

function renderDeliveryDashboard(orders, pin, personName = "") {
  const active = orders.filter((o) => o.status !== "DELIVERED");

  const renderCard = (o) => {
    const cleanPhone = String(o.phone || "").replace(/[^\d]/g, "");
    const badgeColor =
      o.status === "PAID"
        ? "#059669"
        : o.status === "OUT_FOR_DELIVERY"
          ? "#d97706"
          : "#2563eb";

    return `
      <div class="order-card" id="card-${escapeHtml(o.orderId)}">
        <div class="row-top">
          <strong>${escapeHtml(o.orderId)}</strong>
          <span class="badge" id="badge-${escapeHtml(o.orderId)}" style="background:${badgeColor}">${escapeHtml(o.status || "NEW")}</span>
        </div>
        <div class="meta"><b>${escapeHtml(o.customerName)}</b> • ₹${escapeHtml(o.totalAmount)}</div>
        <div class="addr">📍 ${escapeHtml(o.deliveryNote)}</div>
        <div class="items">📦 ${escapeHtml(o.itemsSummary)}</div>
        <div class="actions">
          ${cleanPhone ? `<a class="btn call" href="tel:+${escapeHtml(cleanPhone)}">📞 Call</a>` : ""}
          <button class="btn dispatch" onclick="updateStatus('${escapeHtml(o.orderId)}', '${escapeHtml(cleanPhone)}', 'OUT_FOR_DELIVERY', this)">🚚 Out for Delivery</button>
          <button class="btn deliver" onclick="updateStatus('${escapeHtml(o.orderId)}', '${escapeHtml(cleanPhone)}', 'DELIVERED', this)">✅ Mark Delivered</button>
        </div>
      </div>`;
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Active Deliveries</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f3f4f6; margin: 0; padding: 14px; color: #111827; }
    .header { display: flex; justify-content: space-between; align-items: center; max-width: 600px; margin: 0 auto 14px; }
    h1 { font-size: 19px; margin: 0; }
    .refresh { background: #111827; color: #fff; border: none; padding: 8px 12px; border-radius: 8px; font-size: 13px; cursor: pointer; }
    .container { max-width: 600px; margin: 0 auto; }
    .order-card { background: #fff; border-radius: 12px; padding: 14px; margin-bottom: 12px; box-shadow: 0 2px 8px rgba(0,0,0,0.06); transition: opacity 0.2s; }
    .row-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
    .badge { color: #fff; font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 999px; }
    .meta { font-size: 15px; margin-bottom: 6px; }
    .addr, .items { font-size: 13px; color: #374151; margin-bottom: 6px; line-height: 1.4; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
    .btn { flex: 1; min-width: 110px; text-align: center; text-decoration: none; padding: 10px; border-radius: 8px; font-size: 13px; font-weight: 600; border: none; cursor: pointer; }
    .call { background: #e5e7eb; color: #111827; }
    .dispatch { background: #f59e0b; color: #fff; }
    .deliver { background: #059669; color: #fff; }
    .empty { background: #fff; padding: 20px; border-radius: 12px; text-align: center; color: #6b7280; font-size: 14px; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>🚚 Active Deliveries (<span id="active-count">${active.length}</span>)</h1>
      ${personName ? `<div style="font-size:12px;color:#4b5563;margin-top:2px;">Staff: <b>${escapeHtml(personName)}</b> (Code: ${escapeHtml(pin)})</div>` : ""}
    </div>
    <button class="refresh" onclick="this.textContent='Loading...'; this.disabled=true; window.location.replace('/delivery?pin=' + encodeURIComponent(PIN) + '&refresh=1&t=' + Date.now())">↻ Refresh</button>
  </div>
  <div class="container" id="orders-container">
    ${active.length ? active.map(renderCard).join("") : `<div class="empty">All caught up! No pending deliveries.</div>`}
  </div>
  <script>
    const PIN = ${JSON.stringify(pin)};
    async function updateStatus(orderId, phone, status, btn) {
      const origText = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Saving...";
      try {
        const res = await fetch("/delivery/update", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pin: PIN, orderId, phone, status })
        });
        if (!res.ok) throw new Error("Failed");

        if (status === "DELIVERED") {
          const badge = document.getElementById("badge-" + orderId);
          if (badge) {
            badge.textContent = "DELIVERED";
            badge.style.background = "#059669";
          }
          btn.textContent = "✓ Delivered";
          btn.style.background = "#4b5563";
          btn.disabled = true;
          const card = document.getElementById("card-" + orderId);
          if (card) {
            const dispatchBtn = card.querySelector(".dispatch");
            if (dispatchBtn) dispatchBtn.disabled = true;
          }
          const countEl = document.getElementById("active-count");
          const nextCount = Math.max(0, Number(countEl.textContent || 0) - 1);
          countEl.textContent = String(nextCount);
        } else {
          const badge = document.getElementById("badge-" + orderId);
          if (badge) {
            badge.textContent = "OUT_FOR_DELIVERY";
            badge.style.background = "#d97706";
          }
          btn.textContent = "✓ Dispatched";
        }
      } catch (err) {
        alert("Could not update order. Please try again.");
        btn.disabled = false;
        btn.textContent = origText;
      }
    }
  </script>
</body>
</html>`;
}

module.exports = {
  renderPinPrompt,
  renderDeliveryDashboard,
};
