const express = require("express");
const fs = require("fs");
const path = require("path");

const router = express.Router();

const DATA_DIR = path.join(__dirname, "data");
const PRICING_FILE = path.join(DATA_DIR, "enterpriseEmailPricing.json");
const CART_FILE = path.join(DATA_DIR, "enterpriseEmailCart.json");

const DEFAULT_ADDONS = {
  websiteSecurityYearly: 1188.0,
  xcitiumMonthly: 130.0,
};

const toSafeNumber = (value) => {
  const num = Number(String(value ?? "").replace(/,/g, "").trim());
  return Number.isFinite(num) && num >= 0 ? num : null;
};

const ensureDir = () => fs.mkdirSync(DATA_DIR, { recursive: true });

const readJson = (filePath, fallback) => {
  ensureDir();
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify(fallback, null, 2), "utf8");
    return fallback;
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
};

const writeJson = (filePath, data) => {
  ensureDir();
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
};

const getPricingStore = () => {
  const fallback = {
    updatedAt: new Date().toISOString(),
    pricePerAccount: 90.0,
    addons: { ...DEFAULT_ADDONS },
  };
  const parsed = readJson(PRICING_FILE, fallback);
  return {
    updatedAt: parsed.updatedAt || new Date().toISOString(),
    pricePerAccount: toSafeNumber(parsed.pricePerAccount) ?? 90.0,
    addons: { ...DEFAULT_ADDONS, ...(parsed.addons || {}) },
  };
};

const getCartKey = (req) => {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const customerId = String(
    req.query.customerId || req.body?.customerId || "guest"
  ).trim();
  return token ? `token:${token.slice(-16)}` : `customer:${customerId}`;
};

const getCartStore = () => {
  const parsed = readJson(CART_FILE, { carts: {} });
  return {
    carts: parsed?.carts && typeof parsed.carts === "object" ? parsed.carts : {},
  };
};

/* GET /api/enterprise-email/pricing */
router.get("/pricing", (req, res) => {
  res.json({ ok: true, ...getPricingStore() });
});

/* PUT /api/enterprise-email/pricing */
router.put("/pricing", (req, res) => {
  const store = getPricingStore();
  const nextPrice = toSafeNumber(req.body?.pricePerAccount ?? req.body?.price);
  if (nextPrice !== null) store.pricePerAccount = nextPrice;

  if (req.body?.addons && typeof req.body.addons === "object") {
    const sec = toSafeNumber(req.body.addons.websiteSecurityYearly);
    const xci = toSafeNumber(req.body.addons.xcitiumMonthly);
    if (sec !== null) store.addons.websiteSecurityYearly = sec;
    if (xci !== null) store.addons.xcitiumMonthly = xci;
  }

  store.updatedAt = new Date().toISOString();
  writeJson(PRICING_FILE, store);
  res.json({ ok: true, ...store });
});

/* POST /api/enterprise-email/pricing/reset */
router.post("/pricing/reset", (req, res) => {
  const store = {
    updatedAt: new Date().toISOString(),
    pricePerAccount: 90.0,
    addons: { ...DEFAULT_ADDONS },
  };
  writeJson(PRICING_FILE, store);
  res.json({ ok: true, ...store });
});

/* GET /api/enterprise-email/cart */
router.get("/cart", (req, res) => {
  const key = getCartKey(req);
  const store = getCartStore();
  const items = Array.isArray(store.carts[key]) ? store.carts[key] : [];
  res.json({ ok: true, items });
});

/* POST /api/enterprise-email/cart */
router.post("/cart", (req, res) => {
  const item = req.body || {};
  const itemKey = String(
    item.itemKey || item.id || `enterprise-email-${Date.now()}`
  );
  const qty = Math.max(1, Number(item.quantity) || 1);
  const key = getCartKey(req);
  const store = getCartStore();
  const items = Array.isArray(store.carts[key]) ? [...store.carts[key]] : [];

  const idx = items.findIndex((i) => i.itemKey === itemKey);
  if (idx >= 0) {
    items[idx] = {
      ...items[idx],
      ...item,
      itemKey,
      quantity: (Number(items[idx].quantity) || 1) + qty,
    };
  } else {
    items.push({ ...item, itemKey, quantity: qty });
  }

  store.carts[key] = items;
  writeJson(CART_FILE, store);
  res.status(201).json({ ok: true, items });
});

/* DELETE /api/enterprise-email/cart/:itemKey */
router.delete("/cart/:itemKey", (req, res) => {
  const targetKey = decodeURIComponent(req.params.itemKey || "");
  const key = getCartKey(req);
  const store = getCartStore();
  const items = Array.isArray(store.carts[key]) ? [...store.carts[key]] : [];
  store.carts[key] = items.filter((i) => i.itemKey !== targetKey);
  writeJson(CART_FILE, store);
  res.json({ ok: true, items: store.carts[key] });
});

module.exports = router;