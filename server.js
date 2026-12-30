// server.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const Razorpay = require('razorpay');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
const rcClient = require('./rcClient');

const hostingPriceRoutes = require("./hostingprice");
const hostingBusinessRoutes = require("./hostingbusiness");
const windowsHostingRoutes = require("./windowshosting");
const wordpressHostingRoutes = require("./wordpresshostings");
const hostingLinuxRoutes = require("./hostinglinux");
const hostingdedicatedRoutes = require("./hostingdedicated");
const hostingResellerRoutes = require("./hostingreseller");
const hostingWindowsResellerRoutes = require("./hostingwindowsreseller");
const hostingWebsiteSecurityRoutes = require("./hostingwebsitesecurity");
const hostingCyberBackupRoutes = require("./hostingcyberbackup");
const hostingXcitiumBackupRoutes = require("./hostingxcitiumbackup");
const hostingBusinessEmailRoutes = require("./hostingbusinessemail");
const hostingTitanEmailRoutes = require("./hostingtitanemail");
const enterpriseEmailRoutes = require("./enterpriseEmail");
const googlemailRoutes = require("./googlemail");
const premiumdomainRoutes = require("./premiumdomain");

const app = express();
// Behind Nginx / Render / cPanel proxy: set TRUST_PROXY=1 in .env to get the real user IP
if (process.env.TRUST_PROXY) {
  app.set('trust proxy', Number(process.env.TRUST_PROXY));
}
const PORT = Number(process.env.PORT) || 5000;
const CUSTOMERS_FILE = path.join(__dirname, 'customers.json');
const CONTACT_MESSAGES_FILE = path.join(__dirname, 'contact-messages.json');
const DEFAULT_SANDBOX_CUSTOMER_ID = '35242871';
const DEFAULT_SANDBOX_CONTACT_ID = '136714916';

// My Account (ResellerClub customer panel auto-login)
const SESSION_TTL = 12 * 60 * 60 * 1000; // 12 hours
const RC_HTTPAPI_URL = String(process.env.RC_HTTPAPI_URL || '').trim().replace(/\/+$/, '');
const RC_PANEL_URL = (process.env.RC_PANEL_URL || 'https://manage.thelionhostings.com')
  .trim()
  .replace(/\/+$/, '');
const CF_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes
const IP_REGEX = /^(?:\d{1,3}\.){3}\d{1,3}$|^[0-9a-fA-F:]+$/;

let cfBlockUntil = 0;
let lastCfRayId = '';

const configuredOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const allowedOrigins = Array.from(
  new Set([
    ...configuredOrigins,
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ])
);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Not allowed by CORS: ${origin}`));
    },
  })
);
app.use(express.json());

// =========================================
// LOCAL SANDBOX CUSTOMER STORE
// =========================================
function readLocalCustomers() {
  try {
    if (!fs.existsSync(CUSTOMERS_FILE)) return [];
    const raw = fs.readFileSync(CUSTOMERS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error('Read local customers error:', err.message);
    return [];
  }
}

function saveLocalCustomer(record) {
  try {
    const emailKey = String(record?.email || '').trim().toLowerCase();
    if (!emailKey) return;

    const list = readLocalCustomers().filter(
      (c) => String(c.email || '').trim().toLowerCase() !== emailKey
    );

    list.push({
      customerId: String(record.customerId || '').trim(),
      contactId: String(record.contactId || DEFAULT_SANDBOX_CONTACT_ID).trim(),
      name: String(record.name || '').trim(),
      email: emailKey,
      password: String(record.password || ''),
      updatedAt: new Date().toISOString(),
    });

    fs.writeFileSync(CUSTOMERS_FILE, JSON.stringify(list, null, 2), 'utf8');
    console.log('Local customer saved:', emailKey);
  } catch (err) {
    console.error('Save local customer error:', err.message);
  }
}

// =========================================
// SESSION TOKEN & CLIENT IP HELPERS
// =========================================
function signSession(data) {
  if (!process.env.SESSION_SECRET) {
    throw new Error('SESSION_SECRET missing in .env');
  }
  return crypto
    .createHmac('sha256', process.env.SESSION_SECRET)
    .update(data)
    .digest('base64url');
}

function createSessionToken(email) {
  const data = Buffer.from(
    JSON.stringify({ email, exp: Date.now() + SESSION_TTL })
  ).toString('base64url');
  return `${data}.${signSession(data)}`;
}

function readSessionToken(token) {
  const [data, signature] = String(token || '').split('.');
  if (!data || !signature) return null;

  const received = Buffer.from(signature);
  const expected = Buffer.from(signSession(data));
  if (
    received.length !== expected.length ||
    !crypto.timingSafeEqual(received, expected)
  ) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString());
    return payload.exp > Date.now() ? payload : null;
  } catch {
    return null;
  }
}

async function getClientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '')
    .split(',')[0]
    .trim();
  const rawIp = String(forwarded || req.ip || req.socket?.remoteAddress || '')
    .replace(/^::ffff:/, '')
    .trim();

  const isPrivate =
    /^(::1|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(rawIp);

  if (rawIp && !isPrivate && IP_REGEX.test(rawIp)) {
    return rawIp;
  }

  // Localhost testing: use the public IP only when valid
  try {
    const response = await fetch('https://api.ipify.org?format=text', {
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return rawIp || '127.0.0.1';

    const text = (await response.text()).trim();
    return IP_REGEX.test(text) ? text : rawIp || '127.0.0.1';
  } catch {
    return rawIp || '127.0.0.1';
  }
}

function extractCloudflareRayId(html, headers) {
  const headerRay = headers?.get?.('cf-ray');
  if (headerRay) return headerRay.trim();
  const match = String(html || '').match(/Cloudflare Ray ID:\s*<strong[^>]*>([^<]+)</i);
  return match ? match[1].trim() : '';
}

// =========================================
// CONTACT MESSAGE STORE
// =========================================
function readContactMessages() {
  try {
    if (!fs.existsSync(CONTACT_MESSAGES_FILE)) return [];
    const raw = fs.readFileSync(CONTACT_MESSAGES_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error('Read contact messages error:', err.message);
    return [];
  }
}

function saveContactMessage(record) {
  const list = readContactMessages();
  list.unshift(record);
  fs.writeFileSync(CONTACT_MESSAGES_FILE, JSON.stringify(list, null, 2), 'utf8');
}

function toSafeHttpStatus(rawStatus) {
  const code = Number(rawStatus);
  if (code === 400 || code === 404) return 401;
  if (Number.isInteger(code) && code >= 401 && code <= 599) return code;
  return 500;
}

const VALID_INVOICE_OPTIONS = new Set([
  'NoInvoice',
  'PayInvoice',
  'KeepInvoice',
  'OnlyAdd',
]);

const VALID_DOMAIN_DETAIL_OPTIONS = new Set([
  'All',
  'OrderDetails',
  'StatusDetails',
  'ContactIds',
  'RegistrantContactDetails',
  'AdminContactDetails',
  'TechContactDetails',
  'BillingContactDetails',
  'NsDetails',
  'DomainStatus',
  'DNSSECDetails',
]);

function normalizeDomainOptions(rawOptions) {
  const parts = String(rawOptions || 'All')
    .split(',')
    .map((s) => s.trim())
    .filter((opt) => VALID_DOMAIN_DETAIL_OPTIONS.has(opt));
  return parts.length > 0 ? parts.join(',') : 'All';
}

const COMBO_CATALOG = [
  { id: 'LH-C1', name: 'Lion Mail Bundle', subtitle: 'Domain + Business Mail', price: 118.8 },
  { id: 'LH-C2', name: 'Lion Launch Pack', subtitle: 'Domain + Cloud Hosting', price: 150.0 },
  { id: 'LH-C3', name: 'Lion Pro Stack', subtitle: 'Domain + Hosting + SSL Guard', price: 250.0 },
  { id: 'LH-C4', name: 'Lion Site Suite', subtitle: 'Domain + Site Builder', price: 190.8 },
];

// =========================================
// DYNAMIC PRICING CONFIGS (ADMIN / POSTMAN)
// =========================================
let websiteBuilderPricing = {
  planName: '5 Page Plan',
  currency: 'INR',
  symbol: '₹',
  billingCycle: '1 Year',
  monthlyPrice: 198.0,
  addons: {
    websiteSecurityYearly: 1188.0,
    xcitiumMonthly: 130.0,
  },
  updatedAt: new Date().toISOString(),
};

function requireAdmin(req, res, next) {
  const key = process.env.ADMIN_API_KEY;
  if (!key || req.get('x-admin-key') !== key) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }
  return next();
}

app.get('/api/website-builder/pricing', (req, res) => {
  return res.status(200).json({
    ok: true,
    pricing: websiteBuilderPricing,
  });
});

app.put('/api/website-builder/pricing', requireAdmin, (req, res) => {
  const { planName, currency, symbol, billingCycle, monthlyPrice, addons } = req.body || {};

  const nextMonthly =
    monthlyPrice !== undefined ? Number(monthlyPrice) : websiteBuilderPricing.monthlyPrice;
  const nextSecurity =
    addons?.websiteSecurityYearly !== undefined
      ? Number(addons.websiteSecurityYearly)
      : websiteBuilderPricing.addons.websiteSecurityYearly;
  const nextXcitium =
    addons?.xcitiumMonthly !== undefined
      ? Number(addons.xcitiumMonthly)
      : websiteBuilderPricing.addons.xcitiumMonthly;

  if (![nextMonthly, nextSecurity, nextXcitium].every((n) => Number.isFinite(n) && n >= 0)) {
    return res.status(400).json({ ok: false, error: 'Invalid numeric price value' });
  }

  websiteBuilderPricing = {
    planName: planName ? String(planName).trim() : websiteBuilderPricing.planName,
    currency: currency ? String(currency).trim().toUpperCase() : websiteBuilderPricing.currency,
    symbol: symbol ? String(symbol).trim() : websiteBuilderPricing.symbol,
    billingCycle: billingCycle ? String(billingCycle).trim() : websiteBuilderPricing.billingCycle,
    monthlyPrice: nextMonthly,
    addons: {
      websiteSecurityYearly: nextSecurity,
      xcitiumMonthly: nextXcitium,
    },
    updatedAt: new Date().toISOString(),
  };

  return res.status(200).json({
    ok: true,
    message: 'Website Builder pricing updated',
    pricing: websiteBuilderPricing,
  });
});
app.use('/api/domains/pricing', require('./domainPricing'));
// =========================================
// CART STORE & HELPERS (GET, POST, DELETE /api/cart)
// =========================================
let serverCart = [];

function calculateCartTotal(items) {
  return Number(
    items
      .reduce(
        (sum, item) =>
          sum + Number(item.unitPrice || 0) * Number(item.quantity || 1),
        0
      )
      .toFixed(2)
  );
}

app.get('/api/cart', (req, res) => {
  const count = serverCart.reduce(
    (sum, item) => sum + Number(item.quantity || 1),
    0
  );
  return res.json({
    ok: true,
    items: serverCart,
    count,
    totalAmount: calculateCartTotal(serverCart),
  });
});

app.post('/api/cart', (req, res) => {
  const payload = req.body || {};
  if (!payload.name && !payload.itemKey && !payload.comboName) {
    return res.status(400).json({ error: 'itemKey or name is required' });
  }

  const itemKey =
    payload.itemKey ||
    `${payload.type || 'item'}-${payload.id || payload.comboId || payload.name}-${
      payload.domain || payload.domainName || 'nodomain'
    }`;

  const existingIndex = serverCart.findIndex(
    (entry) => entry.itemKey === itemKey
  );

  let savedItem;
  if (existingIndex >= 0) {
    savedItem = {
      ...serverCart[existingIndex],
      ...payload,
      itemKey,
      unitPrice: Number(
        payload.unitPrice ??
          payload.monthlyPrice ??
          serverCart[existingIndex].unitPrice ??
          0
      ),
      quantity:
        Number(serverCart[existingIndex].quantity || 1) +
        Number(payload.quantity || 1),
      updatedAt: new Date().toISOString(),
    };
    serverCart[existingIndex] = savedItem;
  } else {
    savedItem = {
      ...payload,
      itemKey,
      unitPrice: Number(payload.unitPrice ?? payload.monthlyPrice ?? 0),
      quantity: Number(payload.quantity || 1),
      addedAt: new Date().toISOString(),
    };
    serverCart.push(savedItem);
  }

  return res.status(201).json({
    ok: true,
    message: 'Item stored in cart',
    item: savedItem,
    items: serverCart,
    count: serverCart.reduce(
      (sum, item) => sum + Number(item.quantity || 1),
      0
    ),
    totalAmount: calculateCartTotal(serverCart),
  });
});

app.delete('/api/cart', (req, res) => {
  const { itemKey, clear } = req.query;
  if (clear === '1') {
    serverCart = [];
    return res.json({
      ok: true,
      message: 'Cart cleared',
      items: serverCart,
      count: 0,
      totalAmount: 0,
    });
  }
  if (itemKey) {
    serverCart = serverCart.filter((entry) => entry.itemKey !== itemKey);
  }
  return res.json({
    ok: true,
    message: 'Cart updated',
    items: serverCart,
    count: serverCart.reduce(
      (sum, item) => sum + Number(item.quantity || 1),
      0
    ),
    totalAmount: calculateCartTotal(serverCart),
  });
});

// Combo Offers catalog & selection
app.get('/api/combo-offers', (req, res) => {
  return res.status(200).json({
    ok: true,
    success: true,
    combos: COMBO_CATALOG,
  });
});

app.post('/api/combo-offers/select', (req, res) => {
  const payload = req.body || {};
  const domainName = String(payload.domainName || payload.domain || '')
    .trim()
    .toLowerCase();

  if (!domainName) {
    return res.status(400).json({
      ok: false,
      success: false,
      error: 'domainName is required',
    });
  }

  const comboId = String(payload.comboId || payload.id || 'LH-C1').trim();
  const catalogMatch = COMBO_CATALOG.find((c) => c.id === comboId);
  const comboName = String(
    payload.comboName || catalogMatch?.name || 'Combo Offer'
  ).trim();
  const unitPrice = Number(
    payload.unitPrice ?? payload.monthlyPrice ?? catalogMatch?.price ?? 0
  );
  const itemKey = String(
    payload.itemKey || `combo-${comboId}-${domainName}`
  ).trim();

  const item = {
    ...payload,
    id: comboId,
    comboId,
    comboName,
    name: payload.name || `${comboName} (${domainName})`,
    itemKey,
    domain: domainName,
    domainName,
    unitPrice: Number.isFinite(unitPrice) ? unitPrice : 0,
    quantity: Number(payload.quantity || 1),
    type: 'combo',
    selectedAt: new Date().toISOString(),
  };

  const existingIndex = serverCart.findIndex(
    (entry) => entry.itemKey === itemKey
  );
  if (existingIndex >= 0) {
    serverCart[existingIndex] = { ...serverCart[existingIndex], ...item };
  } else {
    serverCart.push(item);
  }

  return res.status(200).json({
    ok: true,
    success: true,
    message: `Selected ${domainName} for ${comboName}`,
    item,
    items: serverCart,
    count: serverCart.reduce(
      (sum, entry) => sum + Number(entry.quantity || 1),
      0
    ),
    totalAmount: calculateCartTotal(serverCart),
  });
});

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    message: 'ResellerClub middleware is running',
    version: 'v10-my-account',
  });
});

// =========================================
// RAZORPAY PAYMENT
// =========================================
const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID || '',
  key_secret: process.env.RAZORPAY_KEY_SECRET || '',
});

app.post('/api/payments/razorpay/order', async (req, res) => {
  try {
    const amountRupees = Number(req.body?.amount);
    if (!Number.isFinite(amountRupees) || amountRupees <= 0) {
      return res.status(400).json({ ok: false, error: 'Valid amount is required' });
    }

    const order = await razorpay.orders.create({
      amount: Math.round(amountRupees * 100),
      currency: 'INR',
      receipt: `lh_rcpt_${Date.now()}`,
      notes: {
        customerId: String(req.body?.customerId || ''),
        email: String(req.body?.email || ''),
      },
    });

    return res.status(201).json({
      ok: true,
      keyId: process.env.RAZORPAY_KEY_ID,
      order,
    });
  } catch (err) {
    console.error('Razorpay Order Error:', err);
    return res.status(500).json({ ok: false, error: 'Failed to create Razorpay order' });
  }
});

app.post('/api/payments/razorpay/verify', (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({ ok: false, error: 'Missing payment verification fields' });
  }

  const expectedSignature = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET || '')
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');

  if (expectedSignature !== razorpay_signature) {
    return res.status(400).json({ ok: false, error: 'Invalid payment signature' });
  }

  return res.json({
    ok: true,
    verified: true,
    orderId: razorpay_order_id,
    paymentId: razorpay_payment_id,
  });
});

// =========================================
// CONTACT US
// =========================================
app.post('/api/contact', (req, res) => {
  const body = req.body || {};
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const phone = String(body.phone || '').trim();
  const department = String(body.department || 'Sales').trim();
  const message = String(body.message || '').trim();
  const agreement = Boolean(body.agreement);

  if (!name || !email || !message) {
    return res.status(400).json({
      ok: false,
      error: 'Name, email, and message are required.',
    });
  }

  if (!agreement) {
    return res.status(400).json({
      ok: false,
      error: 'Please agree to the Terms of Service and Privacy Policy.',
    });
  }

  const allowedDepartments = new Set(['Sales', 'Billing', 'Technical']);
  const safeDepartment = allowedDepartments.has(department) ? department : 'Sales';

  const ticket = {
    id: `LH-MSG-${Date.now()}`,
    name,
    email,
    phone,
    department: safeDepartment,
    message,
    agreement: true,
    ip: req.ip || req.socket?.remoteAddress || '',
    createdAt: new Date().toISOString(),
  };

  try {
    saveContactMessage(ticket);
    return res.status(201).json({
      ok: true,
      message: 'Your enquiry has been submitted successfully.',
      ticketId: ticket.id,
      data: ticket,
    });
  } catch (err) {
    console.error('Save contact message error:', err.message);
    return res.status(500).json({
      ok: false,
      error: 'Failed to save your message.',
    });
  }
});

app.get('/api/contact', requireAdmin, (req, res) => {
  const messages = readContactMessages();
  return res.status(200).json({
    ok: true,
    count: messages.length,
    messages,
  });
});

// 0. Login
app.post('/api/auth/login', async (req, res) => {
  const email = String(req.body?.email || req.body?.username || '')
    .trim()
    .toLowerCase();
  const password = String(req.body?.password || '').trim();

  if (!email || !password) {
    return res.status(400).json({
      ok: false,
      error: 'Email and password are required.',
    });
  }

  const localUser = readLocalCustomers().find(
    (c) => String(c.email || '').trim().toLowerCase() === email
  );

  if (localUser) {
    if (String(localUser.password || '').trim() !== password) {
      return res.status(401).json({
        ok: false,
        error: 'Invalid email or password.',
      });
    }

    if (!process.env.SESSION_SECRET) {
      console.error('SESSION_SECRET missing in .env');
      return res.status(500).json({ ok: false, error: 'Server configuration error.' });
    }

    return res.json({
      ok: true,
      sessionToken: createSessionToken(email),
      customerId: String(localUser.customerId || DEFAULT_SANDBOX_CUSTOMER_ID),
      contactId: String(localUser.contactId || DEFAULT_SANDBOX_CONTACT_ID),
      name: localUser.name || '',
      email: localUser.email,
      username: localUser.email,
      customerStatus: 'Active',
    });
  }

  if (
    String(process.env.ALLOW_UNVERIFIED_RC_LOGIN || '').toLowerCase() !== 'true'
  ) {
    return res.status(401).json({
      ok: false,
      error: 'Account not found. Please create an account first.',
    });
  }

  // No session token here: the password is not verified on this path
  try {
    const customer = await rcClient.lookupCustomerByUsername(email);
    const customerId =
      customer?.customerid || customer?.customerId || customer?.id || '';

    if (!customerId) {
      return res.status(401).json({
        ok: false,
        error: 'Account not found. Please create an account first.',
      });
    }

    return res.json({
      ok: true,
      customerId: String(customerId),
      contactId: DEFAULT_SANDBOX_CONTACT_ID,
      name: customer?.name || '',
      email: customer?.useremail || customer?.email || email,
      username: customer?.username || email,
      customerStatus: customer?.customerstatus || 'Active',
    });
  } catch (error) {
    const rawStatus = error?.response?.status;
    const rcDetails = error?.response?.data || error?.message || 'Unknown error';
    console.error('Login Error:', rawStatus || 500, rcDetails);

    return res.status(toSafeHttpStatus(rawStatus)).json({
      ok: false,
      error: `Unable to verify login right now (RC ${rawStatus || 500}).`,
    });
  }
});

// 0a. My Account: mount modular router if available, otherwise safe fallback
const myAccountPath = path.join(__dirname, 'myAccount.js');
if (fs.existsSync(myAccountPath)) {
  const myAccountRouter = require('./myAccount');
  app.use('/api/my-account', myAccountRouter);
} else {
  app.post('/api/my-account/panel', async (req, res) => {
    try {
      const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const session = readSessionToken(token);
      if (!session) {
        return res.status(401).json({ ok: false, error: 'Please login again.' });
      }

      const user = readLocalCustomers().find(
        (c) => String(c.email || '').trim().toLowerCase() === session.email
      );
      if (!user?.customerId) {
        return res.status(400).json({
          ok: false,
          error: 'ResellerClub customer ID is not linked to this account.',
        });
      }

      if (!RC_HTTPAPI_URL || /\/v2$/i.test(RC_HTTPAPI_URL)) {
        return res.status(400).json({
          ok: false,
          code: 'UNSUPPORTED_TOKEN_ENDPOINT',
          error:
            'Panel auto-login is unavailable on the v2 Sandbox URL. Leave RC_HTTPAPI_URL unset in sandbox or configure a legacy HTTP API endpoint.',
        });
      }

      const clientIp = await getClientIp(req);

      if (Date.now() < cfBlockUntil) {
        const retrySeconds = Math.ceil((cfBlockUntil - Date.now()) / 1000);
        return res.status(403).json({
          ok: false,
          code: 'CLOUDFLARE_WAF_403',
          rayId: lastCfRayId || undefined,
          ip: clientIp,
          retryAfterSeconds: retrySeconds,
          error: `Cloudflare block active (RC 403). Retry in ${retrySeconds}s after allowlisting IP ${clientIp}.`,
        });
      }

      const params = new URLSearchParams({
        'auth-userid': process.env.RC_USER_ID || '',
        'api-key': process.env.RC_API_KEY || '',
        'customer-id': user.customerId,
        ip: clientIp,
      });

      const tokenUrl = `${RC_HTTPAPI_URL}/customers/generate-login-token.json?${params}`;
      const response = await fetch(tokenUrl, {
        headers: {
          Accept: 'application/json, text/plain, */*',
          'User-Agent': 'LionHostings-Backend/1.0',
        },
      });
      const text = (await response.text()).trim();

      let data;
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }

      const isCloudflareHtml =
        typeof data === 'string' && /cloudflare|attention required|cdn-cgi/i.test(data);
      const isHtml = typeof data === 'string' && data.startsWith('<');

      if (!response.ok || isHtml || typeof data !== 'string' || !data) {
        const rayId = extractCloudflareRayId(text, response.headers);
        if (response.status === 403 && isCloudflareHtml) {
          cfBlockUntil = Date.now() + CF_COOLDOWN_MS;
          lastCfRayId = rayId || '';
        }

        console.error('RC login token error:', {
          status: response.status,
          endpoint: RC_HTTPAPI_URL,
          customerId: user.customerId,
          ip: clientIp,
          rayId,
          isCloudflareHtml,
          bodyPreview: text.slice(0, 300),
        });

        return res
          .status(response.status === 403 ? 403 : response.status === 401 ? 401 : 502)
          .json({
            ok: false,
            code: isCloudflareHtml
              ? 'CLOUDFLARE_WAF_403'
              : response.status === 401
              ? 'RC_AUTH_401'
              : 'RC_TOKEN_ERROR',
            rayId: rayId || undefined,
            ip: clientIp,
            error: isCloudflareHtml
              ? `Cloudflare blocked My Account token request (RC ${response.status}). Allowlist IP ${clientIp} or share Ray ID ${rayId || 'N/A'}.`
              : response.status === 401
              ? 'Sandbox API rejected token auth (RC 401). Check RC_HTTPAPI_URL and credentials.'
              : `Unable to open My Account (RC ${response.status}).`,
          });
      }

      cfBlockUntil = 0;
      lastCfRayId = '';

      return res.json({
        ok: true,
        url: `${RC_PANEL_URL}/servlet/AutoLoginServlet?userLoginId=${encodeURIComponent(data)}&role=customer`,
      });
    } catch (error) {
      console.error('My Account error:', error.message);
      return res.status(500).json({ ok: false, error: 'Unable to open My Account.' });
    }
  });
}

// 1a. Check Domain Availability (ComboOffers primary)
app.get('/api/domains/available', async (req, res) => {
  const rawDomain = String(req.query.domainName || '').trim().toLowerCase();
  const domainName = rawDomain
    .replace(/^https?:\/\/(www\.)?/, '')
    .split('.')[0]
    .replace(/[^a-z0-9-]/g, '');
  const tlds = String(req.query.tlds || 'com,net,online,in,me')
    .split(',')
    .map((t) => t.trim().replace(/^\./, '').toLowerCase())
    .filter(Boolean);

  if (!domainName) {
    return res.status(400).json({
      success: false,
      ok: false,
      error: 'domainName query parameter is required',
      message: 'domainName query parameter is required',
    });
  }

  try {
    const response = await rcClient.get('/domains/available', {
      params: { domainName, tlds: tlds.join(',') },
    });
    return res.status(200).json({
      success: true,
      ok: true,
      data: response.data,
    });
  } catch (error) {
    console.error('Domain available Error:', error.response?.data || error.message);
    return res.status(502).json({
      success: false,
      ok: false,
      error: 'Unable to check domain availability right now.',
    });
  }
});

// 1b. Check Domain Availability (v2 /domains/available)
app.get('/api/domains/check', async (req, res) => {
  const rawNames = Array.isArray(req.query.domainName)
    ? req.query.domainName
    : String(req.query.domainName || '').split(',');
  const domainNames = rawNames
    .map((d) =>
      String(d || '')
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\/(www\.)?/, '')
        .split('.')[0]
        .replace(/[^a-z0-9-]/g, '')
    )
    .filter(Boolean);

  const rawTlds = Array.isArray(req.query.tlds)
    ? req.query.tlds
    : String(req.query.tlds || '').split(',');
  const tlds = rawTlds
    .map((t) => String(t || '').trim().replace(/^\./, '').toLowerCase())
    .filter(Boolean);

  if (!domainNames.length || !tlds.length) {
    return res.status(400).json({
      error: 'Both domainName and tlds query parameters are required',
    });
  }

  try {
    const response = await rcClient.get('/domains/available', {
      params: {
        domainName: domainNames.join(','),
        tlds: tlds.join(','),
        ...(req.query.dnsLookup !== undefined
          ? { dnsLookup: String(req.query.dnsLookup) === 'true' }
          : {}),
        ...(req.query.countryCode
          ? { countryCode: String(req.query.countryCode).trim() }
          : {}),
        ...(req.query.ipAddress
          ? { ipAddress: String(req.query.ipAddress).trim() }
          : {}),
      },
    });
    return res.json(response.data);
  } catch (error) {
    console.error('Check Domain Error:', error.response?.data || error.message);
    return res.status(error.response?.status || 500).json({
      error: 'Failed to check domain availability',
      details: error.response?.data || error.message,
    });
  }
});

// 1c. Check IDN Domain Availability
app.get('/api/domains/idn-available', async (req, res) => {
  const rawNames = Array.isArray(req.query.domainName)
    ? req.query.domainName
    : String(req.query.domainName || '').split(',');
  const domainNames = rawNames.map((d) => String(d || '').trim()).filter(Boolean);
  const tld = String(req.query.tld || '').trim().replace(/^\./, '').toLowerCase();
  const idnLanguageCode = String(req.query.idnLanguageCode || '').trim();

  if (!domainNames.length || !tld || !idnLanguageCode) {
    return res.status(400).json({
      ok: false,
      error: 'domainName, tld, and idnLanguageCode query parameters are required',
    });
  }

  try {
    const response = await rcClient.get('/domains/idn-available', {
      params: { domainName: domainNames, tld, idnLanguageCode },
    });
    return res.status(response.status || 200).json(response.data);
  } catch (error) {
    return res.status(error.response?.status || 500).json({
      ok: false,
      error: 'Failed to check IDN domain availability',
      details: error.response?.data || error.message,
    });
  }
});

// 1d. Check Premium Domain
app.get('/api/domains/premium-check', async (req, res) => {
  const domainName = String(req.query.domainName || '').trim().toLowerCase();
  if (!domainName) {
    return res.status(400).json({ ok: false, error: 'domainName query parameter is required' });
  }

  try {
    const response = await rcClient.get('/domains/premium-check', { params: { domainName } });
    return res.status(response.status || 200).json(response.data);
  } catch (error) {
    return res.status(error.response?.status || 500).json({
      ok: false,
      error: 'Failed to check premium domain',
      details: error.response?.data || error.message,
    });
  }
});

// 1e. Suggest Available Domain Names
app.get('/api/domains/suggestions', async (req, res) => {
  const keyword = String(req.query.keyword || '').trim().toLowerCase();
  if (!keyword) {
    return res.status(400).json({ ok: false, error: 'keyword query parameter is required' });
  }

  try {
    const response = await rcClient.get('/domains/suggestions', {
      params: {
        keyword,
        ...(req.query.noOfResults ? { noOfResults: Number(req.query.noOfResults) } : {}),
        ...(req.query.tlds ? { tlds: String(req.query.tlds).trim().toLowerCase() } : {}),
        ...(req.query.adult !== undefined ? { adult: String(req.query.adult) === 'true' } : {}),
        ...(req.query.lang ? { lang: String(req.query.lang).trim() } : {}),
      },
    });
    return res.status(response.status || 200).json(response.data);
  } catch (error) {
    return res.status(error.response?.status || 500).json({
      ok: false,
      error: 'Failed to fetch domain suggestions',
      details: error.response?.data || error.message,
    });
  }
});

// 2. Create a Customer Account
app.post('/api/customers', async (req, res) => {
  const {
    username,
    email,
    password,
    name,
    company,
    addressLine1,
    address1,
    city,
    state,
    country,
    zipcode,
    phoneCountryCode,
    phone,
    mobileCountryCode,
    mobile,
    languagePreference,
    acceptPolicy,
    indianGstId,
  } = req.body || {};

  const resolvedUsername = String(username || email || '').trim().toLowerCase();
  const resolvedAddress = String(address1 || addressLine1 || '').trim();

  if (
    !resolvedUsername ||
    !password ||
    !name ||
    !resolvedAddress ||
    !city ||
    !state ||
    !country ||
    !zipcode ||
    !phoneCountryCode ||
    !phone
  ) {
    return res.status(400).json({
      ok: false,
      error: 'All required customer fields (including state) are required',
    });
  }

  const cleanPassword = String(password).trim();
  if (!/^[a-zA-Z0-9]{8,15}$/.test(cleanPassword)) {
    return res.status(400).json({
      ok: false,
      error: 'Password must be 8-15 alphanumeric characters',
    });
  }

  try {
    const response = await rcClient.post('/customers', {
      username: resolvedUsername,
      email: resolvedUsername,
      password: cleanPassword,
      name: String(name).trim(),
      company: company ? String(company).trim() : 'N/A',
      address1: resolvedAddress,
      addressLine1: resolvedAddress,
      city: String(city).trim(),
      state: String(state).trim(),
      country: String(country).trim().toUpperCase(),
      zipcode: String(zipcode).trim(),
      phoneCountryCode: String(phoneCountryCode).trim(),
      phone: String(phone).trim(),
      mobileCountryCode: String(mobileCountryCode || phoneCountryCode).trim(),
      mobile: String(mobile || phone).trim(),
      languagePreference: languagePreference || 'en',
      acceptPolicy: acceptPolicy !== undefined ? Boolean(acceptPolicy) : true,
      ...(indianGstId ? { indianGstId: String(indianGstId).trim() } : {}),
    });

    const rawData = response?.data;
    const customerId =
      typeof rawData === 'object'
        ? rawData?.customerId || rawData?.customerid || rawData?.id || ''
        : String(rawData || '').trim();

    saveLocalCustomer({
      customerId: String(customerId || DEFAULT_SANDBOX_CUSTOMER_ID),
      contactId: DEFAULT_SANDBOX_CONTACT_ID,
      name: String(name).trim(),
      email: resolvedUsername,
      password: cleanPassword,
    });

    return res.status(201).json({
      ok: true,
      customerId: String(customerId),
      contactId: DEFAULT_SANDBOX_CONTACT_ID,
      customer: {
        customerId: String(customerId),
        name: String(name).trim(),
        email: resolvedUsername,
        username: resolvedUsername,
        customerStatus: 'Active',
      },
      raw: rawData,
    });
  } catch (error) {
    const rawStatus = error?.response?.status;
    const rcDetails = error?.response?.data || error?.message || 'Unknown error';
    console.error('Create Customer Error:', rawStatus || 500, rcDetails);

    return res.status(toSafeHttpStatus(rawStatus)).json({
      ok: false,
      error: 'Failed to create customer account.',
      details: rcDetails,
    });
  }
});

app.use("/api/shared-hosting", hostingPriceRoutes);
app.use("/api", hostingBusinessRoutes);
app.use("/api", windowsHostingRoutes);
app.use("/api", wordpressHostingRoutes);
app.use("/api/linux-kvm", hostingLinuxRoutes);
app.use("/api/dedicated-servers", hostingdedicatedRoutes);
app.use("/api/reseller-hosting", hostingResellerRoutes);
app.use("/api/windows-reseller", hostingWindowsResellerRoutes);
app.use("/api/website-security", hostingWebsiteSecurityRoutes);
app.use("/api/cyber-backup", hostingCyberBackupRoutes);
app.use("/api/xcitium-backup", hostingXcitiumBackupRoutes);
app.use("/api/business-email", hostingBusinessEmailRoutes);
app.use("/api/titan-email", hostingTitanEmailRoutes);
app.use("/api/enterprise-email", enterpriseEmailRoutes);
app.use("/api/googlemail", googlemailRoutes);
app.use("/api/domains", premiumdomainRoutes);

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

// Optional: HeroDomain / Admin quick status check
app.get('/api/hero-domain/config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  return res.json({
    ok: true,
    endpoints: {
      pricing: '/api/domains/pricing',
      check: '/api/domains/check',
      combos: '/api/combo-offers',
    },
  });
});

// End of server.js
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});



