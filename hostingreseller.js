const express = require("express");
const fs = require("fs");
const path = require("path");

const router = express.Router();
const DATA_FILE = path.join(__dirname, "data", "resellerHostingPricing.json");

const DEFAULT_REGION_PRICING = {
  rates: {
    Essential: {
      "3 Years": 799.0,
      "2 Years": 899.0,
      "1 Year": 1198.8,
      "6 Months": 1498.8,
      "3 Months": 1898.8,
      "1 Month": 2278.8,
    },
    Advance: {
      "3 Years": 899.0,
      "2 Years": 999.0,
      "1 Year": 1318.8,
      "6 Months": 1618.8,
      "3 Months": 2098.8,
      "1 Month": 2398.8,
    },
    Pro: {
      "3 Years": 1499.0,
      "2 Years": 1699.0,
      "1 Year": 2098.8,
      "6 Months": 2398.8,
      "3 Months": 2798.8,
      "1 Month": 3238.8,
    },
    Ultimate: {
      "3 Years": 2499.0,
      "2 Years": 2799.0,
      "1 Year": 3598.8,
      "6 Months": 4298.8,
      "3 Months": 5198.8,
      "1 Month": 5998.8,
    },
  },
  addons: {
    websiteSecurityYearly: 1188.0,
    xcitiumMonthly: 130.0,
  },
};

const normalizeRegion = (value) =>
  String(value || "IN").trim().toUpperCase() === "US" ? "US" : "IN";

const toNumber = (value) => {
  const num = Number(String(value ?? "").replace(/,/g, "").trim());
  return Number.isFinite(num) && num >= 0 ? num : null;
};

const ensureStore = () => {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const fallback = {
    updatedAt: new Date().toISOString(),
    regions: {
      IN: JSON.parse(JSON.stringify(DEFAULT_REGION_PRICING)),
      US: JSON.parse(JSON.stringify(DEFAULT_REGION_PRICING)),
    },
  };
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(fallback, null, 2), "utf8");
    return fallback;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return {
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      regions: {
        IN: parsed?.regions?.IN || fallback.regions.IN,
        US: parsed?.regions?.US || fallback.regions.US,
      },
    };
  } catch {
    return fallback;
  }
};

const saveStore = (store) => {
  store.updatedAt = new Date().toISOString();
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), "utf8");
};

// GET /api/reseller-hosting/pricing?region=IN
router.get("/pricing", (req, res) => {
  const region = normalizeRegion(req.query.region);
  const store = ensureStore();
  res.json({
    ok: true,
    region,
    updatedAt: store.updatedAt,
    pricing: store.regions[region],
    regions: store.regions,
  });
});

// PUT /api/reseller-hosting/pricing
router.put("/pricing", (req, res) => {
  const region = normalizeRegion(req.body?.region);
  const store = ensureStore();
  const target = store.regions[region];

  if (req.body?.rates && typeof req.body.rates === "object") {
    for (const [planName, periods] of Object.entries(req.body.rates)) {
      if (!periods || typeof periods !== "object") continue;
      target.rates[planName] = target.rates[planName] || {};
      for (const [period, val] of Object.entries(periods)) {
        const num = toNumber(val);
        if (num !== null) target.rates[planName][period] = num;
      }
    }
  }

  if (req.body?.addons && typeof req.body.addons === "object") {
    for (const [k, val] of Object.entries(req.body.addons)) {
      const num = toNumber(val);
      if (num !== null) target.addons[k] = num;
    }
  }

  saveStore(store);
  res.json({
    ok: true,
    region,
    updatedAt: store.updatedAt,
    pricing: target,
    regions: store.regions,
  });
});

// POST /api/reseller-hosting/pricing/reset
router.post("/pricing/reset", (req, res) => {
  const region = req.query.region ? normalizeRegion(req.query.region) : null;
  const store = ensureStore();
  if (region) {
    store.regions[region] = JSON.parse(JSON.stringify(DEFAULT_REGION_PRICING));
  } else {
    store.regions = {
      IN: JSON.parse(JSON.stringify(DEFAULT_REGION_PRICING)),
      US: JSON.parse(JSON.stringify(DEFAULT_REGION_PRICING)),
    };
  }
  saveStore(store);
  res.json({ ok: true, updatedAt: store.updatedAt, regions: store.regions });
});

module.exports = router;