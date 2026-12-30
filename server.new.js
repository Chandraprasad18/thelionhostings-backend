// Chalantu: node update-server.cjs
const fs = require('fs');
const { execFileSync } = require('child_process');

const block = "// 1b. Domain availability + price
const axios = require('axios');
// TLD -> ResellerClub product key
const PRODUCT_KEYS = {
  com: 'domcno', net: 'dotnet', org: 'domorg', in: 'dotin',
  ai: 'dotai', online: 'dotonline', me: 'dotme',
};

// Apana set karithiba price. Pratyeka request re file padha jae, restart darkar nahin
const PRICE_FILE = path.join(__dirname, 'prices.json');
function readPrices() {
  try {
    return { protect: 194.7, domains: {}, ...JSON.parse(fs.readFileSync(PRICE_FILE, 'utf8')) };
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('prices.json Error:', error.message);
    return { protect: 194.7, domains: {} };
  }
}

let cache = { at: 0, data: null };

async function getPriceList() {
  if (cache.data && Date.now() - cache.at < 60 * 60 * 1000) return cache.data;
  const base = process.env.RC_HTTPAPI_URL || 'https://test.httpapi.com';
  const { data } = await axios.get(`${base}/api/products/customer-price.json`, {
    params: { 'auth-userid': process.env.RC_USER_ID, 'api-key': process.env.RC_API_KEY },
    timeout: 30000,
  });
  if (data?.status === 'ERROR') throw new Error(data.message);
  cache = { at: Date.now(), data };
  return data;
}

async function checkOne(label, tld, prices) {
  const domainName = `${label}.${tld}`;
  const { data } = await rcClient.get('/domains/available', {
    params: { domainName: label, tlds: tld },
  });
  const info =
    data?.domains?.find((d) => !d.domainName || d.domainName === domainName || d.domainName === label) ||
    data?.[domainName] || {};

  // Premium domain ra nija price response re ase
  const premiumCost = info.cost?.find((c) => /create|add|regist/i.test(c.action))?.price;
  const listPrice = prices[PRODUCT_KEYS[tld]]?.addnewdomain?.['1'];
  // Premium nuhen hele apananka price age, na thile ResellerClub price
  const price = Number(premiumCost || readPrices().domains[tld] || listPrice) || 0;
  const status = String(info.status || 'unknown').toLowerCase();

  if (!price) console.warn('Price milila nahin:', domainName, PRODUCT_KEYS[tld]);

  return {
    domainName,
    // price na thile available dekhaibaa nahin
    status: status === 'available' && !price ? 'unknown' : status,
    price,
    premium: Boolean(premiumCost),
  };
}

app.get('/api/prices', (req, res) => res.json(readPrices()));

app.put('/api/admin/prices', (req, res) => {
  if (!process.env.ADMIN_KEY || req.headers['x-admin-key'] !== process.env.ADMIN_KEY) {
    return res.status(401).json({ error: 'Invalid admin key' });
  }

  const { protect, domains = {} } = req.body || {};
  const next = readPrices();
  const valid = (v) => Number.isFinite(v) && v > 0;

  if (protect !== undefined) {
    if (!valid(protect)) return res.status(400).json({ error: 'protect must be a number above 0' });
    next.protect = protect;
  }
  for (const [tld, value] of Object.entries(domains)) {
    if (!PRODUCT_KEYS[tld]) return res.status(400).json({ error: `Unknown TLD: ${tld}` });
    // null pathaile puni ResellerClub price asiba
    if (value === null) delete next.domains[tld];
    else if (valid(value)) next.domains[tld] = value;
    else return res.status(400).json({ error: `Invalid price for ${tld}` });
  }

  fs.writeFileSync(PRICE_FILE, JSON.stringify(next, null, 2));
  return res.json(next);
});

app.get('/api/domains/check', async (req, res) => {
  const label = String(req.query.domainName || '').trim().toLowerCase()
    .split('.')[0].replace(/[^a-z0-9-]/g, '');
  if (!label) return res.status(400).json({ error: 'domainName is required' });

  const asked = String(req.query.tlds || '').toLowerCase().split(',');
  const tlds = [...new Set([...asked, ...Object.keys(PRODUCT_KEYS)])]
    .filter((t) => PRODUCT_KEYS[t]);

  try {
    const prices = await getPriceList();
    const domains = await Promise.all(tlds.map((tld) => checkOne(label, tld, prices)));
    return res.json({ domains });
  } catch (error) {
    console.error('Domain Check Error:', error.response?.data || error.message);
    return res.status(502).json({ error: 'Domain check failed' });
  }
});

// 2. Create a Customer Account');
if (start < 0 || end < start) throw new Error('server.js re section milila nahin');

const next = (old.slice(0, start) + block + old.slice(end))
  .replace(/^require\('\.\/domainPricing'\)\(app\);.*\n/m, '');

fs.writeFileSync('server.new.js', next);
execFileSync(process.execPath, ['--check', 'server.new.js']);
fs.copyFileSync('server.js', 'server.js.bak');
fs.renameSync('server.new.js', 'server.js');
console.log('server.js update heigala');