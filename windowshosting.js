const fs = require("fs");
const path = require("path");
const express = require("express");

const router = express.Router();

const windowsPricingFile = path.join(
  __dirname,
  "data",
  "windowsHostingPricing.json"
);

const DEFAULT_WINDOWS_PRICING = {
  regions: {
    IN: {
      note: "India windows hosting plans",
      plans: [
        {
          name: "Essential",
          price: "162.00",
          durations: [{ label: "1 Year", price: "162.00" }],
        },
        {
          name: "Premium",
          price: "430.80",
          durations: [
            { label: "5 Years", price: "430.80" },
            { label: "3 Years", price: "430.80" },
            { label: "2 Years", price: "430.80" },
            { label: "1 Year", price: "430.80" },
            { label: "6 Months", price: "478.80" },
            { label: "3 Months", price: "478.80" },
            { label: "1 Month", price: "478.80" },
          ],
        },
        {
          name: "Business",
          price: "538.80",
          durations: [
            { label: "5 Years", price: "538.80" },
            { label: "3 Years", price: "538.80" },
            { label: "2 Years", price: "538.80" },
            { label: "1 Year", price: "538.80" },
            { label: "6 Months", price: "586.80" },
            { label: "3 Months", price: "586.80" },
            { label: "1 Month", price: "586.80" },
          ],
        },
      ],
    },
    US: {
      note: "US windows hosting plans",
      plans: [
        {
          name: "Essential",
          price: "162.00",
          durations: [{ label: "1 Year", price: "162.00" }],
        },
        {
          name: "Premium",
          price: "430.80",
          durations: [
            { label: "5 Years", price: "430.80" },
            { label: "3 Years", price: "430.80" },
            { label: "2 Years", price: "430.80" },
            { label: "1 Year", price: "430.80" },
            { label: "6 Months", price: "478.80" },
            { label: "3 Months", price: "478.80" },
            { label: "1 Month", price: "478.80" },
          ],
        },
        {
          name: "Business",
          price: "538.80",
          durations: [
            { label: "5 Years", price: "538.80" },
            { label: "3 Years", price: "538.80" },
            { label: "2 Years", price: "538.80" },
            { label: "1 Year", price: "538.80" },
            { label: "6 Months", price: "586.80" },
            { label: "3 Months", price: "586.80" },
            { label: "1 Month", price: "586.80" },
          ],
        },
      ],
    },
  },
};

function loadWindowsPricing() {
  try {
    return JSON.parse(fs.readFileSync(windowsPricingFile, "utf8"));
  } catch {
    fs.mkdirSync(path.dirname(windowsPricingFile), { recursive: true });
    fs.writeFileSync(
      windowsPricingFile,
      JSON.stringify(DEFAULT_WINDOWS_PRICING, null, 2)
    );
    return DEFAULT_WINDOWS_PRICING;
  }
}

function saveWindowsPricing(req, res) {
  const data = loadWindowsPricing();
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

  fs.mkdirSync(path.dirname(windowsPricingFile), { recursive: true });
  fs.writeFileSync(windowsPricingFile, JSON.stringify(data, null, 2));
  return res.json({ ok: true, region, plans, regions: data.regions });
}

router.get("/windows-hosting/pricing", (req, res) => {
  const data = loadWindowsPricing();
  const region = String(req.query.region || "IN").toUpperCase();
  const regionData = data.regions?.[region] || data.regions?.IN;
  return res.json({
    region,
    plans: regionData?.plans || [],
    regions: data.regions,
  });
});

router.put("/windows-hosting/pricing", saveWindowsPricing);
router.post("/windows-hosting/pricing", saveWindowsPricing);

module.exports = router;