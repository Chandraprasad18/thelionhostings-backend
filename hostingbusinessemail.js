const express = require("express");
const fs = require("fs");
const path = require("path");

const router = express.Router();
const DATA_FILE = path.join(
  __dirname,
  "data",
  "businessEmailPricing.json"
);

const DEFAULT_PRICING = {
  startingPrice: 24.0,
  accounts: 5,
  storage: "5GB/account",
  durationMonths: 1,
  pricePerAccount: 50.0,
  additionalStoragePrice: 36.0,
};

const DEFAULT_ADDONS = {
  websiteSecurityYearly: 1188.0,
  xcitiumMonthly: 130.0,
};

const toNumber = (value) => {
  const num = Number(String(value ?? "").replace(/,/g, "").trim());
  return Number.isFinite(num) && num >= 0 ? num : null;
};

const ensureStore = () => {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const fallback = {
    updatedAt: new Date().toISOString(),
    pricing: { ...DEFAULT_PRICING },
    addons: { ...DEFAULT_ADDONS },
  };
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(fallback, null, 2), "utf8");
    return fallback;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return {
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      pricing: { ...DEFAULT_PRICING, ...(parsed.pricing || {}) },
      addons: { ...DEFAULT_ADDONS, ...(parsed.addons || {}) },
    };
  } catch {
    return fallback;
  }
};

const saveStore = (store) => {
  store.updatedAt = new Date().toISOString();
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), "utf8");
};

// GET /api/business-email/pricing
router.get("/pricing", (req, res) => {
  const store = ensureStore();
  res.json({
    ok: true,
    updatedAt: store.updatedAt,
    pricing: store.pricing,
    addons: store.addons,
  });
});

// PUT / PATCH /api/business-email/pricing
const updatePricing = (req, res) => {
  const store = ensureStore();
  const src = req.body?.pricing && typeof req.body.pricing === "object"
    ? req.body.pricing
    : req.body || {};

  const numFields = [
    "startingPrice",
    "accounts",
    "durationMonths",
    "pricePerAccount",
    "additionalStoragePrice",
  ];
  for (const field of numFields) {
    const parsed = toNumber(src[field]);
    if (parsed !== null) {
      store.pricing[field] =
        field === "accounts" || field === "durationMonths"
          ? Math.max(1, Math.round(parsed))
          : parsed;
    }
  }
  if (typeof src.storage === "string" && src.storage.trim()) {
    store.pricing.storage = src.storage.trim();
  }

  const addonsSrc = req.body?.addons || src.addons;
  if (addonsSrc && typeof addonsSrc === "object") {
    const sec = toNumber(addonsSrc.websiteSecurityYearly);
    const xci = toNumber(addonsSrc.xcitiumMonthly);
    if (sec !== null) store.addons.websiteSecurityYearly = sec;
    if (xci !== null) store.addons.xcitiumMonthly = xci;
  }

  saveStore(store);
  res.json({
    ok: true,
    updatedAt: store.updatedAt,
    pricing: store.pricing,
    addons: store.addons,
  });
};

router.put("/pricing", updatePricing);
router.patch("/pricing", updatePricing);

// POST /api/business-email/pricing/reset
router.post("/pricing/reset", (req, res) => {
  const store = ensureStore();
  store.pricing = { ...DEFAULT_PRICING };
  store.addons = { ...DEFAULT_ADDONS };
  saveStore(store);
  res.json({
    ok: true,
    updatedAt: store.updatedAt,
    pricing: store.pricing,
    addons: store.addons,
  });
});

module.exports = router;