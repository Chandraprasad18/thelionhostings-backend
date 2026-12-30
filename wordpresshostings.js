const fs = require("fs");
const path = require("path");
const express = require("express");

const router = express.Router();

const wordpressPricingFile = path.join(
  __dirname,
  "data",
  "wordpressHostingPricing.json"
);

const DEFAULT_WORDPRESS_PRICING = {
  regions: {
    IN: {
      note: "India WordPress hosting plans",
      plans: [
        {
          name: "Starter",
          price: "226.80",
          durations: [
            ["3 Years", "226.80"],
            ["2 Years", "238.80"],
            ["1 Year", "238.80"],
            ["6 Months", "622.80"],
            ["3 Months", "622.80"],
            ["1 Month", "622.80"],
          ],
        },
        {
          name: "Performance",
          price: "274.80",
          durations: [
            ["3 Years", "274.80"],
            ["2 Years", "322.80"],
            ["1 Year", "322.80"],
            ["6 Months", "706.80"],
            ["3 Months", "706.80"],
            ["1 Month", "706.80"],
          ],
        },
        {
          name: "Business",
          price: "322.80",
          durations: [
            ["3 Years", "322.80"],
            ["2 Years", "394.80"],
            ["1 Year", "394.80"],
            ["6 Months", "778.80"],
            ["3 Months", "778.80"],
            ["1 Month", "778.80"],
          ],
        },
        {
          name: "Professional",
          price: "742.80",
          durations: [
            ["3 Years", "742.80"],
            ["2 Years", "850.80"],
            ["1 Year", "850.80"],
            ["6 Months", "1,822.80"],
            ["3 Months", "1,822.80"],
            ["1 Month", "1,822.80"],
          ],
        },
      ],
    },
    US: {
      note: "US WordPress hosting plans",
      plans: [
        {
          name: "Starter",
          price: "226.80",
          durations: [
            ["3 Years", "226.80"],
            ["2 Years", "238.80"],
            ["1 Year", "238.80"],
            ["6 Months", "622.80"],
            ["3 Months", "622.80"],
            ["1 Month", "622.80"],
          ],
        },
        {
          name: "Performance",
          price: "274.80",
          durations: [
            ["3 Years", "274.80"],
            ["2 Years", "322.80"],
            ["1 Year", "322.80"],
            ["6 Months", "706.80"],
            ["3 Months", "706.80"],
            ["1 Month", "706.80"],
          ],
        },
        {
          name: "Business",
          price: "322.80",
          durations: [
            ["3 Years", "322.80"],
            ["2 Years", "394.80"],
            ["1 Year", "394.80"],
            ["6 Months", "778.80"],
            ["3 Months", "778.80"],
            ["1 Month", "778.80"],
          ],
        },
        {
          name: "Professional",
          price: "742.80",
          durations: [
            ["3 Years", "742.80"],
            ["2 Years", "850.80"],
            ["1 Year", "850.80"],
            ["6 Months", "1,822.80"],
            ["3 Months", "1,822.80"],
            ["1 Month", "1,822.80"],
          ],
        },
      ],
    },
  },
};

function loadWordpressPricing() {
  try {
    return JSON.parse(fs.readFileSync(wordpressPricingFile, "utf8"));
  } catch {
    fs.mkdirSync(path.dirname(wordpressPricingFile), { recursive: true });
    fs.writeFileSync(
      wordpressPricingFile,
      JSON.stringify(DEFAULT_WORDPRESS_PRICING, null, 2)
    );
    return DEFAULT_WORDPRESS_PRICING;
  }
}

function saveWordpressPricing(req, res) {
  const data = loadWordpressPricing();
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

  fs.mkdirSync(path.dirname(wordpressPricingFile), { recursive: true });
  fs.writeFileSync(wordpressPricingFile, JSON.stringify(data, null, 2));
  return res.json({ ok: true, region, plans, regions: data.regions });
}

router.get("/wordpress-hosting/pricing", (req, res) => {
  const data = loadWordpressPricing();
  const region = String(req.query.region || "IN").toUpperCase();
  const regionData = data.regions?.[region] || data.regions?.IN;
  return res.json({
    region,
    plans: regionData?.plans || [],
    regions: data.regions,
  });
});

router.put("/wordpress-hosting/pricing", saveWordpressPricing);
router.post("/wordpress-hosting/pricing", saveWordpressPricing);

module.exports = router;