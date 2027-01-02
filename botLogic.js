const wa = require("./whatsappClient");
const leadStore = require("./leadStore");
const catalogStore = require("./catalogStore");
const razorpay = require("./razorpayClient");

// In-memory conversation & cart state (auto-expires after 60 minutes)
const sessions = new Map();
const SESSION_TTL_MS = 60 * 60 * 1000;

function getSession(phone) {
  const existing = sessions.get(phone);
  if (existing && Date.now() - existing.updatedAt < SESSION_TTL_MS) {
    existing.updatedAt = Date.now();
    return existing;
  }
  const fresh = {
    step: "IDLE",
    selectedItemId: null,
    cart: [], // [{ id, name, price, qty, unit }]
    data: {},
    updatedAt: Date.now(),
  };
  sessions.set(phone, fresh);
  return fresh;
}

function resetFlowKeepCart(session) {
  session.step = "IDLE";
  session.selectedItemId = null;
  session.data = {};
  session.updatedAt = Date.now();
}

function clearSession(phone) {
  sessions.delete(phone);
}

function getCartCount(session) {
  return session.cart.reduce((sum, item) => sum + item.qty, 0);
}

function getCartTotal(session) {
  return session.cart.reduce((sum, item) => sum + item.price * item.qty, 0);
}

function addItemToCart(session, item, qtyToAdd) {
  const existing = session.cart.find((c) => c.id === item.id);
  const newQty = (existing ? existing.qty : 0) + qtyToAdd;

  if (newQty > item.qty) {
    return {
      ok: false,
      message: `Sorry, only *${item.qty} ${item.unit}(s)* of *${item.name}* available right now${existing ? ` (you already have ${existing.qty} in cart)` : ""}.`,
    };
  }

  if (existing) {
    existing.qty = newQty;
    existing.price = item.price;
  } else {
    session.cart.push({
      id: item.id,
      name: item.name,
      price: item.price,
      qty: qtyToAdd,
      unit: item.unit,
    });
  }
  return { ok: true, totalQtyInCart: newQty };
}

async function sendMainMenu(to, profileName, catalog, session) {
  const saved = await leadStore.findCustomerProfile(to);
  const displayName = saved?.customerName || profileName || "";
  const welcomeLine = saved?.customerName
    ? `Welcome back to *${catalog.storeName}*, *${saved.customerName}*! 👋`
    : displayName
      ? `Welcome to *${catalog.storeName}*, *${displayName}*! 👋`
      : `Welcome to *${catalog.storeName}*! 👋`;

  const cartCount = getCartCount(session);
  const cartLabel = cartCount > 0 ? `🛒 Cart (${cartCount})` : "🛒 My Cart";

  const body =
    `${welcomeLine}\n` +
    `${catalog.tagline}\n\n` +
    `Tap a button below or *type a product name* (e.g. "kettle" or "detergent") to check live price & stock:`;

  return wa.sendButtons(
    to,
    body,
    [
      { id: "btn_products", title: "🛍️ Browse Catalog" },
      { id: "btn_cart", title: cartLabel },
      { id: "btn_store_info", title: "🕒 Hours & Location" },
    ],
    catalog.storeName,
    "Reply 'menu' anytime to restart"
  );
}

async function sendCategoryList(to, catalog, page = 0) {
  const PAGE_SIZE = 9; // Leaves 1 slot for Next Page or Today's Offers (Meta max = 10 rows)
  const start = page * PAGE_SIZE;
  const slice = catalog.categories.slice(start, start + PAGE_SIZE);

  const rows = slice.map((cat) => {
    const inStockCount = cat.items.filter((i) => i.qty > 0).length;
    return {
      id: cat.id,
      title: cat.title.slice(0, 24),
      description: `${inStockCount}/${cat.items.length} available • ${cat.description}`.slice(0, 72),
    };
  });

  if (start + PAGE_SIZE < catalog.categories.length) {
    rows.push({
      id: `cat_page:${page + 1}`,
      title: "➡️ More Categories",
      description: `View remaining categories (${catalog.categories.length - (start + PAGE_SIZE)} more)`,
    });
  } else if (page > 0) {
    rows.push({
      id: "cat_page:0",
      title: "⬅️ Back to Page 1",
      description: "Return to first categories",
    });
  } else {
    rows.push({
      id: "cat_offers",
      title: "🎉 Today's Offers",
      description: "View active discounts & deals",
    });
  }

  return wa.sendList(
    to,
    "Choose a category to check *live prices, availability & stock qty*:",
    "View Categories",
    [{ title: "Household Catalog", rows }],
    "🛍️ Product Catalog",
    "Tap a category to see items"
  );
}

