const express = require("express");
const fs = require("fs");
const path = require("path");

const router = express.Router();

const DATA_FILE = path.join(__dirname, "..", "data", "linuxKvmPricing.json");

const DEFAULT_PLANS = [
  { name: "NVMe 2", price: 334.8, prices: {} },
  { name: "NVMe 4", price: 382.8, prices: {} },
  { name: "NVMe 8", price: 970.8, prices: {} },
  { name: "NVMe 12", price: 1174.8, prices: {} },
  { name: "NVMe 12+", price: 1318.8, prices: {} },
  { name: "NVMe 16", price: 1618.8, prices: {} },
  { name: "NVMe 16+", price: 2098.8, prices: {} },
  { name: "NVMe 32", price: 2818.8, prices: {} },
];

const DEFAULT_STORE = {
  updatedAt: new Date().toISOString(),
  regions: {
    IN: { plans: DEFAULT_PLANS.map((p) => ({ ...p, prices: { ...p.prices } })) },
    US: { plans: DEFAULT_PLANS.map((p) => ({ ...p, prices: { ...p.prices } })) },
  },
};

const normalizeRegion = (value) => {
  const upper = String(value || "IN").trim().toUpperCase();
  return upper === "US" ? "US" : "IN";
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
    const raw = fs.readFileSync(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return {
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      regions: {
        IN: {
          plans: Array.isArray(parsed?.regions?.IN?.plans)
            ? parsed.regions.IN.plans
            : DEFAULT_STORE.regions.IN.plans,
        },
        US: {
          plans: Array.isArray(parsed?.regions?.US?.plans)
            ? parsed.regions.US.plans
            : DEFAULT_STORE.regions.US.plans,
        },
      },
    };
  } catch {
    return JSON.parse(JSON.stringify(DEFAULT_STORE));
  }
};

const saveStore = (store) => {
  store.updatedAt = new Date().toISOString();
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), "utf8");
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

// GET /api/linux-kvm/pricing?region=IN
router.get("/pricing", (req, res) => {
  const region = normalizeRegion(req.query.region);
  const store = ensureStore();
  const plans = store.regions[region]?.plans || DEFAULT_STORE.regions[region].plans;

  return res.json({
    ok: true,
    region,
    updatedAt: store.updatedAt,
    plans,
    regions: store.regions,
  });
});

// PUT /api/linux-kvm/pricing
// Supports either:
// 1) { region: "IN", plans: [{ name: "NVMe 2", price: 399, prices: { "1 Year": 410 } }] }
// 2) { regions: { IN: { plans: [...] }, US: { plans: [...] } } }
router.put("/pricing", (req, res) => {
  const store = ensureStore();
  const body = req.body || {};

  if (body.regions && typeof body.regions === "object") {
    for (const reg of ["IN", "US"]) {
      const incomingPlans = body.regions[reg]?.plans;
      if (Array.isArray(incomingPlans)) {
        const currentMap = new Map(
          store.regions[reg].plans.map((p) => [p.name.toLowerCase(), { ...p }])
        );
        for (const item of incomingPlans) {
          if (!item?.name) continue;
          const key = String(item.name).trim().toLowerCase();
          const existing = currentMap.get(key) || { name: item.name.trim(), price: 0, prices: {} };
          const priceNum = toNumber(item.price);
          currentMap.set(key, {
            ...existing,
            name: item.name.trim(),
            price: priceNum !== null && priceNum >= 0 ? priceNum : existing.price,
            prices:
              item.prices && typeof item.prices === "object"
                ? { ...existing.prices, ...sanitizePricesMap(item.prices) }
                : existing.prices,
          });
        }
        store.regions[reg].plans = Array.from(currentMap.values());
      }
    }
    saveStore(store);
    return res.json({
      ok: true,
      message: "Linux KVM pricing updated for regions",
      updatedAt: store.updatedAt,
      regions: store.regions,
    });
  }

  const region = normalizeRegion(body.region);
  const incomingPlans = Array.isArray(body.plans) ? body.plans : [];

  if (incomingPlans.length === 0) {
    return res.status(400).json({
      ok: false,
      error: "Provide a non-empty 'plans' array or 'regions' object.",
    });
  }

  const currentMap = new Map(
    store.regions[region].plans.map((p) => [p.name.toLowerCase(), { ...p }])
  );

  for (const item of incomingPlans) {
    if (!item?.name) continue;
    const key = String(item.name).trim().toLowerCase();
    const existing = currentMap.get(key) || { name: item.name.trim(), price: 0, prices: {} };
    const priceNum = toNumber(item.price);

    currentMap.set(key, {
      ...existing,
      name: item.name.trim(),
      price: priceNum !== null && priceNum >= 0 ? priceNum : existing.price,
      prices:
        item.prices && typeof item.prices === "object"
          ? { ...existing.prices, ...sanitizePricesMap(item.prices) }
          : existing.prices,
    });
  }

  store.regions[region].plans = Array.from(currentMap.values());
  saveStore(store);

  return res.json({
    ok: true,
    message: `Linux KVM pricing updated for ${region}`,
    region,
    updatedAt: store.updatedAt,
    plans: store.regions[region].plans,
    regions: store.regions,
  });
});

// PATCH /api/linux-kvm/pricing/:planName
router.patch("/pricing/:planName", (req, res) => {
  const region = normalizeRegion(req.query.region || req.body?.region);
  const targetName = decodeURIComponent(req.params.planName || "").trim().toLowerCase();
  const store = ensureStore();
  const plans = store.regions[region].plans;

  const idx = plans.findIndex((p) => p.name.toLowerCase() === targetName);
  if (idx === -1) {
    return res.status(404).json({
      ok: false,
      error: `Plan '${req.params.planName}' not found in region ${region}`,
    });
  }

  const { price, prices } = req.body || {};
  const priceNum = toNumber(price);

  if (priceNum !== null && priceNum >= 0) {
    plans[idx].price = priceNum;
  }
  if (prices && typeof prices === "object") {
    plans[idx].prices = {
      ...(plans[idx].prices || {}),
      ...sanitizePricesMap(prices),
    };
  }

  saveStore(store);

  return res.json({
    ok: true,
    message: `Updated ${plans[idx].name} (${region})`,
    region,
    updatedAt: store.updatedAt,
    plan: plans[idx],
    plans,
  });
});

// POST /api/linux-kvm/pricing/reset
router.post("/pricing/reset", (req, res) => {
  const region = req.query.region ? normalizeRegion(req.query.region) : null;
  const store = ensureStore();

  if (region) {
    store.regions[region] = {
      plans: DEFAULT_PLANS.map((p) => ({ ...p, prices: { ...p.prices } })),
    };
  } else {
    store.regions = JSON.parse(JSON.stringify(DEFAULT_STORE.regions));
  }

  saveStore(store);

  return res.json({
    ok: true,
    message: region ? `Reset ${region} pricing to defaults` : "Reset all pricing to defaults",
    updatedAt: store.updatedAt,
    regions: store.regions,
  });
});

module.exports = router;