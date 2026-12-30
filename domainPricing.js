
const fs = require("fs");
const path = require("path");
const router = require("express").Router();

const FILE = path.join(__dirname, "domain-pricing.json");
const LIVE_PRICING_SOURCE = String(
  process.env.LIVE_PRICING_SOURCE_URL || ""
).trim();

const DEFAULTS = {
  currency: "INR",
  protectYearlyPrice: 194.7,
  tldPrices: {
    com: 1999,
    net: 1245.19,
    in: 800,
    ai: 8638.8,
  },
  yearPrices: {},
  minYears: {},
  ratesFromInr: {
    INR: 1,
    USD: 0.0117,
    EUR: 0.0108,
    GBP: 0.0092,
    TRY: 0.41,
  },
  updatedAt: new Date().toISOString(),
};

function toPositiveNum(value) {
  const number = Number(value);

  return Number.isFinite(number) && number > 0
    ? number
    : null;
}

function normalizeTldMap(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }

  const result = {};

  for (const [key, value] of Object.entries(raw)) {
    const tld = String(key)
      .trim()
      .toLowerCase()
      .replace(/^\./, "");

    if (!tld) continue;

    let price = null;

    if (typeof value === "object" && value !== null) {
      price = toPositiveNum(
        value.price ??
        value.amount ??
        value.create ??
        value.inr ??
        value.customerCost?.create?.price
      );
    } else {
      price = toPositiveNum(value);
    }

    if (price !== null) {
      result[tld] = price;
    }
  }

  return result;
}

function extractDomainPrices(domains) {
  if (!Array.isArray(domains)) return {};

  const result = {};

  for (const domain of domains) {
    const domainName = String(
      domain?.domainName || domain?.domain || ""
    ).toLowerCase();

    if (!domainName.includes(".")) continue;

    const tld = domainName.split(".").pop();

    if (!tld) continue;

    let price = null;

    // ResellerClub cost array
    if (Array.isArray(domain.cost)) {
      const selectedCost =
        domain.cost.find((item) =>
          /addnewdomain|register|create|add/i.test(
            String(item?.action || "")
          )
        ) || domain.cost[0];

      price = toPositiveNum(
        selectedCost?.price ??
        selectedCost?.amount
      );
    }

    // Alternative response formats
    if (price === null) {
      price = toPositiveNum(
        domain.price ??
        domain.amount ??
        domain.customerCost?.create?.price ??
        domain.customerCost?.addnewdomain?.price
      );
    }

    if (price !== null) {
      result[tld] = price;
    }
  }

  return result;
}

function readPricing() {
  try {
    if (!fs.existsSync(FILE)) {
      return { ...DEFAULTS };
    }

    const raw = JSON.parse(
      fs.readFileSync(FILE, "utf8")
    );

    return {
      ...DEFAULTS,
      ...raw,

      tldPrices: {
        ...DEFAULTS.tldPrices,
        ...normalizeTldMap(raw?.tldPrices),
      },

      yearPrices:
        raw?.yearPrices &&
        typeof raw.yearPrices === "object"
          ? raw.yearPrices
          : {},

      minYears:
        raw?.minYears &&
        typeof raw.minYears === "object"
          ? raw.minYears
          : {},

      ratesFromInr: {
        ...DEFAULTS.ratesFromInr,
        ...(raw?.ratesFromInr || {}),
      },
    };
  } catch (error) {
    console.error(
      "Domain pricing file read error:",
      error.message
    );

    return { ...DEFAULTS };
  }
}

function writePricing(data) {
  const directory = path.dirname(FILE);

  if (!fs.existsSync(directory)) {
    fs.mkdirSync(directory, { recursive: true });
  }

  const tempFile = `${FILE}.tmp`;

  fs.writeFileSync(
    tempFile,
    JSON.stringify(data, null, 2),
    "utf8"
  );

  fs.renameSync(tempFile, FILE);
}

function requireAdmin(req, res, next) {
  const key = process.env.ADMIN_API_KEY;

  if (!key || req.get("x-admin-key") !== key) {
    return res.status(401).json({
      ok: false,
      error: "Unauthorized",
    });
  }

  next();
}

