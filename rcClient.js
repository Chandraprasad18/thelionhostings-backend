// rcClient.js

const path = require("path");
const axios = require("axios");

require("dotenv").config({
  path: path.resolve(__dirname, ".env"),
});

// =====================================================
// RESELLERCLUB AUTH CONFIGURATION
// =====================================================

function getAuthConfig() {
  const apiKey = String(process.env.RC_API_KEY || "").trim();
  const userId = String(process.env.RC_USER_ID || "").trim();

  // ResellerClub V2 requires "ApiKey" prefix
  const authPrefix = String(process.env.RC_AUTH_PREFIX || "ApiKey").trim();

  return {
    apiKey,
    userId,
    authorization: apiKey ? `${authPrefix} ${apiKey}` : "",
  };
}

// =====================================================
// API BASE URL
// =====================================================

const baseURL = String(
  process.env.RC_BASE_URL || "https://api.sandbox.resellerclub.com/v2"
)
  .trim()
  .replace(/\/+$/, "");

const isSandbox = /sandbox/i.test(baseURL);

// =====================================================
// INITIAL VALIDATION
// =====================================================

const initialAuth = getAuthConfig();

if (!initialAuth.apiKey || !initialAuth.userId) {
  console.error(
    "ResellerClub Configuration Error: RC_API_KEY or RC_USER_ID is missing."
  );
} else {
  console.log("ResellerClub credentials loaded successfully.");
}

console.log("ResellerClub API Environment:", isSandbox ? "SANDBOX" : "LIVE");

// =====================================================
// AXIOS CLIENT
// =====================================================

const rcClient = axios.create({
  baseURL,
  headers: {
    Accept: "application/json",
  },
  timeout: 30000,
});

rcClient.isSandbox = isSandbox;

// =====================================================
// LOG HELPERS
// =====================================================

function maskApiKey(apiKey) {
  if (!apiKey) return "MISSING";
  if (apiKey.length <= 8) return "********";
  return `${apiKey.substring(0, 4)}...${apiKey.slice(-4)}`;
}

function sanitizePayloadForLog(payload) {
  if (!payload || typeof payload !== "object") return payload;
  if (Array.isArray(payload)) return payload.map(sanitizePayloadForLog);

  const masked = {};
  for (const [key, value] of Object.entries(payload)) {
    if (
      /password|secret|token|apikey|api[-_]?key|auth[-_]?userid|authcode|authorization/i.test(
        key
      )
    ) {
      masked[key] = "********";
    } else {
      masked[key] = value;
    }
  }
  return masked;
}

function buildFullRequestUrl(config) {
  try {
    const safeConfig = {
      baseURL: config?.baseURL || baseURL,
      url: config?.url || "",
      method: config?.method || "GET",
      params: sanitizePayloadForLog(config?.params),
    };
    return axios.getUri(safeConfig);
  } catch {
    return `${config?.baseURL || baseURL}${config?.url || ""}`;
  }
}

// =====================================================
// REQUEST INTERCEPTOR
// =====================================================

rcClient.interceptors.request.use(
  (config) => {
    const { apiKey, userId, authorization } = getAuthConfig();

    if (!apiKey || !userId) {
      return Promise.reject(
        new Error(
          "ResellerClub authentication failed: RC_API_KEY or RC_USER_ID is missing."
        )
      );
    }

    const method = (config.method || "GET").toUpperCase();
    const cleanPath = String(config.url || "").replace(/\/+$/, "");

    if (method === "GET") {
      config.params = { ...(config.params || {}) };

      if (
        cleanPath === "/domains" ||
        cleanPath === "/domain-transfers/pending"
      ) {
        if (config.params.page == null || config.params.page === "") {
          config.params.page = 1;
        }
        if (config.params.size == null || config.params.size === "") {
          config.params.size = 10;
        }
      }

      if (cleanPath === "/resellers") {
        if (config.params.pageNo == null || config.params.pageNo === "") {
          config.params.pageNo = 1;
        }
        if (
          config.params.noOfRecords == null ||
          config.params.noOfRecords === ""
        ) {
          config.params.noOfRecords = 10;
        }
      }
    }

    config.headers = config.headers || {};
    config.headers.Authorization = authorization;
    config.headers["X-User-Id"] = userId;
    config.headers.Accept = "application/json";

    if (
      method !== "GET" &&
      method !== "HEAD" &&
      !config.headers["Content-Type"]
    ) {
      config.headers["Content-Type"] = "application/json";
    }

    const fullUrl = buildFullRequestUrl(config);

    console.log("======================================");
    console.log("ResellerClub Outgoing Request");
    console.log("Method:", method);
    console.log("URL:", fullUrl);
    console.log("User ID:", userId);
    console.log("API Key:", maskApiKey(apiKey));
    console.log(
      "Authorization Scheme:",
      authorization.split(" ")[0] || "ApiKey"
    );
    if (config.params && Object.keys(config.params).length > 0) {
      console.log("Params:", sanitizePayloadForLog(config.params));
    }
    if (config.data && method !== "GET" && method !== "HEAD") {
      console.log("Body:", sanitizePayloadForLog(config.data));
    }
    console.log("======================================");

    return config;
  },
  (error) => {
    console.error("ResellerClub Request Setup Error:", error.message);
    return Promise.reject(error);
  }
);