async function sendProductListForCategory(to, category, currency) {
  const rows = category.items.slice(0, 10).map((item) => ({
    id: `item:${item.id}`,
    title: item.name.slice(0, 24),
    description: `${catalogStore.formatPrice(item.price, currency)}/${item.unit} • ${catalogStore.getStockLabel(item.qty)}`.slice(0, 72),
  }));

  return wa.sendList(
    to,
    `*${category.title}*\nTap any item to see details, stock qty, and add to cart:`,
    "Select Product",
    [{ title: category.title.slice(0, 24), rows }],
    "📦 Live Stock & Price",
    "Prices include current stock"
  );
}

async function sendProductDetail(to, item, currency) {
  const status = catalogStore.getStockLabel(item.qty);
  const priceStr = catalogStore.formatPrice(item.price, currency);

  const body =
    `📦 *${item.name}*\n\n` +
    `💰 *Price:* ${priceStr} per ${item.unit}\n` +
    `📊 *Availability:* ${status}\n`;

  if (item.qty <= 0) {
    return wa.sendButtons(to, body + "\nCurrently out of stock. Check other items below:", [
      { id: "btn_products", title: "⬅️ Browse Catalog" },
      { id: `restock:${item.id}`, title: "🔔 Notify Restock" },
    ]);
  }

  const buttons = [{ id: `qty:${item.id}:1`, title: "➕ Add Qty: 1" }];
  if (item.qty >= 2) {
    buttons.push({ id: `qty:${item.id}:2`, title: "➕ Add Qty: 2" });
  }
  buttons.push({ id: `qty_custom:${item.id}`, title: "🔢 Enter Custom Qty" });

  return wa.sendButtons(to, body + "\nChoose quantity to add to cart:", buttons);
}

async function sendCartSummary(to, session, catalog) {
  if (session.cart.length === 0) {
    return wa.sendButtons(to, "Your cart is currently empty. 🛒\nBrowse our catalog to check prices & add items:", [
      { id: "btn_products", title: "🛍️ Browse Catalog" },
      { id: "btn_store_info", title: "🕒 Hours & Location" },
    ]);
  }

  const c = catalog.currency || "₹";
  const lines = session.cart.map(
    (item, idx) =>
      `${idx + 1}. *${item.name}*\n   ${item.qty} ${item.unit}(s) × ${catalogStore.formatPrice(item.price, c)} = *${catalogStore.formatPrice(item.price * item.qty, c)}*`
  );
  const total = getCartTotal(session);

  const msg =
    `🛒 *Your Shopping Cart*\n\n` +
    `${lines.join("\n")}\n\n` +
    `━━━━━━━━━━━━━━\n` +
    `💵 *Grand Total: ${catalogStore.formatPrice(total, c)}*\n` +
    `_(Final stock is reserved on checkout)_`;

  return wa.sendButtons(to, msg, [
    { id: "btn_checkout", title: "✅ Place Order" },
    { id: "btn_products", title: "➕ Add More Items" },
    { id: "btn_edit_cart", title: "✏️ Edit / Remove" },
  ]);
}

async function sendEditCartList(to, session, catalog) {
  if (session.cart.length === 0) {
    return sendCartSummary(to, session, catalog);
  }
  const c = catalog.currency || "₹";
  const rows = session.cart.slice(0, 9).map((item) => ({
    id: `rm_item:${item.id}`,
    title: `❌ ${item.name}`.slice(0, 24),
    description: `Remove ${item.qty} ${item.unit}(s) (${catalogStore.formatPrice(item.price * item.qty, c)})`.slice(0, 72),
  }));

  rows.push({
    id: "btn_clear_cart",
    title: "🗑️ Clear Entire Cart",
    description: "Remove all items from your cart",
  });

  return wa.sendList(
    to,
    "Select an item below to remove it from your cart (or clear all):",
    "Remove Items",
    [{ title: "Your Cart Items", rows }],
    "✏️ Edit Cart",
    "Tap an item to remove it"
  );
}

