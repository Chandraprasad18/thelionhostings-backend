const express = require("express");
const fs = require("fs");
const path = require("path");
const router = express.Router();

const PRICING_FILE = path.join(__dirname, "../data/domainPricing.json");

const DEFAULT_STORE = {
  currency: "INR",
  protectYearlyPrice: 194.7,
  tldPrices: { com: 2500, net: 1500, in: 900, ai: 8638.8 },
  oldPrices: {},
  minYears: { ai: 2 },
  ratesFromInr: { INR: 1, USD: 0.0117, EUR: 0.0108, GBP: 0.0092, TRY: 0.41 },
  updatedAt: new Date().toISOString(),
};

const readStore = () => {
  try {
    if (!fs.existsSync(PRICING_FILE)) return { ...DEFAULT_STORE };
    const parsed = JSON.parse(fs.readFileSync(PRICING_FILE, "utf8"));
    return {
      ...DEFAULT_STORE,
      ...parsed,
      tldPrices: { ...DEFAULT_STORE.tldPrices, ...(parsed.tldPrices || {}) },
      ratesFromInr: { ...DEFAULT_STORE.ratesFromInr, ...(parsed.ratesFromInr || {}) },
    };
  } catch {
    return { ...DEFAULT_STORE };
  }
};

const writeStore = (data) => {
  fs.mkdirSync(path.dirname(PRICING_FILE), { recursive: true });
  fs.writeFileSync(PRICING_FILE, JSON.stringify(data, null, 2), "utf8");
};

// Public/Frontend: Live amount fetch
router.get("/pricing", (req, res) => {
  res.set("Cache-Control", "no-store");
  const store = readStore();
  return res.json({ ok: true, source: "admin", ...store });
});

// Admin Panel: Direct price update
router.put("/pricing", (req, res) => {
  const current = readStore();
  const body = req.body || {};

  const cleanTlds = { ...current.tldPrices };
  if (body.tldPrices && typeof body.tldPrices === "object") {
    for (const [k, v] of Object.entries(body.tldPrices)) {
      const tld = String(k).replace(/^\./, "").toLowerCase();
      const num = Number(v);
      if (tld && Number.isFinite(num) && num > 0) cleanTlds[tld] = num;
    }
  }

  const next = {
    ...current,
    currency: "INR",
    protectYearlyPrice:
      Number(body.protectYearlyPrice) > 0
        ? Number(body.protectYearlyPrice)
        : current.protectYearlyPrice,
    tldPrices: cleanTlds,
    oldPrices: body.oldPrices && typeof body.oldPrices === "object" ? body.oldPrices : current.oldPrices,
    minYears: body.minYears && typeof body.minYears === "object" ? { ...current.minYears, ...body.minYears } : current.minYears,
    ratesFromInr:
      body.ratesFromInr && typeof body.ratesFromInr === "object"
        ? { ...current.ratesFromInr, ...body.ratesFromInr }
        : current.ratesFromInr,
    updatedAt: new Date().toISOString(),
  };

  writeStore(next);
  return res.json({ ok: true, source: "admin", ...next });
});

module.exports = router;