const fs = require("fs");
const path = require("path");
const express = require("express");

const router = express.Router();

const linuxKvmPricingFile = path.join(
  __dirname,
  "data",
  "linuxKvmPricing.json"
);

const DEFAULT_LINUX_KVM_PRICING = {
  regions: {
    IN: {
      note: "India Linux KVM VPS plans",
      plans: [
        { name: "NVMe 2", price: 334.8, prices: {} },
        { name: "NVMe 4", price: 382.8, prices: {} },
        { name: "NVMe 8", price: 970.8, prices: {} },
        { name: "NVMe 12", price: 1174.8, prices: {} },
        { name: "NVMe 12+", price: 1318.8, prices: {} },
        { name: "NVMe 16", price: 1618.8, prices: {} },
        { name: "NVMe 16+", price: 2098.8, prices: {} },
        { name: "NVMe 32", price: 2818.8, prices: {} },
      ],
    },
    US: {
      note: "US Linux KVM VPS plans",
      plans: [
        { name: "NVMe 2", price: 334.8, prices: {} },
        { name: "NVMe 4", price: 382.8, prices: {} },
        { name: "NVMe 8", price: 970.8, prices: {} },
        { name: "NVMe 12", price: 1174.8, prices: {} },
        { name: "NVMe 12+", price: 1318.8, prices: {} },
        { name: "NVMe 16", price: 1618.8, prices: {} },
        { name: "NVMe 16+", price: 2098.8, prices: {} },
        { name: "NVMe 32", price: 2818.8, prices: {} },
      ],
    },
  },
};

function loadLinuxKvmPricing() {
  try {
    return JSON.parse(fs.readFileSync(linuxKvmPricingFile, "utf8"));
  } catch {
    fs.mkdirSync(path.dirname(linuxKvmPricingFile), { recursive: true });
    fs.writeFileSync(
      linuxKvmPricingFile,
      JSON.stringify(DEFAULT_LINUX_KVM_PRICING, null, 2)
    );
    return DEFAULT_LINUX_KVM_PRICING;
  }
}

function saveLinuxKvmPricing(req, res) {
  const data = loadLinuxKvmPricing();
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

  fs.mkdirSync(path.dirname(linuxKvmPricingFile), { recursive: true });
  fs.writeFileSync(linuxKvmPricingFile, JSON.stringify(data, null, 2));
  return res.json({ ok: true, region, plans, regions: data.regions });
}

router.get("/linux-kvm/pricing", (req, res) => {
  const data = loadLinuxKvmPricing();
  const region = String(req.query.region || "IN").toUpperCase();
  const regionData = data.regions?.[region] || data.regions?.IN;
  return res.json({
    region,
    plans: regionData?.plans || [],
    regions: data.regions,
  });
});

router.put("/linux-kvm/pricing", saveLinuxKvmPricing);
router.post("/linux-kvm/pricing", saveLinuxKvmPricing);

module.exports = router;