async function completeCheckout({ from, profileName, customerName, deliveryNote, session, catalog, currency }) {
  const stockResult = await catalogStore.reserveAndDeductStock(session.cart);
  if (!stockResult.ok) {
    resetFlowKeepCart(session);
    return wa.sendButtons(
      from,
      `⚠️ *Could not place order due to stock update:*\n• ${stockResult.errors.join("\n• ")}\n\nPlease review your cart:`,
      [
        { id: "btn_edit_cart", title: "✏️ Edit / Remove" },
        { id: "btn_products", title: "🛍️ Browse Catalog" },
      ]
    );
  }

  const totalAmount = getCartTotal(session);
  const order = await leadStore.saveOrder({
    phone: from,
    profileName,
    customerName,
    deliveryNote,
    items: session.cart,
    totalAmount,
  });

  session.cart = [];
  resetFlowKeepCart(session);

  const ownerNumber = process.env.OWNER_ALERT_NUMBER;
  if (ownerNumber && ownerNumber !== from) {
    try {
      await wa.sendText(
        ownerNumber,
        `🔔 *New Order ${order.orderId}!*\nCustomer: ${order.customerName} (+${order.phone})\nItems: ${order.itemsSummary}\nTotal: ${catalogStore.formatPrice(order.totalAmount, currency)}\nDelivery: ${order.deliveryNote}`
      );
    } catch (err) {
      console.warn("[Owner Alert Skipped]", err.message);
    }
  }

  const itemLines = order.items
    .map(
      (i) =>
        `• ${i.name} × ${i.qty} = ${catalogStore.formatPrice(i.price * i.qty, currency)}`
    )
    .join("\n");

  const upiId = process.env.STORE_UPI_ID || catalog.upiId || "";
  let paymentSection = "";

  if (razorpay.isConfigured()) {
    try {
      const link = await razorpay.createPaymentLink({
        orderId: order.orderId,
        amountInr: order.totalAmount,
        customerName: order.customerName,
        phone: order.phone,
      });
      if (link?.shortUrl) {
        paymentSection =
          `\n\n💳 *Pay Online (UPI / Card / Netbanking):*\n` +
          `👉 ${link.shortUrl}\n` +
          `_(Instant confirmation! Or pay Cash on Delivery)_`;
      }
    } catch (err) {
      console.warn("[Razorpay Link Fallback to UPI]", err.message);
    }
  }

  if (!paymentSection && upiId) {
    paymentSection =
      `\n\n💳 *Pay via UPI (₹0 Fee):*\n` +
      `• *UPI ID:* \`${upiId}\`\n` +
      `• *Amount:* ${catalogStore.formatPrice(order.totalAmount, currency)}\n` +
      `• *Note:* ${order.orderId}\n` +
      `_(Open PhonePe / GPay / Paytm → Pay to UPI ID above, or pay Cash on Delivery. Reply with screenshot after paying!)_`;
  }

  const confirmMsg =
    `✅ *Order Confirmed! (${order.orderId})*\n\n` +
    `${itemLines}\n` +
    `━━━━━━━━━━━━━━\n` +
    `💵 *Total: ${catalogStore.formatPrice(order.totalAmount, currency)}*\n` +
    `👤 *Name:* ${order.customerName}\n` +
    `📍 *Delivery:* ${order.deliveryNote}` +
    `${paymentSection}\n\n` +
    `Our store team will confirm dispatch shortly! Support: ${catalog.supportPhone}`;

  return wa.sendButtons(from, confirmMsg, [
    { id: "btn_products", title: "🛍️ Browse Catalog" },
    { id: "btn_store_info", title: "🕒 Store Info" },
  ]);
}

