const express = require("express");
const fs = require("fs");
const path = require("path");

const router = express.Router();

const DATA_FILE = path.join(
  __dirname,
  "data",
  "dedicatedServersPricing.json"
);

const DEFAULT_PLANS = [
  {
    name: "Mach-1",
    prices: {
      "1 Year": 9358.8,
      "6 Months": 11518.8,
      "3 Months": 11998.8,
      "1 Month": 12478.8,
    },
  },
  {
    name: "Mach-3",
    prices: {
      "1 Year": 10078.8,
      "6 Months": 12598.8,
      "3 Months": 13078.8,
      "1 Month": 13558.8,
    },
  },
  {
    name: "Mach-2",
    prices: {
      "1 Year": 10078.8,
      "6 Months": 12598.8,
      "3 Months": 13078.8,
      "1 Month": 13558.8,
    },
  },
  {
    name: "Mach-4",
    prices: {
      "1 Year": 13498.8,
      "6 Months": 15298.8,
      "3 Months": 15778.8,
      "1 Month": 16258.8,
    },
  },
];

const DEFAULT_STORE = {
  updatedAt: new Date().toISOString(),
  plans: DEFAULT_PLANS.map((p) => ({ ...p, prices: { ...p.prices } })),
};

const toNumber = (value) => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const cleaned = value.replace(/,/g, "").trim();
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

const sanitizePricesMap = (rawPrices) => {
  if (!rawPrices || typeof rawPrices !== "object") return {};
  const result = {};
  for (const [tenure, amount] of Object.entries(rawPrices)) {
    const num = toNumber(amount);
    if (num !== null && num >= 0) {
      result[tenure] = num;
    }
  }
  return result;
};

const ensureStore = () => {
  const dir = path.dirname(DATA_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(DEFAULT_STORE, null, 2), "utf8");
    return JSON.parse(JSON.stringify(DEFAULT_STORE));
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return {
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      plans: Array.isArray(parsed.plans)
        ? parsed.plans
        : JSON.parse(JSON.stringify(DEFAULT_STORE.plans)),
    };
  } catch {
    return JSON.parse(JSON.stringify(DEFAULT_STORE));
  }
};

const saveStore = (store) => {
  store.updatedAt = new Date().toISOString();
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), "utf8");
};

// GET /api/dedicated-servers/pricing
router.get("/pricing", (req, res) => {
  const store = ensureStore();
  return res.json({
    ok: true,
    updatedAt: store.updatedAt,
    plans: store.plans,
  });
});

// PUT /api/dedicated-servers/pricing
router.put("/pricing", (req, res) => {
  const incomingPlans = Array.isArray(req.body?.plans) ? req.body.plans : [];
  if (incomingPlans.length === 0) {
    return res.status(400).json({
      ok: false,
      error: "Provide a non-empty 'plans' array.",
    });
  }

  const store = ensureStore();
  const planMap = new Map(
    store.plans.map((p) => [
      p.name.toLowerCase(),
      { ...p, prices: { ...(p.prices || {}) } },
    ])
  );

  for (const item of incomingPlans) {
    if (!item?.name) continue;
    const key = String(item.name).trim().toLowerCase();
    const existing = planMap.get(key) || { name: item.name.trim(), prices: {} };
    planMap.set(key, {
      ...existing,
      name: item.name.trim(),
      prices: {
        ...existing.prices,
        ...sanitizePricesMap(item.prices),
      },
    });
  }

  store.plans = Array.from(planMap.values());
  saveStore(store);

  return res.json({
    ok: true,
    message: "Dedicated server pricing updated",
    updatedAt: store.updatedAt,
    plans: store.plans,
  });
});

// PATCH /api/dedicated-servers/pricing/:planName
router.patch("/pricing/:planName", (req, res) => {
  const targetName = decodeURIComponent(req.params.planName || "")
    .trim()
    .toLowerCase();
  const store = ensureStore();
  const idx = store.plans.findIndex((p) => p.name.toLowerCase() === targetName);

  if (idx === -1) {
    return res.status(404).json({
      ok: false,
      error: `Plan '${req.params.planName}' not found`,
    });
  }

  const incomingPrices = sanitizePricesMap(req.body?.prices);
  store.plans[idx] = {
    ...store.plans[idx],
    prices: {
      ...(store.plans[idx].prices || {}),
      ...incomingPrices,
    },
  };

  saveStore(store);

  return res.json({
    ok: true,
    message: `Updated ${store.plans[idx].name}`,
    updatedAt: store.updatedAt,
    plan: store.plans[idx],
    plans: store.plans,
  });
});

// POST /api/dedicated-servers/pricing/reset
router.post("/pricing/reset", (req, res) => {
  const store = ensureStore();
  store.plans = JSON.parse(JSON.stringify(DEFAULT_STORE.plans));
  saveStore(store);

  return res.json({
    ok: true,
    message: "Reset dedicated server pricing to defaults",
    updatedAt: store.updatedAt,
    plans: store.plans,
  });
});

module.exports = router;