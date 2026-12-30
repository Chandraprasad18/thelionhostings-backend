const express = require("express");
const fs = require("fs");
const path = require("path");

const router = express.Router();
const DATA_FILE = path.join(
  __dirname,
  "data",
  "websiteSecurityPricing.json"
);

const DEFAULT_PLANS = [
  {
    name: "Basic",
    price: 1188.0,
    frequency: "Weekly",
    removal: "Once During Initial Scan",
  },
  {
    name: "Professional",
    price: 3000.0,
    frequency: "Daily",
    removal: "Up to twice a month",
  },
  {
    name: "Premium",
    price: 3588.0,
    frequency: "Ongoing",
    removal: "Unlimited",
  },
];

const DEFAULT_ADDONS = {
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
    plans: DEFAULT_PLANS.map((p) => ({ ...p })),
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
      plans: Array.isArray(parsed.plans) ? parsed.plans : fallback.plans,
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

// GET /api/website-security/pricing
router.get("/pricing", (req, res) => {
  const store = ensureStore();
  res.json({
    ok: true,
    updatedAt: store.updatedAt,
    plans: store.plans,
    addons: store.addons,
  });
});

// PUT /api/website-security/pricing
router.put("/pricing", (req, res) => {
  const store = ensureStore();
  const incoming = Array.isArray(req.body?.plans) ? req.body.plans : [];

  if (incoming.length) {
    const map = new Map(
      store.plans.map((p) => [p.name.toLowerCase(), { ...p }])
    );
    for (const item of incoming) {
      if (!item?.name) continue;
      const key = String(item.name).trim().toLowerCase();
      const existing = map.get(key) || { name: item.name.trim() };
      const price = toNumber(item.price);
      map.set(key, {
        ...existing,
        price: price !== null ? price : existing.price,
        frequency: item.frequency || existing.frequency,
        removal: item.removal || existing.removal,
      });
    }
    store.plans = Array.from(map.values());
  }

  if (req.body?.addons && typeof req.body.addons === "object") {
    const xci = toNumber(req.body.addons.xcitiumMonthly);
    if (xci !== null) store.addons.xcitiumMonthly = xci;
  }

  saveStore(store);
  res.json({
    ok: true,
    updatedAt: store.updatedAt,
    plans: store.plans,
    addons: store.addons,
  });
});

// PATCH /api/website-security/pricing/:planName
router.patch("/pricing/:planName", (req, res) => {
  const target = decodeURIComponent(req.params.planName || "")
    .trim()
    .toLowerCase();
  const store = ensureStore();
  const idx = store.plans.findIndex((p) => p.name.toLowerCase() === target);
  if (idx === -1) {
    return res.status(404).json({ ok: false, error: "Plan not found" });
  }
  const price = toNumber(req.body?.price);
  if (price !== null) store.plans[idx].price = price;
  if (req.body?.frequency) store.plans[idx].frequency = req.body.frequency;
  if (req.body?.removal) store.plans[idx].removal = req.body.removal;
  saveStore(store);
  res.json({
    ok: true,
    updatedAt: store.updatedAt,
    plan: store.plans[idx],
    plans: store.plans,
  });
});

// POST /api/website-security/pricing/reset
router.post("/pricing/reset", (req, res) => {
  const store = ensureStore();
  store.plans = DEFAULT_PLANS.map((p) => ({ ...p }));
  store.addons = { ...DEFAULT_ADDONS };
  saveStore(store);
  res.json({
    ok: true,
    updatedAt: store.updatedAt,
    plans: store.plans,
    addons: store.addons,
  });
});

module.exports = router;