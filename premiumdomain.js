// premiumdomain.js
const fs = require("fs");
const path = require("path");
const router = require("express").Router();
const rcClient = require("./rcClient");

const PRICING_FILE = path.join(__dirname, "premium-domain-pricing.json");
const DOMAIN_PRICING_FILE = path.join(__dirname, "domain-pricing.json");

const DEFAULT_RATES_FROM_INR = {
  INR: 1,
  USD: 0.0117,
  EUR: 0.0108,
  GBP: 0.0092,
  TRY: 0.41,
};

const DEFAULT_CONFIG = {
  currency: "INR",
  defaultMaxPriceInr: 100000,
  tldMultipliers: {
    com: 1,
    in: 0.75,
    net: 0.9,
    org: 0.95,
    ai: 2.2,
  },
  suggestionRules: [
    { prefix: "", suffix: "pro", tld: "com", multiplier: 14.2, minInr: 28385 },
    { prefix: "vip", suffix: "", tld: "com", multiplier: 20.5, minInr: 40979 },
    { prefix: "dev", suffix: "", tld: "com", multiplier: 18.8, minInr: 37581 },
    { prefix: "", suffix: "hub", tld: "com", multiplier: 19.4, minInr: 38820 },
    { prefix: "get", suffix: "", tld: "com", multiplier: 48.0, minInr: 95952 },
    { prefix: "", suffix: "lab", tld: "com", multiplier: 27.2, minInr: 54372 },
    { prefix: "app", suffix: "", tld: "com", multiplier: 29.3, minInr: 58570 },
    { prefix: "ask", suffix: "", tld: "com", multiplier: 44.5, minInr: 88955 },
    { prefix: "", suffix: "studio", tld: "com", multiplier: 34.0, minInr: 67966 },
    { prefix: "", suffix: "zone", tld: "com", multiplier: 31.5, minInr: 62968 },
    { prefix: "top", suffix: "", tld: "com", multiplier: 42.0, minInr: 83958 },
    { prefix: "go", suffix: "", tld: "com", multiplier: 14.6, minInr: 29185 },
    { prefix: "the", suffix: "", tld: "com", multiplier: 12.6, minInr: 25187 },
    { prefix: "", suffix: "hq", tld: "com", multiplier: 11.4, minInr: 22788 },
    { prefix: "royal", suffix: "", tld: "com", multiplier: 14.8, minInr: 29585 },
  ],
  ratesFromInr: { ...DEFAULT_RATES_FROM_INR },
  updatedAt: new Date().toISOString(),
};

function toPositiveNum(val) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function readConfig() {
  const saved = readJsonSafe(PRICING_FILE, {});
  return {
    ...DEFAULT_CONFIG,
    ...saved,
    tldMultipliers: {
      ...DEFAULT_CONFIG.tldMultipliers,
      ...(saved?.tldMultipliers || {}),
    },
    suggestionRules:
      Array.isArray(saved?.suggestionRules) && saved.suggestionRules.length
        ? saved.suggestionRules
        : DEFAULT_CONFIG.suggestionRules,
    ratesFromInr: {
      ...DEFAULT_RATES_FROM_INR,
      ...(saved?.ratesFromInr || {}),
    },
  };
}

function writeConfig(data) {
  fs.writeFileSync(PRICING_FILE, JSON.stringify(data, null, 2), "utf8");
}

function requireAdmin(req, res, next) {
  const key = process.env.ADMIN_API_KEY;
  if (!key || req.get("x-admin-key") !== key) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }
  return next();
}

function normalizeToInr(rawAmount, currency, ratesFromInr) {
  const amt = toPositiveNum(rawAmount);
  if (amt === null) return null;
  const curr = String(currency || "INR").trim().toUpperCase();
  if (curr === "INR") return amt;
  const rates = { ...DEFAULT_RATES_FROM_INR, ...(ratesFromInr || {}) };
  const rate = toPositiveNum(rates[curr]);
  return rate ? Number((amt / rate).toFixed(2)) : amt;
}

function getBaseTldPricesInr(config) {
  const domainPricing = readJsonSafe(DOMAIN_PRICING_FILE, {});
  const srcCurrency = domainPricing?.currency || config.currency || "INR";
  const rates = {
    ...DEFAULT_RATES_FROM_INR,
    ...(domainPricing?.ratesFromInr || {}),
    ...(config.ratesFromInr || {}),
  };
  const savedTlds = domainPricing?.tldPrices || {};

  const comBase = normalizeToInr(savedTlds.com, srcCurrency, rates) ?? 1999;

  const out = {};
  for (const [tld, mult] of Object.entries(config.tldMultipliers)) {
    const savedVal = normalizeToInr(savedTlds[tld], srcCurrency, rates);
    out[tld] =
      savedVal ?? Number((comBase * (toPositiveNum(mult) || 1)).toFixed(2));
  }
  out.com = comBase;
  return out;
}

function extractPriceFromRcPayload(payload, domainName, fallbackInr) {
  if (!payload || typeof payload !== "object") return fallbackInr;
  const candidates = [
    payload.price,
    payload.amount,
    payload.premiumPrice,
    payload.cost,
    payload?.[domainName]?.price,
    payload?.[domainName]?.amount,
    payload?.data?.price,
    payload?.data?.amount,
  ];
  for (const c of candidates) {
    const n = toPositiveNum(c);
    if (n !== null) return n;
  }
  return fallbackInr;
}