// =====================================================
// RESPONSE INTERCEPTOR
// =====================================================

rcClient.interceptors.response.use(
  (response) => {
    const method = (response.config?.method || "GET").toUpperCase();
    const url = response.config?.url || "";
    console.log(`ResellerClub Success [${response.status}]`, method, url);
    return response;
  },
  (error) => {
    const status = error.response?.status || "NO_STATUS";
    const method = (error.config?.method || "GET").toUpperCase();
    const fullUrl = error.config ? buildFullRequestUrl(error.config) : baseURL;
    const details = sanitizePayloadForLog(error.response?.data || error.message);

    console.error("======================================");
    console.error("ResellerClub API Error");
    console.error("Status:", status);
    console.error("Method:", method);
    console.error("URL:", fullUrl);
    console.error("Details:", details);
    console.error("======================================");

    return Promise.reject(error);
  }
);

// =====================================================
// HELPER: LOOKUP CUSTOMER BY USERNAME (tries param styles)
// =====================================================

rcClient.lookupCustomerByUsername = async function lookupCustomerByUsername(
  username
) {
  const cleanUsername = String(username || "").trim().toLowerCase();
  if (!cleanUsername) return null;

  const paramStyles = [
    { page: 1, size: 10 },
    { pageNo: 1, noOfRecords: 10 },
    { "page-no": 1, "no-of-records": 10 },
  ];

  let lastError = null;

  for (const style of paramStyles) {
    try {
      const response = await rcClient.get("/customers", {
        params: { username: cleanUsername, ...style },
      });

      const data = response?.data;
      let list = [];
      if (Array.isArray(data)) list = data;
      else if (Array.isArray(data?.customers)) list = data.customers;
      else if (Array.isArray(data?.data)) list = data.data;
      else if (Array.isArray(data?.content)) list = data.content;
      else if (data?.customer && typeof data.customer === "object") {
        list = [data.customer];
      } else if (data && typeof data === "object" && !data.error) {
        list = [data];
      }

      const matched = list.find(
        (c) =>
          String(c?.username || c?.useremail || c?.email || "")
            .trim()
            .toLowerCase() === cleanUsername
      );
      if (matched) return matched;
    } catch (error) {
      lastError = error;
      const status = error?.response?.status;
      if (status === 404) return null;
      if (status !== 400) throw error;
    }
  }

  if (lastError && lastError?.response?.status !== 400) {
    throw lastError;
  }
  return null;
};

// =====================================================
// HELPER: GENERATE CUSTOMER LOGIN TOKEN (HTTP API v1 only)
// =====================================================

rcClient.generateCustomerLoginToken = async function generateCustomerLoginToken({
  customerId,
  ip,
  httpApiUrl,
}) {
  const targetBase = String(httpApiUrl || process.env.RC_HTTPAPI_URL || "")
    .trim()
    .replace(/\/+$/, "");

  if (!targetBase || /\/v2$/i.test(targetBase)) {
    const err = new Error(
      "Legacy RC_HTTPAPI_URL is not configured for customer login tokens."
    );
    err.code = "UNSUPPORTED_TOKEN_ENDPOINT";
    throw err;
  }

  const { apiKey, userId } = getAuthConfig();
  const params = new URLSearchParams({
    "auth-userid": userId,
    "api-key": apiKey,
    "customer-id": String(customerId),
    ip: String(ip),
  });

  const response = await fetch(
    `${targetBase}/customers/generate-login-token.json?${params}`,
    {
      headers: {
        Accept: "application/json, text/plain, */*",
        "User-Agent": "LionHostings-Backend/1.0",
      },
      signal: AbortSignal.timeout(15000),
    }
  );
  const text = (await response.text()).trim();

  let parsed = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Plain-text token
  }

  return {
    ok: response.ok,
    status: response.status,
    headers: response.headers,
    token: typeof parsed === "string" ? parsed : "",
    rawText: text,
  };
};

// =====================================================
// EXPORT CLIENT
// =====================================================

module.exports = rcClient;