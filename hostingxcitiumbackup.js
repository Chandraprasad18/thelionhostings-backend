const express = require("express");
const fs = require("fs");
const path = require("path");

const router = express.Router();
const DATA_FILE = path.join(
  __dirname,
  "data",
  "xcitiumBackupPricing.json"
);

const DEFAULT_PLANS = [
  {
    name: "Basic",
    price: 130.0,
    durations: [
      { label: "2 Years", rate: 130.0 },
      { label: "1 Year", rate: 140.0 },
      { label: "6 Months", rate: 150.0 },
    ],
  },
  {
    name: "Deluxe",
    price: 260.0,
    durations: [
      { label: "2 Years", rate: 260.0 },
      { label: "1 Year", rate: 270.0 },
      { label: "6 Months", rate: 280.0 },
    ],
  },
  {
    name: "Professional",
    price: 366.0,
    durations: [{ label: "6 Months", rate: 366.0 }],
  },
  {
    name: "Pro+",
    price: 690.0,
    durations: [{ label: "6 Months", rate: 690.0 }],
  },
];

const DEFAULT_ADDONS = {
  websiteSecurityYearly: 1188.0,
};

const toNumber = (value) => {
  const num = Number(String(value ?? "").replace(/,/g, "").trim());
  return Number.isFinite(num) && num >= 0 ? num : null;
};

const ensureStore = () => {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const fallback = {
    updatedAt: new Date().toISOString(),
    plans: DEFAULT_PLANS.map((p) => ({
      ...p,
      durations: p.durations.map((d) => ({ ...d })),
    })),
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

// GET /api/xcitium-backup/pricing
router.get("/pricing", (req, res) => {
  const store = ensureStore();
  res.json({
    ok: true,
    updatedAt: store.updatedAt,
    plans: store.plans,
    addons: store.addons,
  });
});

// PUT /api/xcitium-backup/pricing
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
      const existing = map.get(key) || { name: item.name.trim(), durations: [] };
      const price = toNumber(item.price);
      map.set(key, {
        ...existing,
        price: price !== null ? price : existing.price,
        durations: Array.isArray(item.durations)
          ? item.durations
          : existing.durations,
      });
    }
    store.plans = Array.from(map.values());
  }

  if (req.body?.addons && typeof req.body.addons === "object") {
    const sec = toNumber(req.body.addons.websiteSecurityYearly);
    if (sec !== null) store.addons.websiteSecurityYearly = sec;
  }

  saveStore(store);
  res.json({
    ok: true,
    updatedAt: store.updatedAt,
    plans: store.plans,
    addons: store.addons,
  });
});

// PATCH /api/xcitium-backup/pricing/:planName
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
  if (Array.isArray(req.body?.durations)) {
    store.plans[idx].durations = req.body.durations;
  }
  saveStore(store);
  res.json({
    ok: true,
    updatedAt: store.updatedAt,
    plan: store.plans[idx],
    plans: store.plans,
  });
});

// POST /api/xcitium-backup/pricing/reset
router.post("/pricing/reset", (req, res) => {
  const store = ensureStore();
  store.plans = DEFAULT_PLANS.map((p) => ({
    ...p,
    durations: p.durations.map((d) => ({ ...d })),
  }));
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