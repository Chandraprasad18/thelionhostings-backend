const express = require("express");
const fs = require("fs");
const path = require("path");

const router = express.Router();

const DATA_DIR = path.join(__dirname, "..", "data");
const PRICING_FILE = path.join(DATA_DIR, "googleWorkspacePricing.json");

const DEFAULT_STARTING_PRICE = 90.0;

const DEFAULT_ADDONS = {
  websiteSecurityYearly: 1188.0,
  xcitiumMonthly: 130.0,
};

const DEFAULT_PLANS = [
  {
    name: "Business Starter",
    price: 90.0,
    oldPrice: 150.0,
    discount: "40%",
    storage: "30GB Cloud Storage",
    accounts: "Upto 20 accounts",
  },
  {
    name: "Business Standard",
    price: 877.64,
    oldPrice: 982.8,
    discount: "10.7%",
    storage: "2TB Cloud Storage",
    accounts: "Upto 20 accounts",
  },
  {
    name: "Business Plus",
    price: 1630.8,
    oldPrice: null,
    discount: null,
    storage: "5TB Cloud Storage",
  },
  {
    name: "Enterprise Plus",
    price: 2614.8,
    oldPrice: null,
    discount: null,
    storage: "Unlimited Cloud Storage",
  },
];

const toSafeNumber = (value) => {
  const num = Number(String(value ?? "").replace(/,/g, "").trim());
  return Number.isFinite(num) && num >= 0 ? num : null;
};

const readPricing = () => {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const fallback = {
    updatedAt: new Date().toISOString(),
    startingPrice: DEFAULT_STARTING_PRICE,
    plans: DEFAULT_PLANS.map((p) => ({ ...p })),
    prices: null,
    addons: { ...DEFAULT_ADDONS },
  };

  if (!fs.existsSync(PRICING_FILE)) {
    fs.writeFileSync(PRICING_FILE, JSON.stringify(fallback, null, 2), "utf8");
    return fallback;
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(PRICING_FILE, "utf8"));
    const starterPlanPrice = Array.isArray(parsed.plans)
      ? toSafeNumber(
          parsed.plans.find(
            (p) => String(p?.name || "").toLowerCase() === "business starter"
          )?.price
        )
      : null;

    return {
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      startingPrice:
        toSafeNumber(parsed.startingPrice) ??
        starterPlanPrice ??
        DEFAULT_STARTING_PRICE,
      plans: Array.isArray(parsed.plans) ? parsed.plans : fallback.plans,
      prices:
        parsed?.prices && typeof parsed.prices === "object"
          ? parsed.prices
          : null,
      addons: { ...DEFAULT_ADDONS, ...(parsed.addons || {}) },
    };
  } catch {
    return fallback;
  }
};

const writePricing = (data) => {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(PRICING_FILE, JSON.stringify(data, null, 2), "utf8");
};

const updatePricingStore = (body = {}) => {
  const store = readPricing();

  const nextStartingPrice = toSafeNumber(
    body.startingPrice ?? body.pricePerAccount
  );
  if (nextStartingPrice !== null) {
    store.startingPrice = nextStartingPrice;
  }

  if (Array.isArray(body.plans) && body.plans.length) {
    const planMap = new Map(
      store.plans.map((p) => [String(p.name || "").toLowerCase(), { ...p }])
    );

    for (const item of body.plans) {
      if (!item?.name) continue;
      const key = String(item.name).trim().toLowerCase();
      const existing = planMap.get(key) || { name: String(item.name).trim() };
      const nextPrice = toSafeNumber(item.price);

      planMap.set(key, {
        ...existing,
        price: nextPrice !== null ? nextPrice : existing.price,
        oldPrice:
          item.oldPrice !== undefined
            ? toSafeNumber(item.oldPrice)
            : existing.oldPrice,
        discount:
          item.discount !== undefined ? item.discount : existing.discount,
        storage: item.storage || existing.storage,
        accounts: item.accounts || existing.accounts,
      });

      if (key === "business starter" && nextPrice !== null && nextStartingPrice === null) {
        store.startingPrice = nextPrice;
      }
    }

    store.plans = Array.from(planMap.values());
  }

  if (body.prices && typeof body.prices === "object") {
    store.prices = { ...(store.prices || {}), ...body.prices };
  }

  if (body.addons && typeof body.addons === "object") {
    const sec = toSafeNumber(body.addons.websiteSecurityYearly);
    const xci = toSafeNumber(body.addons.xcitiumMonthly);
    if (sec !== null) store.addons.websiteSecurityYearly = sec;
    if (xci !== null) store.addons.xcitiumMonthly = xci;
  }

  store.updatedAt = new Date().toISOString();
  writePricing(store);
  return store;
};

router.get("/", (req, res) => {
  res.json({ ok: true, ...readPricing() });
});

router.get("/pricing", (req, res) => {
  res.json({ ok: true, ...readPricing() });
});

router.put("/pricing", (req, res) => {
  const updated = updatePricingStore(req.body);
  res.json({ ok: true, ...updated });
});

router.post("/pricing", (req, res) => {
  const updated = updatePricingStore(req.body);
  res.json({ ok: true, ...updated });
});

module.exports = router;