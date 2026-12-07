'use strict';

const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { calculateOffer } = require('./tax');

const K_ANONYMITY_MIN = 3;
const ALLOWED_STAGES = new Set(['APPLIED', 'OA', 'INTERVIEW', 'OFFER', 'RANKED']);

function slugify(name) {
  return String(name || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

class CoopDB {
  constructor(dbPath, secret) {
    this.db = new DatabaseSync(dbPath || ':memory:');
    this.secret = secret || process.env.COOPSIGNAL_SECRET || 'coopsignal-dev-salt-change-in-prod';
    this.initSchema();
  }

  initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS auth_challenges (
        email_hash TEXT PRIMARY KEY,
        code_hash TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS offers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        anon_id TEXT NOT NULL,
        company TEXT NOT NULL,
        company_slug TEXT NOT NULL,
        role TEXT NOT NULL,
        city TEXT NOT NULL,
        currency TEXT NOT NULL,
        hourly_rate REAL NOT NULL,
        housing_stipend_monthly REAL NOT NULL DEFAULT 0,
        relocation_bonus REAL NOT NULL DEFAULT 0,
        coop_level INTEGER NOT NULL,
        term TEXT NOT NULL,
        return_offer INTEGER NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'verified',
        created_at TEXT NOT NULL,
        UNIQUE(anon_id, company_slug, term)
      );

      CREATE TABLE IF NOT EXISTS signals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        anon_id TEXT NOT NULL,
        company TEXT NOT NULL,
        company_slug TEXT NOT NULL,
        term TEXT NOT NULL,
        stage TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'verified',
        created_at TEXT NOT NULL,
        UNIQUE(anon_id, company_slug, term, stage)
      );

      CREATE INDEX IF NOT EXISTS idx_offers_slug ON offers(company_slug);
      CREATE INDEX IF NOT EXISTS idx_signals_slug ON signals(company_slug);
    `);
  }

  close() {
    this.db.close();
  }

  hashValue(val) {
    return crypto.createHmac('sha256', this.secret).update(String(val)).digest('hex');
  }

  /**
   * Step 1 of anonymous @uwaterloo.ca verification: validates domain and stores ONLY a hashed OTP.
   */
  requestVerificationCode(email) {
    const clean = String(email || '').trim().toLowerCase();
    if (!/^[a-z0-9._%+-]+@uwaterloo\.ca$/.test(clean)) {
      const err = new Error('Only @uwaterloo.ca email addresses are accepted for student verification.');
      err.statusCode = 400;
      throw err;
    }
    const code = String(crypto.randomInt(100000, 999999));
    const emailHash = this.hashValue('email:' + clean);
    const codeHash = this.hashValue('otp:' + emailHash + ':' + code);
    const expiresAt = Date.now() + 10 * 60 * 1000;

    this.db.prepare(`
      INSERT INTO auth_challenges (email_hash, code_hash, expires_at, attempts)
      VALUES (?, ?, ?, 0)
      ON CONFLICT(email_hash) DO UPDATE SET
        code_hash = excluded.code_hash,
        expires_at = excluded.expires_at,
        attempts = 0
    `).run(emailHash, codeHash, expiresAt);

    return { ok: true, devCode: code, expiresInSec: 600 };
  }

  /**
   * Step 2: verifies OTP, deletes the challenge, and returns a signed anonymous token.
   * Raw email is never persisted in offers or signals tables.
   */
  verifyCode(email, code) {
    const clean = String(email || '').trim().toLowerCase();
    const emailHash = this.hashValue('email:' + clean);
    const row = this.db.prepare('SELECT code_hash, expires_at, attempts FROM auth_challenges WHERE email_hash = ?').get(emailHash);
    if (!row) {
      const err = new Error('No active verification request found for this email.');
      err.statusCode = 401;
      throw err;
    }
    if (Date.now() > row.expires_at || row.attempts >= 5) {
      this.db.prepare('DELETE FROM auth_challenges WHERE email_hash = ?').run(emailHash);
      const err = new Error('Verification code expired or too many attempts.');
      err.statusCode = 401;
      throw err;
    }
    const expectedHash = this.hashValue('otp:' + emailHash + ':' + String(code || '').trim());
    if (!crypto.timingSafeEqual(Buffer.from(expectedHash), Buffer.from(row.code_hash))) {
      this.db.prepare('UPDATE auth_challenges SET attempts = attempts + 1 WHERE email_hash = ?').run(emailHash);
      const err = new Error('Invalid verification code.');
      err.statusCode = 401;
      throw err;
    }
    this.db.prepare('DELETE FROM auth_challenges WHERE email_hash = ?').run(emailHash);

    // Derive an anonymous identifier that cannot be inverted back to the student's email.
    const anonId = this.hashValue('anon:' + emailHash).slice(0, 24);
    const token = this.signToken({ anonId, exp: Date.now() + 30 * 24 * 60 * 60 * 1000 });
    return { token, anonId };
  }

  signToken(payload) {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto.createHmac('sha256', this.secret).update(body).digest('base64url');
    return `${body}.${sig}`;
  }

  verifyToken(token) {
    if (!token || typeof token !== 'string' || !token.includes('.')) return null;
    const [body, sig] = token.split('.');
    const expected = crypto.createHmac('sha256', this.secret).update(body).digest('base64url');
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      return null;
    }
    try {
      const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
      if (!parsed.anonId || Date.now() > parsed.exp) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  addOffer(anonId, data, source = 'verified') {
    const company = String(data.company || '').trim();
    const role = String(data.role || 'Software Engineering Intern').trim();
    const city = String(data.city || 'Toronto, ON').trim();
    const currency = String(data.currency || (city.includes(', CA') || city.includes(', NY') || city.includes(', WA') || city.includes(', TX') ? 'USD' : 'CAD')).toUpperCase();
    const hourly = Number(data.hourlyRate);
    const housing = Number(data.housingStipendMonthly || 0);
    const reloc = Number(data.relocationBonus || 0);
    const level = Number(data.coopLevel || 1);
    const term = String(data.term || 'Winter 2027').trim();
    const returnOffer = data.returnOffer ? 1 : 0;

    if (!company || company.length > 80) {
      const err = new Error('Company name is required (max 80 chars).');
      err.statusCode = 400;
      throw err;
    }
    if (!Number.isFinite(hourly) || hourly < 15 || hourly > 180) {
      const err = new Error('Hourly rate rejected by outlier guard (must be between 15 and 180).');
      err.statusCode = 400;
      throw err;
    }
    if (!Number.isFinite(housing) || housing < 0 || housing > 8000) {
      const err = new Error('Housing stipend out of valid bounds (0 to 8000/mo).');
      err.statusCode = 400;
      throw err;
    }
    if (!Number.isInteger(level) || level < 1 || level > 6) {
      const err = new Error('Co-op level must be an integer between 1 and 6.');
      err.statusCode = 400;
      throw err;
    }

    const slug = slugify(company);
    try {
      const res = this.db.prepare(`
        INSERT INTO offers (
          anon_id, company, company_slug, role, city, currency,
          hourly_rate, housing_stipend_monthly, relocation_bonus,
          coop_level, term, return_offer, source, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        anonId, company, slug, role, city, currency,
        hourly, housing, reloc, level, term, returnOffer, source, new Date().toISOString()
      );
      return { id: Number(res.lastInsertRowid), companySlug: slug };
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) {
        const err = new Error('You already submitted an offer for this company and term.');
        err.statusCode = 409;
        throw err;
      }
      throw e;
    }
  }

  addSignal(anonId, data, source = 'verified') {
    const company = String(data.company || '').trim();
    const stage = String(data.stage || '').trim().toUpperCase();
    const term = String(data.term || 'Winter 2027').trim();
    if (!company || !ALLOWED_STAGES.has(stage)) {
      const err = new Error('Valid company and stage (APPLIED, OA, INTERVIEW, OFFER, RANKED) are required.');
      err.statusCode = 400;
      throw err;
    }
    const slug = slugify(company);
    this.db.prepare(`
      INSERT OR IGNORE INTO signals (anon_id, company, company_slug, term, stage, source, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(anonId, company, slug, term, stage, source, new Date().toISOString());
    return { ok: true, companySlug: slug, stage };
  }

  /**
   * Lists companies with k-anonymity enforcement: exact salary bands are withheld
   * until a company reaches at least K_ANONYMITY_MIN (3) submissions.
   */
  listCompanies({ query = '', city = '', minLevel = 0 } = {}) {
    const allOffers = this.db.prepare('SELECT * FROM offers').all();
    const allSignals = this.db.prepare('SELECT company_slug, stage, COUNT(*) as n FROM signals GROUP BY company_slug, stage').all();

    const sigMap = new Map();
    for (const s of allSignals) {
      if (!sigMap.has(s.company_slug)) sigMap.set(s.company_slug, {});
      sigMap.get(s.company_slug)[s.stage] = Number(s.n);
    }

    const groups = new Map();
    for (const o of allOffers) {
      if (city && o.city.toLowerCase() !== city.toLowerCase()) continue;
      if (minLevel && o.coop_level < minLevel) continue;
      if (!groups.has(o.company_slug)) {
        groups.set(o.company_slug, { company: o.company, slug: o.company_slug, rows: [] });
      }
      groups.get(o.company_slug).rows.push(o);
    }

    const q = query.trim().toLowerCase();
    const results = [];
    for (const [, g] of groups) {
      if (q && !g.company.toLowerCase().includes(q) && !g.rows.some(r => r.city.toLowerCase().includes(q))) {
        continue;
      }
      const count = g.rows.length;
      const kAnonymous = count >= K_ANONYMITY_MIN;
      const cities = [...new Set(g.rows.map(r => r.city))];
      const primaryCurrency = g.rows[0].currency;
      const verifiedCount = g.rows.filter(r => r.source === 'verified').length;
      const seededCount = g.rows.filter(r => r.source === 'seed_demo').length;

      let summary = {
        company: g.company,
        slug: g.slug,
        submissions: count,
        verifiedSubmissions: verifiedCount,
        seededDemoSubmissions: seededCount,
        kAnonymous,
        kMinRequired: K_ANONYMITY_MIN,
        cities,
        currency: primaryCurrency,
        signals: sigMap.get(g.slug) || {}
      };

      if (kAnonymous) {
        const rates = g.rows.map(r => r.hourly_rate).sort((a, b) => a - b);
        const stipends = g.rows.map(r => r.housing_stipend_monthly).sort((a, b) => a - b);
        const nets = g.rows.map(r => calculateOffer({
          company: r.company,
          city: r.city,
          currency: r.currency,
          hourlyRate: r.hourly_rate,
          housingStipendMonthly: r.housing_stipend_monthly,
          relocationBonus: r.relocation_bonus
        }).netSavingsCad).sort((a, b) => a - b);
        const returnRatePct = Math.round((g.rows.filter(r => r.return_offer === 1).length / count) * 100);

        summary = {
          ...summary,
          medianHourly: Number(percentile(rates, 0.5).toFixed(2)),
          p25Hourly: Number(percentile(rates, 0.25).toFixed(2)),
          p75Hourly: Number(percentile(rates, 0.75).toFixed(2)),
          medianStipendMonthly: Math.round(percentile(stipends, 0.5)),
          medianNetSavingsCad: Math.round(percentile(nets, 0.5)),
          returnOfferPct: returnRatePct
        };
      }
      results.push(summary);
    }

    return results.sort((a, b) => (b.medianNetSavingsCad || 0) - (a.medianNetSavingsCad || 0) || b.submissions - a.submissions);
  }

  getCompany(slug) {
    const list = this.listCompanies({});
    const match = list.find(c => c.slug === slugify(slug));
    return match || null;
  }
}

module.exports = {
  CoopDB,
  K_ANONYMITY_MIN,
  slugify
};