// GET /api/domains/premium-pricing
router.get("/premium-pricing", (req, res) => {
  res.set("Cache-Control", "no-store");
  const config = readConfig();
  const baseTldPricesInr = getBaseTldPricesInr(config);

  return res.status(200).json({
    ok: true,
    currency: "INR",
    version: config.updatedAt,
    baseTldPricesInr,
    config,
  });
});

// PUT /api/domains/premium-pricing
router.put("/premium-pricing", requireAdmin, (req, res) => {
  const current = readConfig();
  const body = req.body || {};
  const next = {
    ...current,
    defaultMaxPriceInr:
      toPositiveNum(body.defaultMaxPriceInr) ?? current.defaultMaxPriceInr,
    tldMultipliers: {
      ...current.tldMultipliers,
      ...(body.tldMultipliers && typeof body.tldMultipliers === "object"
        ? body.tldMultipliers
        : {}),
    },
    suggestionRules: Array.isArray(body.suggestionRules)
      ? body.suggestionRules
      : current.suggestionRules,
    ratesFromInr: {
      ...current.ratesFromInr,
      ...(body.ratesFromInr && typeof body.ratesFromInr === "object"
        ? body.ratesFromInr
        : {}),
    },
    updatedAt: new Date().toISOString(),
  };
  writeConfig(next);
  return res.status(200).json({
    ok: true,
    message: "Premium domain pricing updated",
    version: next.updatedAt,
    config: next,
  });
});

// GET /api/domains/premium-search?keyword=football&maxPrice=100000&tlds=com,in,net,org
router.get("/premium-search", async (req, res) => {
  res.set("Cache-Control", "no-store");

  const rawKeyword = String(req.query.keyword || "").trim().toLowerCase();
  const root =
    rawKeyword
      .replace(/^https?:\/\/(www\.)?/, "")
      .split(".")[0]
      .replace(/[^a-z0-9-]/g, "") || "lionhostings";

  const maxPriceInr = toPositiveNum(req.query.maxPrice) ?? 100000;
  const tlds = String(req.query.tlds || "com,in,net,org")
    .split(",")
    .map((t) => t.trim().replace(/^\./, "").toLowerCase())
    .filter(Boolean);

  const config = readConfig();
  const baseTldPricesInr = getBaseTldPricesInr(config);
  const comBaseInr = baseTldPricesInr.com || 1999;

  const items = [];
  const seen = new Set();

  const pushUnique = (domainName, priceInr, source) => {
    const cleanName = String(domainName || "").trim().toLowerCase();
    if (!cleanName || seen.has(cleanName)) return;
    seen.add(cleanName);
    items.push({
      domainName: cleanName,
      currency: "INR",
      priceInr: Number(Number(priceInr || comBaseInr).toFixed(2)),
      source,
    });
  };

  // 1. Dynamic rule-based candidates (uses live baseTldPricesInr & admin rules directly)
  const ruleItems = config.suggestionRules.map((rule) => {
    const tld = String(rule.tld || "com").replace(/^\./, "").toLowerCase();
    const base = baseTldPricesInr[tld] ?? comBaseInr;
    const mult = toPositiveNum(rule.multiplier) ?? 1;
    const minInr = toPositiveNum(rule.minInr) ?? 0;
    const domainName = `${rule.prefix || ""}${root}${rule.suffix || ""}.${tld}`;
    const priceInr = Math.max(base * mult, minInr);
    return { domainName, priceInr, source: "dynamic-rule" };
  });

  const withinBudget = ruleItems.filter((item) => item.priceInr <= maxPriceInr);
  const selectedRules =
    withinBudget.length > 0 ? withinBudget : ruleItems.slice(0, 8);
  selectedRules.forEach((r) => pushUnique(r.domainName, r.priceInr, r.source));

  // 2. Optional RC premium-check for exact root.tld
  const primaryDomain = `${root}.${tlds[0] || "com"}`;
  try {
    const premRes = await rcClient.get("/domains/premium-check", {
      params: { domainName: primaryDomain },
    });
    const dynamicPrice = extractPriceFromRcPayload(
      premRes?.data,
      primaryDomain,
      baseTldPricesInr[tlds[0] || "com"] || comBaseInr
    );
    pushUnique(primaryDomain, dynamicPrice, "rc-premium-check");
  } catch {
    // Fallback silently to dynamic pricing
  }

  // 3. Optional RC suggestions merged dynamically
  try {
    const sugRes = await rcClient.get("/domains/suggestions", {
      params: { keyword: root, noOfResults: 6 },
    });
    const rawSug = Array.isArray(sugRes?.data)
      ? sugRes.data
      : Array.isArray(sugRes?.data?.suggestions)
      ? sugRes.data.suggestions
      : [];
    rawSug.forEach((entry, idx) => {
      const name =
        typeof entry === "string"
          ? entry
          : entry?.domainName || entry?.domain || "";
      const tld = String(name).split(".").pop() || "com";
      const base = baseTldPricesInr[tld] ?? comBaseInr;
      const priceInr =
        toPositiveNum(entry?.price) ?? Number((base * (12 + idx * 2)).toFixed(2));
      if (priceInr <= maxPriceInr || items.length < 10) {
        pushUnique(name, priceInr, "rc-suggestion");
      }
    });
  } catch {
    // Fallback silently
  }

  return res.status(200).json({
    ok: true,
    currency: "INR",
    version: config.updatedAt,
    keyword: root,
    maxPriceInr,
    count: items.length,
    domains: items,
  });
});

module.exports = router;