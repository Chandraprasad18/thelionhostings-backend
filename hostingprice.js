const fs = require("fs");
const path = require("path");
const express = require("express");

const router = express.Router();
const pricingFile = path.join(__dirname, "..", "data", "sharedHostingPricing.json");

const defaultPricing = {
  regions: {
    US: {
      note: "Best suited for visitors from US & world over",
      plans: [
        { name: "Standard", options: [{ months: 12, price: 108 }] },
        { name: "Business", options: [{ months: 3, price: 384 }] },
        { name: "Pro", options: [{ months: 12, price: 438 }] },
      ],
    },
    IN: {
      note: "Best suited for visitors from India",
      plans: [
        {
          name: "Basic Shared Hosting",
          options: [
            { months: 12, price: 100 },
            { months: 24, price: 100 },
          ],
        },
        { name: "Standard", options: [{ months: 12, price: 108 }] },
        {
          name: "Business",
          options: [
            { months: 36, price: 300 },
            { months: 24, price: 312 },
            { months: 12, price: 336 },
            { months: 6, price: 384 },
            { months: 3, price: 384 },
          ],
        },
        {
          name: "Pro",
          options: [
            { months: 36, price: 500 },
            { months: 24, price: 550 },
            { months: 12, price: 600 },
            { months: 6, price: 625 },
            { months: 3, price: 650 },
          ],
        },
      ],
    },
  },
};

const loadPricing = () => {
  try {
    return JSON.parse(fs.readFileSync(pricingFile, "utf8"));
  } catch {
    fs.mkdirSync(path.dirname(pricingFile), { recursive: true });
    fs.writeFileSync(pricingFile, JSON.stringify(defaultPricing, null, 2));
    return defaultPricing;
  }
};

const savePricing = (data) => {
  fs.mkdirSync(path.dirname(pricingFile), { recursive: true });
  fs.writeFileSync(pricingFile, JSON.stringify(data, null, 2));
};

const mergeRegions = (base, body = {}) => {
  const source = body.regions || body;
  const next = JSON.parse(JSON.stringify(base));

  for (const reg of ["US", "IN"]) {
    const override = source?.[reg];
    if (!override) continue;
    if (override.note) next.regions[reg].note = override.note;

    const list = Array.isArray(override)
      ? override
      : Array.isArray(override.plans)
      ? override.plans
      : null;

    if (list) {
      const map = new Map(
        next.regions[reg].plans.map((p) => [p.name.toLowerCase(), { ...p }])
      );
      for (const item of list) {
        if (!item?.name) continue;
        const key = String(item.name).trim().toLowerCase();
        const existing = map.get(key) || { name: item.name.trim(), options: [] };
        const options =
          Array.isArray(item.options) && item.options.length
            ? item.options
            : existing.options;
        map.set(key, { ...existing, ...item, options });
      }
      next.regions[reg].plans = Array.from(map.values());
    }
  }
  return next;
};

router.get("/pricing", (req, res) => {
  const data = loadPricing();
  const region = String(req.query.region || "").toUpperCase();
  if (region && data.regions[region]) {
    return res.json({
      ok: true,
      region,
      note: data.regions[region].note,
      plans: data.regions[region].plans,
      regions: data.regions,
    });
  }
  return res.json({ ok: true, regions: data.regions });
});

const handleUpdate = (req, res) => {
  const current = loadPricing();
  const updated = mergeRegions(current, req.body || {});
  savePricing(updated);
  const region = String(req.query.region || "").toUpperCase();
  if (region && updated.regions[region]) {
    return res.json({
      ok: true,
      region,
      note: updated.regions[region].note,
      plans: updated.regions[region].plans,
      regions: updated.regions,
    });
  }
  return res.json({ ok: true, regions: updated.regions });
};

router.put("/pricing", handleUpdate);
router.post("/pricing", handleUpdate);

module.exports = router;