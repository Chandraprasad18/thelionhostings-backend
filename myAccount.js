// myAccount.js
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const router = express.Router();

const CUSTOMERS_FILE = path.join(__dirname, 'customers.json');
const IP_REGEX = /^(?:\d{1,3}\.){3}\d{1,3}$|^[0-9a-fA-F:]+$/;

function readLocalCustomers() {
  try {
    if (!fs.existsSync(CUSTOMERS_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(CUSTOMERS_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error('Read local customers error:', err.message);
    return [];
  }
}

function readSessionToken(token) {
  const [data, signature] = String(token || '').split('.');
  if (!data || !signature || !process.env.SESSION_SECRET) return null;

  const received = Buffer.from(signature);
  const expected = Buffer.from(
    crypto.createHmac('sha256', process.env.SESSION_SECRET).update(data).digest('base64url')
  );
  if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString());
    return payload.exp > Date.now() ? payload : null;
  } catch {
    return null;
  }
}

function requireAuth(req, res, next) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const session = readSessionToken(token);
  if (!session) {
    return res.status(401).json({ ok: false, error: 'Please login again.' });
  }

  const email = String(session.email || '').trim().toLowerCase();
  const user = readLocalCustomers().find(
    (c) => String(c.email || '').trim().toLowerCase() === email
  );
  if (!user) {
    return res.status(404).json({ ok: false, error: 'Account not found.' });
  }

  req.accountUser = user;
  return next();
}

async function getClientIp(req) {
  const ip = String(req.ip || '').replace(/^::ffff:/, '');
  const isPrivate = /^(::1|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
  if (!isPrivate && IP_REGEX.test(ip)) return ip;

  // Localhost testing: use the public IP
  try {
    const response = await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(4000) });
    const text = (await response.text()).trim();
    return IP_REGEX.test(text) ? text : ip;
  } catch {
    return ip;
  }
}

router.get('/profile', requireAuth, (req, res) => {
  const { customerId, contactId, name, email, updatedAt } = req.accountUser;
  return res.json({
    ok: true,
    profile: { customerId, contactId, name, email, updatedAt, customerStatus: 'Active' },
  });
});

router.post('/panel', requireAuth, async (req, res) => {
  try {
    const { customerId } = req.accountUser;
    if (!customerId) {
      return res.status(400).json({ ok: false, error: 'Customer ID is not linked.' });
    }

    // Live panel needs a token from the live HTTP API (not sandbox, not /v2)
    const envUrl = String(process.env.RC_HTTPAPI_URL || '').trim().replace(/\/+$/, '');
    const apiUrl = envUrl && !/\/v2$/i.test(envUrl) ? envUrl : 'https://httpapi.com/api';
    const panelUrl = String(process.env.RC_PANEL_URL || 'https://manage.thelionhostings.com')
      .trim()
      .replace(/\/+$/, '');
    const ip = await getClientIp(req);

    const params = new URLSearchParams({
      'auth-userid': process.env.RC_USER_ID || '',
      'api-key': process.env.RC_API_KEY || '',
      'customer-id': String(customerId),
      ip,
    });

    const response = await fetch(`${apiUrl}/customers/generate-login-token.json?${params}`, {
      signal: AbortSignal.timeout(15000),
    });
    const text = (await response.text()).trim();

    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = text; // token as plain text
    }

    if (!response.ok || typeof data !== 'string' || !data || data.startsWith('<')) {
      console.error('RC login token error:', {
        status: response.status,
        endpoint: apiUrl,
        customerId,
        ip,
        body: text.slice(0, 300),
      });
      return res.status(502).json({
        ok: false,
        error: `Auto-login token not received (RC ${response.status}). ${data?.message || ''}`.trim(),
      });
    }

    const query = new URLSearchParams({ userLoginId: data, role: 'customer' });
    return res.json({ ok: true, url: `${panelUrl}/servlet/AutoLoginServlet?${query}` });
  } catch (error) {
    console.error('My Account error:', error.message);
    return res.status(500).json({ ok: false, error: 'Unable to open My Account.' });
  }
});

module.exports = router;