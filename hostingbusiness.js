const fs = require("fs");
const path = require("path");
const express = require("express");

const router = express.Router();

const businessPricingFile = path.join(
  __dirname,
  "data",
  "businessHostingPricing.json"
);

const DEFAULT_BUSINESS_PRICING = {
  regions: {
    IN: {
      note: "India business hosting plans",
      plans: [
        { name: "Starter", monthlyAmount: 682.8, price: "682.80", duration: "3 Years at ₹694.80/month" },
        { name: "Advanced", monthlyAmount: 1042.8, price: "1,042.80", duration: "3 Years at ₹1,066.80/month" },
        { name: "Pro", monthlyAmount: 1510.8, price: "1,510.80", duration: "3 Years at ₹1,534.80/month" },
        { name: "Ultimate", monthlyAmount: 1894.8, price: "1,894.80", duration: "3 Years at ₹1,918.80/month" },
      ],
    },
    US: {
      note: "US business hosting plans",
      plans: [
        { name: "Starter", monthlyAmount: 682.8, price: "682.80", duration: "3 Years at ₹694.80/month" },
        { name: "Advanced", monthlyAmount: 1042.8, price: "1,042.80", duration: "3 Years at ₹1,066.80/month" },
        { name: "Pro", monthlyAmount: 1510.8, price: "1,510.80", duration: "3 Years at ₹1,534.80/month" },
        { name: "Ultimate", monthlyAmount: 1894.8, price: "1,894.80", duration: "3 Years at ₹1,918.80/month" },
      ],
    },
  },
};

function loadBusinessPricing() {
  try {
    return JSON.parse(fs.readFileSync(businessPricingFile, "utf8"));
  } catch {
    fs.mkdirSync(path.dirname(businessPricingFile), { recursive: true });
    fs.writeFileSync(
      businessPricingFile,
      JSON.stringify(DEFAULT_BUSINESS_PRICING, null, 2)
    );
    return DEFAULT_BUSINESS_PRICING;
  }
}

function saveBusinessPricing(req, res) {
  const data = loadBusinessPricing();
  data.regions = data.regions || {};

  const region = String(req.body?.region || "IN").toUpperCase();
  const plans = Array.isArray(req.body?.plans) ? req.body.plans : null;

  if (!plans) {
    return res
      .status(400)
      .json({ error: "Send { region, plans } in JSON body." });
  }

  data.regions[region] = {
    ...(data.regions[region] || {}),
    plans,
  };

  fs.mkdirSync(path.dirname(businessPricingFile), { recursive: true });
  fs.writeFileSync(businessPricingFile, JSON.stringify(data, null, 2));
  return res.json({ ok: true, region, plans, regions: data.regions });
}

router.get("/business-hosting/pricing", (req, res) => {
  const data = loadBusinessPricing();
  const region = String(req.query.region || "IN").toUpperCase();
  const regionData = data.regions?.[region] || data.regions?.IN;
  return res.json({
    region,
    plans: regionData?.plans || [],
    regions: data.regions,
  });
});

router.put("/business-hosting/pricing", saveBusinessPricing);
router.post("/business-hosting/pricing", saveBusinessPricing);

module.exports = router;