async function fetchExternalLivePricing() {
  if (!LIVE_PRICING_SOURCE) {
    return null;
  }

  try {
    const separator = LIVE_PRICING_SOURCE.includes("?")
      ? "&"
      : "?";

    const response = await fetch(
      `${LIVE_PRICING_SOURCE}${separator}_ts=${Date.now()}`,
      {
        method: "GET",
        cache: "no-store",
        headers: {
          Accept: "application/json",
          "Cache-Control": "no-cache",
        },
        signal: AbortSignal.timeout(10000),
      }
    );

    if (!response.ok) {
      console.error(
        "Live pricing API failed:",
        response.status
      );

      return null;
    }

    const json = await response.json();

    const root =
      json?.data && typeof json.data === "object"
        ? json.data
        : json;

    // Supports normal pricing JSON
    let tldPrices = normalizeTldMap(
      root?.tldPrices || root?.prices
    );

    // Supports ResellerClub domains response
    if (!Object.keys(tldPrices).length) {
      tldPrices = extractDomainPrices(root?.domains);
    }

    if (!Object.keys(tldPrices).length) {
      console.error(
        "No valid TLD prices found in live pricing response."
      );

      return null;
    }

    return {
      currency: String(
        root?.currency || "INR"
      ).toUpperCase(),

      protectYearlyPrice:
        toPositiveNum(root?.protectYearlyPrice),

      tldPrices,

      ratesFromInr:
        root?.ratesFromInr &&
        typeof root.ratesFromInr === "object"
          ? root.ratesFromInr
          : null,
    };
  } catch (error) {
    console.error(
      "External live pricing error:",
      error.message
    );

    return null;
  }
}

// GET /api/domains/pricing
router.get("/", async (req, res) => {
  res.set({
    "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
    Pragma: "no-cache",
    Expires: "0",
  });

  const current = readPricing();
  const external = await fetchExternalLivePricing();

  if (!external) {
    return res.status(200).json({
      ok: true,
      source: "local-config",
      ...current,
    });
  }

  return res.status(200).json({
    ok: true,
    source: "live-website",

    ...current,

    currency: external.currency || current.currency,

    protectYearlyPrice:
      external.protectYearlyPrice ??
      current.protectYearlyPrice,

    // Live prices override local default prices
    tldPrices: {
      ...current.tldPrices,
      ...external.tldPrices,
    },

    ratesFromInr: {
      ...current.ratesFromInr,
      ...(external.ratesFromInr || {}),
    },

    updatedAt: new Date().toISOString(),
  });
});

// PUT /api/domains/pricing
router.put("/", requireAdmin, (req, res) => {
  const current = readPricing();
  const body = req.body || {};

  const next = {
    ...current,

    currency: body.currency
      ? String(body.currency).trim().toUpperCase()
      : current.currency,

    protectYearlyPrice:
      toPositiveNum(body.protectYearlyPrice) ??
      current.protectYearlyPrice,

    tldPrices: {
      ...current.tldPrices,
      ...normalizeTldMap(body.tldPrices),
    },

    yearPrices:
      body.yearPrices &&
      typeof body.yearPrices === "object"
        ? {
            ...current.yearPrices,
            ...body.yearPrices,
          }
        : current.yearPrices,

    minYears:
      body.minYears &&
      typeof body.minYears === "object"
        ? {
            ...current.minYears,
            ...body.minYears,
          }
        : current.minYears,

    ratesFromInr:
      body.ratesFromInr &&
      typeof body.ratesFromInr === "object"
        ? {
            ...current.ratesFromInr,
            ...body.ratesFromInr,
          }
        : current.ratesFromInr,

    updatedAt: new Date().toISOString(),
  };

  try {
    writePricing(next);

    return res.status(200).json({
      ok: true,
      source: "admin-update",
      ...next,
    });
  } catch (error) {
    console.error(
      "Domain pricing save error:",
      error.message
    );

    return res.status(500).json({
      ok: false,
      error: "Unable to save domain pricing.",
    });
  }
});

module.exports = router;
