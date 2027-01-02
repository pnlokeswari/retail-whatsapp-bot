const fs = require("fs");
const path = require("path");

const CATALOG_PATH = path.join(__dirname, "catalog.json");
const LOW_STOCK_THRESHOLD = 5;

function loadLocalCatalog() {
  return JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
}

function saveLocalCatalog(catalog) {
  fs.writeFileSync(CATALOG_PATH, JSON.stringify(catalog, null, 2), "utf8");
}

function getStockLabel(qty) {
  const n = Number(qty) || 0;
  if (n <= 0) return "Out of Stock";
  if (n <= LOW_STOCK_THRESHOLD) return `Low Stock (${n} left)`;
  return `In Stock (${n} left)`;
}

function formatPrice(price, currency = "₹") {
  return `${currency}${Number(price).toLocaleString("en-IN")}`;
}

/**
 * Loads catalog from Google Sheets (if configured via GOOGLE_SHEETS_WEBHOOK_URL)
 * and merges live price/qty over local catalog.json. Falls back cleanly to local.
 */
async function getCatalog() {
  const local = loadLocalCatalog();
  const sheetsUrl = process.env.GOOGLE_SHEETS_WEBHOOK_URL;
  if (!sheetsUrl || !sheetsUrl.startsWith("https://")) {
    return local;
  }

  try {
    const res = await fetch(`${sheetsUrl}?action=catalog`, { method: "GET" });
    if (!res.ok) return local;
    const data = await res.json();
    if (Array.isArray(data?.items) && data.items.length > 0) {
      const grouped = new Map();
      for (const row of data.items) {
        const catId = String(row.categoryId || "cat_general").trim();
        if (!grouped.has(catId)) {
          grouped.set(catId, {
            id: catId,
            title: String(row.categoryTitle || "Products").trim(),
            description: String(row.categoryDescription || "Browse available items").trim(),
            items: [],
          });
        }
        grouped.get(catId).items.push({
          id: String(row.id).trim(),
          name: String(row.name).trim(),
          price: Number(row.price) || 0,
          qty: Number(row.qty) || 0,
          unit: String(row.unit || "pc").trim(),
        });
      }
      local.categories = Array.from(grouped.values());
    }
  } catch (err) {
    console.warn("[Catalog Sheet Sync Fallback]", err.message);
  }
  return local;
}

function findItemById(catalog, itemId) {
  for (const cat of catalog.categories) {
    const found = cat.items.find((item) => item.id === itemId);
    if (found) return { item: found, category: cat };
  }
  return null;
}

function searchItems(catalog, query) {
  const q = String(query || "").trim().toLowerCase();
  if (q.length < 2) return [];
  const matches = [];
  for (const cat of catalog.categories) {
    for (const item of cat.items) {
      if (item.name.toLowerCase().includes(q) || cat.title.toLowerCase().includes(q)) {
        matches.push({ item, category: cat });
      }
    }
  }
  return matches.slice(0, 10);
}

/**
 * Validates stock against the live catalog (Google Sheets if configured, else local)
 * and deducts ordered quantities locally.
 * Returns { ok: boolean, errors: string[], updatedCatalog }
 */
async function reserveAndDeductStock(cartItems) {
  const liveCatalog = await getCatalog();
  const errors = [];

  // Re-validate every item against live stock before confirming
  for (const cartItem of cartItems) {
    const match = findItemById(liveCatalog, cartItem.id);
    if (!match) {
      errors.push(`${cartItem.name} is no longer available.`);
      continue;
    }
    if (match.item.qty < cartItem.qty) {
      errors.push(
        `${match.item.name}: only ${match.item.qty} ${match.item.unit}(s) left (you requested ${cartItem.qty}).`
      );
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  // Deduct stock in local catalog.json if present (Google Sheets deducts via doPost)
  const local = loadLocalCatalog();
  let changed = false;
  for (const cartItem of cartItems) {
    const localMatch = findItemById(local, cartItem.id);
    if (localMatch) {
      localMatch.item.qty = Math.max(0, Number(localMatch.item.qty) - Number(cartItem.qty));
      changed = true;
    }
  }

  if (changed) {
    saveLocalCatalog(local);
  }
  return { ok: true, errors: [], updatedCatalog: liveCatalog };
}

module.exports = {
  getCatalog,
  loadLocalCatalog,
  saveLocalCatalog,
  findItemById,
  searchItems,
  getStockLabel,
  formatPrice,
  reserveAndDeductStock,
};
