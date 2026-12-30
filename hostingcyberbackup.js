const express = require("express");
const fs = require("fs");
const path = require("path");

const router = express.Router();
const DATA_FILE = path.join(__dirname, "data", "cyberBackupPricing.json");

const DEFAULT_PRICE_PER_GB = 18.0;

const toNumber = (value) => {
  const num = Number(String(value ?? "").replace(/,/g, "").trim());
  return Number.isFinite(num) && num >= 0 ? num : null;
};

const ensureStore = () => {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const fallback = {
    updatedAt: new Date().toISOString(),
    pricePerGB: DEFAULT_PRICE_PER_GB,
  };
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(fallback, null, 2), "utf8");
    return fallback;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return {
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      pricePerGB: toNumber(parsed.pricePerGB) ?? DEFAULT_PRICE_PER_GB,
    };
  } catch {
    return fallback;
  }
};

const saveStore = (store) => {
  store.updatedAt = new Date().toISOString();
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), "utf8");
};

// GET /api/cyber-backup/pricing
router.get("/pricing", (req, res) => {
  const store = ensureStore();
  res.json({
    ok: true,
    updatedAt: store.updatedAt,
    pricePerGB: store.pricePerGB,
  });
});

// PUT / PATCH /api/cyber-backup/pricing
const updatePrice = (req, res) => {
  const nextPrice = toNumber(req.body?.pricePerGB ?? req.body?.price);
  if (nextPrice === null) {
    return res
      .status(400)
      .json({ ok: false, error: "Valid 'pricePerGB' number required" });
  }
  const store = ensureStore();
  store.pricePerGB = nextPrice;
  saveStore(store);
  res.json({
    ok: true,
    updatedAt: store.updatedAt,
    pricePerGB: store.pricePerGB,
  });
};

router.put("/pricing", updatePrice);
router.patch("/pricing", updatePrice);

// POST /api/cyber-backup/pricing/reset
router.post("/pricing/reset", (req, res) => {
  const store = ensureStore();
  store.pricePerGB = DEFAULT_PRICE_PER_GB;
  saveStore(store);
  res.json({
    ok: true,
    updatedAt: store.updatedAt,
    pricePerGB: store.pricePerGB,
  });
});

module.exports = router;