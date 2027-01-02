const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");
const crypto = require("crypto");

// Ensure dry-run mode (no real Meta API or Google Sheets calls)
process.env.VERIFY_TOKEN = "test_verify_token";
process.env.WHATSAPP_TOKEN = "your_dry_run_token";
process.env.PHONE_NUMBER_ID = "dry_run_id";
process.env.GOOGLE_SHEETS_WEBHOOK_URL = "disabled";

const app = require("./server");
const botLogic = require("./botLogic");
const catalogStore = require("./catalogStore");

function makeMetaTextPayload(from, name, text) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              contacts: [{ wa_id: from, profile: { name } }],
              messages: [
                { from, id: "wamid.test." + Date.now(), type: "text", text: { body: text } },
              ],
            },
          },
        ],
      },
    ],
  };
}

function makeMetaButtonPayload(from, name, id, title) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              contacts: [{ wa_id: from, profile: { name } }],
              messages: [
                {
                  from,
                  id: "wamid.test." + Date.now(),
                  type: "interactive",
                  interactive: { type: "button_reply", button_reply: { id, title } },
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

async function runTests() {
  const catalogPath = path.join(__dirname, "catalog.json");
  const ordersJsonPath = path.join(__dirname, "orders.json");
  const ordersCsvPath = path.join(__dirname, "orders.csv");
  const leadsJsonPath = path.join(__dirname, "leads.json");
  const leadsCsvPath = path.join(__dirname, "leads.csv");

  const origCatalog = fs.readFileSync(catalogPath, "utf8");
  const hadOrdersJson = fs.existsSync(ordersJsonPath);
  const prevOrdersJson = hadOrdersJson ? fs.readFileSync(ordersJsonPath, "utf8") : null;
  const hadOrdersCsv = fs.existsSync(ordersCsvPath);
  const prevOrdersCsv = hadOrdersCsv ? fs.readFileSync(ordersCsvPath, "utf8") : null;

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Health & live catalog endpoint
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.strictEqual(healthRes.status, 200);
    const catRes = await fetch(`${baseUrl}/catalog`);
    const catData = await catRes.json();
    assert.strictEqual(catData.categories.length, 4);
    console.log("PASS: GET /health & GET /catalog");

    // 2. Webhook verification
    const verifyOk = await fetch(
      `${baseUrl}/webhook?hub.mode=subscribe&hub.verify_token=test_verify_token&hub.challenge=9876`
    );
    assert.strictEqual(verifyOk.status, 200);
    assert.strictEqual(await verifyOk.text(), "9876");
    console.log("PASS: GET /webhook verification");

    const phone = "919999977777";
    botLogic.clearSession(phone);

    // 3. Greeting -> Main Menu
    const menuOut = await botLogic.handleIncomingMessage({
      from: phone,
      profileName: "Anita",
      message: { type: "text", text: { body: "Hi" } },
    });
    assert.strictEqual(menuOut.payload.interactive.type, "button");
    console.log("PASS: Greeting -> Interactive Main Menu");

    // 4. Category -> Product List shows live price & availability
    const prodList = await botLogic.handleIncomingMessage({
      from: phone,
      profileName: "Anita",
      message: {
        type: "interactive",
        interactive: { type: "list_reply", list_reply: { id: "cat_kitchen", title: "Kitchen Essentials" } },
      },
    });
    assert.strictEqual(prodList.payload.interactive.type, "list");
    const kettleRow = prodList.payload.interactive.action.sections[0].rows.find(
      (r) => r.id === "item:kit_kettle_15"
    );
    assert.ok(kettleRow.description.includes("₹899"));
    assert.ok(kettleRow.description.includes("Low Stock (3 left)"));
    console.log("PASS: Product list shows live price & availability");

    // 5. Out-of-stock item offers 1-tap Notify Restock & saves WAITING lead
    const restockPhone = "919999966666";
    const oosOut = await botLogic.handleIncomingMessage({
      from: restockPhone,
      profileName: "Anita",
      message: {
        type: "interactive",
        interactive: { type: "list_reply", list_reply: { id: "item:cln_microfiber_4", title: "Microfiber Cloths" } },
      },
    });
    assert.ok(oosOut.payload.interactive.body.text.includes("Out of Stock"));
    assert.strictEqual(oosOut.payload.interactive.action.buttons[1].reply.id, "restock:cln_microfiber_4");

    const restockSignup = await botLogic.handleIncomingMessage({
      from: restockPhone,
      profileName: "Anita",
      message: {
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: "restock:cln_microfiber_4", title: "Notify Restock" } },
      },
    });
    assert.ok(restockSignup.payload.interactive.body.text.includes("Restock Alert Set"));

    const leadsRes = await fetch(`${baseUrl}/leads`);
    const leadsData = await leadsRes.json();
    const waitingLead = leadsData.leads.find((l) => l.productId === "cln_microfiber_4" && l.status === "WAITING");
    assert.ok(waitingLead, "Expected WAITING restock lead to be saved");
    console.log("PASS: Out-of-stock 1-tap restock signup saved WAITING lead");

    // 5b. Test POST /restock-notify endpoint (auth + notification)
    const unauthNotify = await fetch(`${baseUrl}/restock-notify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret: "wrong", notifications: [] }),
    });
    assert.strictEqual(unauthNotify.status, 401);

    const okNotify = await fetch(`${baseUrl}/restock-notify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: "test_verify_token",
        notifications: [
          {
            rowIndex: 2,
            phone,
            customerName: "Anita",
            productId: "cln_microfiber_4",
            productName: "Microfiber Cloths (4 pcs)",
            price: 229,
            qty: 10,
            unit: "pack",
          },
        ],
      }),
    });
    assert.strictEqual(okNotify.status, 200);
    const notifyData = await okNotify.json();
    assert.strictEqual(notifyData.notified.length, 1);
    console.log("PASS: POST /restock-notify authenticated and sent restock alert");

    // 6. Keyword search ("detergent") opens product detail directly
    const searchOut = await botLogic.handleIncomingMessage({
      from: phone,
      profileName: "Anita",
      message: { type: "text", text: { body: "detergent" } },
    });
    assert.ok(searchOut.payload.interactive.body.text.includes("Liquid Detergent (2L)"));
    assert.ok(searchOut.payload.interactive.body.text.includes("In Stock (25 left)"));
    console.log("PASS: Keyword search returns live price & stock qty");

    // 7. Add Qty 2 of Kettle (₹899 x 2 = ₹1,798) + attempt over-stock custom qty
    const addKettle = await botLogic.handleIncomingMessage({
      from: phone,
      profileName: "Anita",
      message: {
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: "qty:kit_kettle_15:2", title: "Add Qty: 2" } },
      },
    });
    assert.ok(addKettle.payload.interactive.body.text.includes("₹1,798"));

    await botLogic.handleIncomingMessage({
      from: phone,
      profileName: "Anita",
      message: {
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: "qty_custom:kit_kettle_15", title: "Enter Custom Qty" } },
      },
    });
    const overStockOut = await botLogic.handleIncomingMessage({
      from: phone,
      profileName: "Anita",
      message: { type: "text", text: { body: "5" } },
    });
    assert.ok(overStockOut.payload.text.body.includes("only *3 pc(s)*"));
    console.log("PASS: Over-stock quantity rejected accurately");

    // Cancel custom qty prompt, add 1 Detergent (₹349) -> Total should be ₹2,147
    await botLogic.handleIncomingMessage({
      from: phone,
      profileName: "Anita",
      message: { type: "text", text: { body: "cancel" } },
    });
    await botLogic.handleIncomingMessage({
      from: phone,
      profileName: "Anita",
      message: {
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: "qty:cln_detergent_2l:1", title: "Add Qty: 1" } },
      },
    });

    const cartOut = await botLogic.handleIncomingMessage({
      from: phone,
      profileName: "Anita",
      message: {
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: "btn_cart", title: "My Cart" } },
      },
    });
    assert.ok(cartOut.payload.interactive.body.text.includes("₹2,147"));
    console.log("PASS: Multi-item cart grand total = ₹2,147");

    // 7b. Test Edit Cart -> Remove 1 item, then re-add it so checkout stays identical
    const editCartOut = await botLogic.handleIncomingMessage({
      from: phone,
      profileName: "Anita",
      message: {
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: "btn_edit_cart", title: "Edit / Remove" } },
      },
    });
    assert.strictEqual(editCartOut.payload.interactive.type, "list");
    assert.ok(
      editCartOut.payload.interactive.action.sections[0].rows.some((r) => r.id === "rm_item:cln_detergent_2l")
    );

    const afterRemove = await botLogic.handleIncomingMessage({
      from: phone,
      profileName: "Anita",
      message: {
        type: "interactive",
        interactive: { type: "list_reply", list_reply: { id: "rm_item:cln_detergent_2l", title: "Remove Detergent" } },
      },
    });
    assert.ok(afterRemove.payload.interactive.body.text.includes("₹1,798"));
    console.log("PASS: Removed 1 item from cart (₹2,147 -> ₹1,798)");

    await botLogic.handleIncomingMessage({
      from: phone,
      profileName: "Anita",
      message: {
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: "qty:cln_detergent_2l:1", title: "Add Qty: 1" } },
      },
    });

    // 8. Full checkout via POST /webhook -> deducts stock & persists Order
    const postWebhook = async (payload) => {
      const res = await fetch(`${baseUrl}/webhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      assert.strictEqual(res.status, 200);
      await new Promise((r) => setTimeout(r, 40));
    };

    await postWebhook(makeMetaButtonPayload(phone, "Anita", "btn_checkout", "Place Order"));
    await postWebhook(makeMetaTextPayload(phone, "Anita", "Anita Rao"));
    await postWebhook(makeMetaTextPayload(phone, "Anita", "Flat 302, Green Park"));

    const ordersRes = await fetch(`${baseUrl}/orders`);
    const ordersData = await ordersRes.json();
    const order = ordersData.orders.find((o) => o.customerName === "Anita Rao");
    assert.ok(order, "Order should be saved");
    assert.strictEqual(order.totalAmount, 2147);
    assert.ok(order.orderId.startsWith("ORD-"));
    assert.strictEqual(catData.upiId, "9441931342@ybl");

    // Verify stock qty decremented on disk
    const updatedCatalog = catalogStore.loadLocalCatalog();
    const updatedKettle = catalogStore.findItemById(updatedCatalog, "kit_kettle_15").item;
    const updatedDetergent = catalogStore.findItemById(updatedCatalog, "cln_detergent_2l").item;
    assert.strictEqual(updatedKettle.qty, 1); // 3 - 2 = 1
    assert.strictEqual(updatedDetergent.qty, 24); // 25 - 1 = 24
    console.log("PASS: Checkout confirmed order & deducted stock (Kettle: 3->1, Detergent: 25->24)");

    // 9. Test Razorpay webhook signature validation & PAID update
    process.env.RAZORPAY_WEBHOOK_SECRET = "rzp_test_secret_123";
    const rzpBody = JSON.stringify({
      event: "payment_link.paid",
      payload: {
        payment_link: { entity: { reference_id: order.orderId, notes: { orderId: order.orderId, phone } } },
        payment: { entity: { id: "pay_test_999" } },
      },
    });
    const badRzp = await fetch(`${baseUrl}/razorpay-webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-razorpay-signature": "bad_sig" },
      body: rzpBody,
    });
    assert.strictEqual(badRzp.status, 401);

    const goodSig = crypto.createHmac("sha256", "rzp_test_secret_123").update(rzpBody).digest("hex");
    const okRzp = await fetch(`${baseUrl}/razorpay-webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-razorpay-signature": goodSig },
      body: rzpBody,
    });
    assert.strictEqual(okRzp.status, 200);
    await new Promise((r) => setTimeout(r, 50));
    const paidOrders = await (await fetch(`${baseUrl}/orders`)).json();
    const paidOrder = paidOrders.orders.find((o) => o.orderId === order.orderId);
    assert.strictEqual(paidOrder.status, "PAID");
    console.log("PASS: Razorpay webhook verified signature and marked order PAID");

    // 10. Test Delivery Boy Portal (/delivery & /delivery/update with per-person codes)
    process.env.DELIVERY_PERSONS = "1111:Raju,2222:Suresh";
    const delLogin = await fetch(`${baseUrl}/delivery`);
    assert.strictEqual(delLogin.status, 200);
    assert.ok((await delLogin.text()).includes("Store Delivery Portal"));

    const delBadPin = await fetch(`${baseUrl}/delivery?pin=0000`);
    assert.strictEqual(delBadPin.status, 401);

    const delDash = await fetch(`${baseUrl}/delivery?pin=1111`);
    assert.strictEqual(delDash.status, 200);
    const dashHtml = await delDash.text();
    assert.ok(dashHtml.includes(order.orderId));
    assert.ok(dashHtml.includes("Raju"));

    const badUpdate = await fetch(`${baseUrl}/delivery/update`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: "0000", orderId: order.orderId, phone, status: "DELIVERED" }),
    });
    assert.strictEqual(badUpdate.status, 401);

    const okUpdate = await fetch(`${baseUrl}/delivery/update`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: "1111", orderId: order.orderId, phone, status: "DELIVERED" }),
    });
    assert.strictEqual(okUpdate.status, 200);
    const delivOrders = await (await fetch(`${baseUrl}/orders`)).json();
    const delivOrder = delivOrders.orders.find((o) => o.orderId === order.orderId);
    assert.strictEqual(delivOrder.status, "DELIVERED");
    assert.strictEqual(delivOrder.deliveredBy, "Raju (1111)");
    assert.ok(delivOrder.deliveredAt && delivOrder.deliveredAt.includes("IST"));
    console.log("PASS: Delivery portal per-person code (Raju 1111) & DELIVERED time captured:", delivOrder.deliveredAt);

    // 11. Test Returning Customer Recognition ("Welcome back, Anita Rao!") & 1-tap Same Address checkout
    const repeatGreet = await botLogic.handleIncomingMessage({
      from: phone,
      profileName: "Anita",
      message: { type: "text", text: { body: "Hi" } },
    });
    assert.ok(repeatGreet.payload.interactive.body.text.includes("Welcome back to *HomeNeeds Retail Store*, *Anita Rao*"));

    await botLogic.handleIncomingMessage({
      from: phone,
      profileName: "Anita",
      message: {
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: "qty:cln_detergent_2l:1", title: "Add Qty: 1" } },
      },
    });

    const repeatCheckout = await botLogic.handleIncomingMessage({
      from: phone,
      profileName: "Anita",
      message: {
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: "btn_checkout", title: "Place Order" } },
      },
    });
    assert.ok(repeatCheckout.payload.interactive.body.text.includes("Almost done, *Anita Rao*"));
    assert.strictEqual(repeatCheckout.payload.interactive.action.buttons[0].reply.id, "deliv_same");

    const repeatConfirm = await botLogic.handleIncomingMessage({
      from: phone,
      profileName: "Anita",
      message: {
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: "deliv_same", title: "Same Address" } },
      },
    });
    assert.ok(repeatConfirm.payload.interactive.body.text.includes("Order Confirmed!"));
    assert.ok(repeatConfirm.payload.interactive.body.text.includes("Flat 302, Green Park"));
    console.log("PASS: Returning customer recognized by phone & completed 1-tap repeat checkout");

    console.log("\nAll catalog, qty, availability, price, cart, checkout, Razorpay, delivery & returning customer tests passed!");
  } finally {
    server.close();
    // Restore original catalog.json and remove test artifacts
    fs.writeFileSync(catalogPath, origCatalog, "utf8");
    if (hadOrdersJson) fs.writeFileSync(ordersJsonPath, prevOrdersJson, "utf8");
    else if (fs.existsSync(ordersJsonPath)) fs.unlinkSync(ordersJsonPath);
    if (hadOrdersCsv) fs.writeFileSync(ordersCsvPath, prevOrdersCsv, "utf8");
    else if (fs.existsSync(ordersCsvPath)) fs.unlinkSync(ordersCsvPath);
    if (fs.existsSync(leadsJsonPath)) fs.unlinkSync(leadsJsonPath);
    if (fs.existsSync(leadsCsvPath)) fs.unlinkSync(leadsCsvPath);
  }
}

runTests().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
