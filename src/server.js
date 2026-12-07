'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { URL } = require('node:url');
const { CoopDB, K_ANONYMITY_MIN } = require('./db');
const { compareOffers, CITY_DEFAULTS, USD_TO_CAD } = require('./tax');
const { seedDemoData } = require('./seed');

function readJSON(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 64 * 1024) {
        reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!body.trim()) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function sendJSON(res, code, data) {
  const payload = JSON.stringify(data);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
  });
  res.end(payload);
}

function createServer(options = {}) {
  const dbPath = options.dbPath || process.env.COOPSIGNAL_DB || path.join(__dirname, '..', 'coopsignal.db');
  const db = options.db || new CoopDB(dbPath, options.secret);
  const devMode = options.devMode !== undefined ? options.devMode : process.env.NODE_ENV !== 'production';
  const publicDir = path.join(__dirname, '..', 'public');

  if (options.seed !== false && db.listCompanies({}).length === 0) {
    seedDemoData(db);
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
        });
        return res.end();
      }

      const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = parsedUrl.pathname;

      if (pathname === '/api/health' && req.method === 'GET') {
        return sendJSON(res, 200, {
          status: 'ok',
          kAnonymityMin: K_ANONYMITY_MIN,
          usdToCad: USD_TO_CAD,
          cities: Object.keys(CITY_DEFAULTS)
        });
      }

      if (pathname === '/api/companies' && req.method === 'GET') {
        const query = parsedUrl.searchParams.get('q') || '';
        const city = parsedUrl.searchParams.get('city') || '';
        const minLevel = Number(parsedUrl.searchParams.get('minLevel') || 0);
        const companies = db.listCompanies({ query, city, minLevel });
        return sendJSON(res, 200, { companies, kAnonymityMin: K_ANONYMITY_MIN, usdToCad: USD_TO_CAD });
      }

      if (pathname.startsWith('/api/companies/') && req.method === 'GET') {
        const slug = decodeURIComponent(pathname.slice('/api/companies/'.length));
        const company = db.getCompany(slug);
        if (!company) return sendJSON(res, 404, { error: 'Company not found' });
        return sendJSON(res, 200, company);
      }

      if (pathname === '/api/compare' && req.method === 'POST') {
        const body = await readJSON(req);
        if (!Array.isArray(body.offers) || body.offers.length < 1 || body.offers.length > 6) {
          return sendJSON(res, 400, { error: 'Provide between 1 and 6 offers to compare.' });
        }
        return sendJSON(res, 200, { ranked: compareOffers(body.offers), usdToCad: USD_TO_CAD });
      }

      if (pathname === '/api/auth/request-code' && req.method === 'POST') {
        const body = await readJSON(req);
        const out = db.requestVerificationCode(body.email);
        // Never leak OTP in production; return devCode only in local dev mode for instant testing.
        return sendJSON(res, 200, {
          ok: true,
          expiresInSec: out.expiresInSec,
          ...(devMode ? { devCode: out.devCode } : {})
        });
      }

      if (pathname === '/api/auth/verify' && req.method === 'POST') {
        const body = await readJSON(req);
        const session = db.verifyCode(body.email, body.code);
        return sendJSON(res, 200, session);
      }

      if (pathname === '/api/offers' && req.method === 'POST') {
        const auth = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        const session = db.verifyToken(auth);
        if (!session) return sendJSON(res, 401, { error: 'Verify your @uwaterloo.ca email first.' });
        const body = await readJSON(req);
        const created = db.addOffer(session.anonId, body, 'verified');
        return sendJSON(res, 201, created);
      }

      if (pathname === '/api/signals' && req.method === 'POST') {
        const auth = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        const session = db.verifyToken(auth);
        if (!session) return sendJSON(res, 401, { error: 'Verify your @uwaterloo.ca email first.' });
        const body = await readJSON(req);
        const created = db.addSignal(session.anonId, body, 'verified');
        return sendJSON(res, 201, created);
      }

      // Static frontend fallback
      if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        const html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(html);
      }

      sendJSON(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJSON(res, err.statusCode || 500, { error: err.message || 'Internal server error' });
    }
  });

  return { server, db };
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3410);
  const { server } = createServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`CoopSignal V1 running at http://127.0.0.1:${port}`);
  });
}

module.exports = { createServer };