async function handleIncomingMessage({ from, profileName, message }) {
  const catalog = await catalogStore.getCatalog();
  const currency = catalog.currency || "₹";
  const session = getSession(from);

  let text = "";
  let actionId = "";

  if (message.type === "text") {
    text = (message.text?.body || "").trim();
  } else if (message.type === "interactive") {
    const interactive = message.interactive;
    if (interactive?.type === "button_reply") {
      actionId = interactive.button_reply.id;
      text = interactive.button_reply.title;
    } else if (interactive?.type === "list_reply") {
      actionId = interactive.list_reply.id;
      text = interactive.list_reply.title;
    }
  }

  const lower = text.toLowerCase();

  // Global reset commands
  if (["hi", "hello", "hey", "menu", "start", "help", "0"].includes(lower)) {
    resetFlowKeepCart(session);
    return sendMainMenu(from, profileName, catalog, session);
  }

  if (lower === "cart") {
    resetFlowKeepCart(session);
    return sendCartSummary(from, session, catalog);
  }

  if (lower === "cancel" && session.step !== "IDLE") {
    resetFlowKeepCart(session);
    await wa.sendText(from, "Cancelled current step. Your cart is safe.");
    return sendMainMenu(from, profileName, catalog, session);
  }

  // Main menu buttons
  if (actionId === "btn_products") {
    resetFlowKeepCart(session);
    return sendCategoryList(from, catalog);
  }

  if (actionId === "btn_cart") {
    resetFlowKeepCart(session);
    return sendCartSummary(from, session, catalog);
  }

  if (actionId === "btn_edit_cart") {
    resetFlowKeepCart(session);
    return sendEditCartList(from, session, catalog);
  }

  if (actionId.startsWith("rm_item:")) {
    const itemId = actionId.slice(8);
    const removed = session.cart.find((c) => c.id === itemId);
    session.cart = session.cart.filter((c) => c.id !== itemId);
    resetFlowKeepCart(session);
    if (removed) {
      await wa.sendText(from, `🗑️ Removed *${removed.name}* from your cart.`);
    }
    return sendCartSummary(from, session, catalog);
  }

  if (actionId === "btn_clear_cart") {
    session.cart = [];
    resetFlowKeepCart(session);
    return wa.sendButtons(toSafe(from), "🗑️ Cart cleared.", [
      { id: "btn_products", title: "🛍️ Browse Catalog" },
    ]);
  }

  if (actionId === "btn_store_info") {
    resetFlowKeepCart(session);
    const infoMsg =
      `📍 *${catalog.storeName}*\n\n` +
      `🕒 *Hours:* ${catalog.hours}\n` +
      `🏠 *Address:* ${catalog.address}\n` +
      `🗺️ *Google Maps:* ${catalog.mapsLink}\n` +
      `📞 *Phone:* ${catalog.supportPhone}`;

    return wa.sendButtons(from, infoMsg, [
      { id: "btn_products", title: "🛍️ Browse Catalog" },
      { id: "btn_cart", title: "🛒 My Cart" },
    ]);
  }

  if (actionId === "cat_offers" || lower.includes("offer") || lower.includes("discount")) {
    resetFlowKeepCart(session);
    return wa.sendButtons(from, catalog.offers, [
      { id: "btn_products", title: "🛍️ Browse Catalog" },
      { id: "btn_cart", title: "🛒 My Cart" },
    ]);
  }

  // Category pagination (cat_page:<n>)
  if (actionId.startsWith("cat_page:")) {
    const pageNum = parseInt(actionId.slice(9), 10) || 0;
    resetFlowKeepCart(session);
    return sendCategoryList(from, catalog, pageNum);
  }

  // Category selection -> list products with live price & stock qty
  const matchedCat = catalog.categories.find((c) => c.id === actionId);
  if (matchedCat) {
    resetFlowKeepCart(session);
    return sendProductListForCategory(from, matchedCat, currency);
  }

  // Product selection -> show detail & qty buttons
  if (actionId.startsWith("item:")) {
    const itemId = actionId.slice(5);
    const found = catalogStore.findItemById(catalog, itemId);
    if (!found) {
      return wa.sendText(from, "Sorry, that product was not found. Please try again from the menu.");
    }
    resetFlowKeepCart(session);
    return sendProductDetail(from, found.item, currency);
  }

  // Quick-add qty button (qty:<itemId>:<number>)
  if (actionId.startsWith("qty:")) {
    const [, itemId, qtyStr] = actionId.split(":");
    const qtyToAdd = parseInt(qtyStr, 10);
    const found = catalogStore.findItemById(catalog, itemId);
    if (!found || !qtyToAdd || qtyToAdd <= 0) {
      return wa.sendText(from, "Could not add that item. Please browse the catalog again.");
    }

    const res = addItemToCart(session, found.item, qtyToAdd);
    if (!res.ok) {
      return wa.sendButtons(from, `⚠️ ${res.message}`, [
        { id: "btn_cart", title: "🛒 View Cart" },
        { id: "btn_products", title: "🛍️ Browse Catalog" },
      ]);
    }

    const lineTotal = catalogStore.formatPrice(found.item.price * qtyToAdd, currency);
    const cartTotal = catalogStore.formatPrice(getCartTotal(session), currency);
    return wa.sendButtons(
      from,
      `✅ Added *${found.item.name} × ${qtyToAdd}* (${lineTotal})\n🛒 Cart Total: *${cartTotal}* (${getCartCount(session)} items)`,
      [
        { id: "btn_cart", title: "🛒 View / Order" },
        { id: "btn_products", title: "➕ Add More Items" },
      ]
    );
  }

  // Custom quantity prompt
  if (actionId.startsWith("qty_custom:")) {
    const itemId = actionId.slice(11);
    const found = catalogStore.findItemById(catalog, itemId);
    if (!found) {
      return wa.sendText(from, "Product not found. Please select again.");
    }
    session.step = "AWAITING_QTY";
    session.selectedItemId = itemId;
    return wa.sendText(
      from,
      `How many *${found.item.name}* (${found.item.unit}s) do you need?\nAvailable stock: *${found.item.qty}*\n\n_(Reply with a number like 3, or 'cancel')_`
    );
  }

  // Handle typed custom quantity
  if (session.step === "AWAITING_QTY" && session.selectedItemId) {
    const qtyToAdd = parseInt(text, 10);
    const found = catalogStore.findItemById(catalog, session.selectedItemId);
    if (!found) {
      resetFlowKeepCart(session);
      return wa.sendText(from, "Product is no longer available.");
    }
    if (isNaN(qtyToAdd) || qtyToAdd <= 0) {
      return wa.sendText(from, `Please enter a valid number between *1* and *${found.item.qty}*:`);
    }

    const res = addItemToCart(session, found.item, qtyToAdd);
    if (!res.ok) {
      return wa.sendText(from, `⚠️ ${res.message}\nPlease enter a smaller quantity (or reply 'cancel'):`);
    }

    resetFlowKeepCart(session);
    const lineTotal = catalogStore.formatPrice(found.item.price * qtyToAdd, currency);
    const cartTotal = catalogStore.formatPrice(getCartTotal(session), currency);
    return wa.sendButtons(
      from,
      `✅ Added *${found.item.name} × ${qtyToAdd}* (${lineTotal})\n🛒 Cart Total: *${cartTotal}* (${getCartCount(session)} items)`,
      [
        { id: "btn_cart", title: "🛒 View / Order" },
        { id: "btn_products", title: "➕ Add More Items" },
      ]
    );
  }

  // Checkout Flow
  if (actionId === "btn_checkout") {
    if (session.cart.length === 0) {
      return sendCartSummary(from, session, catalog);
    }
    const saved = await leadStore.findCustomerProfile(from);
    if (saved?.customerName) {
      session.data = {
        customerName: saved.customerName,
        savedAddress: saved.lastDeliveryNote || "",
      };
      if (saved.lastDeliveryNote && saved.lastDeliveryNote.toLowerCase() !== "store pickup") {
        session.step = "CHECKOUT_DELIVERY_CHOICE";
        return wa.sendButtons(
          from,
          `Almost done, *${saved.customerName}*! 📦\n\nWhere should we deliver this order?\n*Saved Address:* _${saved.lastDeliveryNote}_`,
          [
            { id: "deliv_same", title: "📍 Same Address" },
            { id: "deliv_pickup", title: "🏪 Store Pickup" },
            { id: "deliv_new", title: "✏️ New Address" },
          ]
        );
      }
      session.step = "CHECKOUT_DELIVERY";
      return wa.sendText(
        from,
        `Great, *${saved.customerName}*! 👍\n\nEnter your *Delivery Address* (or type *Store Pickup*):`
      );
    }

    session.step = "CHECKOUT_NAME";
    return wa.sendText(
      from,
      "Great! Let's confirm your order. 📝\n\n*Step 1 of 2:* What is your *full name*?\n_(Reply 'cancel' to keep shopping)_"
    );
  }

  if (actionId === "deliv_same" && session.data?.customerName && session.data?.savedAddress) {
    return completeCheckout({
      from,
      profileName,
      customerName: session.data.customerName,
      deliveryNote: session.data.savedAddress,
      session,
      catalog,
      currency,
    });
  }

  if (actionId === "deliv_pickup" && session.data?.customerName) {
    return completeCheckout({
      from,
      profileName,
      customerName: session.data.customerName,
      deliveryNote: "Store Pickup",
      session,
      catalog,
      currency,
    });
  }

  if (actionId === "deliv_new" && session.data?.customerName) {
    session.step = "CHECKOUT_DELIVERY";
    return wa.sendText(from, "Please type your new *Delivery Address*:");
  }

  if (session.step === "CHECKOUT_NAME") {
    if (text.length < 2) {
      return wa.sendText(from, "Please enter a valid name:");
    }
    session.data = { customerName: text };
    session.step = "CHECKOUT_DELIVERY";
    return wa.sendText(
      from,
      `Thanks, *${text}*! 👍\n\n*Step 2 of 2:* Enter your *Delivery Address* (or type *Store Pickup*):`
    );
  }

  if (session.step === "CHECKOUT_DELIVERY" || session.step === "CHECKOUT_DELIVERY_CHOICE") {
    if (text.length < 2) {
      return wa.sendText(from, "Please enter a delivery address or type *Store Pickup*:");
    }
    return completeCheckout({
      from,
      profileName,
      customerName: session.data.customerName,
      deliveryNote: text,
      session,
      catalog,
      currency,
    });
  }

  // 1-tap Restock Alert signup (restock:<itemId>)
  if (actionId.startsWith("restock:")) {
    const itemId = actionId.slice(8);
    const found = catalogStore.findItemById(catalog, itemId);
    const itemName = found ? found.item.name : itemId;

    await leadStore.saveLead({
      phone: from,
      profileName,
      customerName: profileName || "Customer",
      requirement: itemName,
      preferredTime: "On Restock",
      source: "Restock Alert",
      productId: itemId,
      status: "WAITING",
    });

    resetFlowKeepCart(session);
    return wa.sendButtons(
      from,
      `🔔 *Restock Alert Set!*\n\nWe'll notify you right here on WhatsApp as soon as *${itemName}* is back in stock.`,
      [
        { id: "btn_products", title: "🛍️ Browse Catalog" },
        { id: "btn_cart", title: "🛒 My Cart" },
      ]
    );
  }

  // Restock / general callback request
  if (actionId === "btn_callback") {
    session.step = "AWAITING_NAME";
    return wa.sendText(
      from,
      "We'd be happy to help! 😊\n\n*Step 1 of 3:* What is your *full name*?\n_(Reply 'cancel' anytime to go back)_"
    );
  }

  if (session.step === "AWAITING_NAME") {
    session.data = { customerName: text };
    session.step = "AWAITING_REQUIREMENT";
    return wa.sendText(
      from,
      `Thanks, *${text}*! 👍\n\n*Step 2 of 3:* Which *product or restock alert* do you need?`
    );
  }

  if (session.step === "AWAITING_REQUIREMENT") {
    session.data.requirement = text;
    session.step = "AWAITING_TIME";
    return wa.sendText(
      from,
      `*Step 3 of 3:* Best time to call/message you? (e.g., *Morning*, *Evening*, *Now*)`
    );
  }

  if (session.step === "AWAITING_TIME") {
    const lead = await leadStore.saveLead({
      phone: from,
      profileName,
      customerName: session.data.customerName,
      requirement: session.data.requirement,
      preferredTime: text || "Anytime",
    });
    resetFlowKeepCart(session);

    return wa.sendButtons(
      from,
      `✅ *Thank you, ${lead.customerName}!*\nWe saved your request for *${lead.requirement}* and will contact you (${lead.preferredTime}).`,
      [
        { id: "btn_products", title: "🛍️ Browse Catalog" },
        { id: "btn_store_info", title: "🕒 Store Info" },
      ]
    );
  }

  // Smart keyword product search (e.g., user types "kettle" or "detergent")
  const searchMatches = catalogStore.searchItems(catalog, text);
  if (searchMatches.length === 1) {
    return sendProductDetail(from, searchMatches[0].item, currency);
  }
  if (searchMatches.length > 1) {
    const rows = searchMatches.map(({ item }) => ({
      id: `item:${item.id}`,
      title: item.name.slice(0, 24),
      description: `${catalogStore.formatPrice(item.price, currency)}/${item.unit} • ${catalogStore.getStockLabel(item.qty)}`.slice(0, 72),
    }));
    return wa.sendList(
      from,
      `Found ${searchMatches.length} matching products for "*${text}*":`,
      "View Results",
      [{ title: "Search Results", rows }],
      "🔎 Live Stock & Price"
    );
  }

  // Fallback
  return sendMainMenu(from, profileName, catalog, session);
}

function toSafe(v) {
  return String(v || "");
}

module.exports = {
  handleIncomingMessage,
  clearSession,
  getSession,
};
