'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateOffer, compareOffers } = require('../src/tax');
const { CoopDB } = require('../src/db');
const { createServer } = require('../src/server');

test('tax engine models US J-1 FICA exemption and ranks cross-border offers by net CAD savings', () => {
  const ranked = compareOffers([
    { company: 'SF Co', city: 'San Francisco, CA', hourlyRate: 60, housingStipendMonthly: 2000 },
    { company: 'Waterloo Co', city: 'Waterloo, ON', hourlyRate: 38, housingStipendMonthly: 0 }
  ]);
  assert.equal(ranked[0].company, 'SF Co');
  assert.equal(ranked[0].j1FicaExempt, true);
  assert.equal(ranked[1].j1FicaExempt, false);
  assert.ok(ranked[0].netSavingsCad > ranked[1].netSavingsCad);
  assert.ok(ranked[0].effectiveTaxRatePct > 10 && ranked[0].effectiveTaxRatePct < 35);
});

test('auth enforces @uwaterloo.ca domain and isolates raw email from offers table', () => {
  const db = new CoopDB(':memory:', 'test-secret');
  assert.throws(() => db.requestVerificationCode('someone@gmail.com'), /@uwaterloo\.ca/);

  const req = db.requestVerificationCode('alice@uwaterloo.ca');
  assert.match(req.devCode, /^\d{6}$/);

  assert.throws(() => db.verifyCode('alice@uwaterloo.ca', '000000'), /Invalid/);
  const session = db.verifyCode('alice@uwaterloo.ca', req.devCode);
  assert.ok(session.token && session.anonId);
  assert.ok(!session.anonId.includes('alice'));

  db.addOffer(session.anonId, {
    company: 'Acme Security',
    city: 'Toronto, ON',
    hourlyRate: 48,
    coopLevel: 4,
    term: 'Winter 2027'
  });

  // Verify raw email does not appear anywhere in the offers table
  const rows = db.db.prepare('SELECT * FROM offers').all();
  assert.equal(rows.length, 1);
  assert.ok(!JSON.stringify(rows).includes('alice@uwaterloo.ca'));
  db.close();
});

test('k-anonymity hides exact salaries below 3 submissions and unlocks at 3', () => {
  const db = new CoopDB(':memory:', 'test-secret');
  db.addOffer('u1', { company: 'StealthLab', city: 'Waterloo, ON', hourlyRate: 42, coopLevel: 2, term: 'Winter 2027' });
  db.addOffer('u2', { company: 'StealthLab', city: 'Waterloo, ON', hourlyRate: 46, coopLevel: 3, term: 'Winter 2027' });

  let co = db.getCompany('stealthlab');
  assert.equal(co.submissions, 2);
  assert.equal(co.kAnonymous, false);
  assert.equal(co.medianHourly, undefined);

  // Outlier guard rejects impossible rates
  assert.throws(() => db.addOffer('u3', { company: 'StealthLab', city: 'Waterloo, ON', hourlyRate: 500, coopLevel: 3, term: 'Winter 2027' }), /outlier/);
  // Duplicate submission for same user/company/term rejected
  assert.throws(() => db.addOffer('u1', { company: 'StealthLab', city: 'Waterloo, ON', hourlyRate: 44, coopLevel: 2, term: 'Winter 2027' }), /already submitted/);

  db.addOffer('u3', { company: 'StealthLab', city: 'Waterloo, ON', hourlyRate: 50, coopLevel: 4, term: 'Winter 2027' });
  co = db.getCompany('stealthlab');
  assert.equal(co.submissions, 3);
  assert.equal(co.kAnonymous, true);
  assert.equal(co.medianHourly, 46);
  db.close();
});

test('HTTP server end-to-end flow: explore, compare, verify, submit offer and signal', async () => {
  const { server, db } = createServer({ dbPath: ':memory:', seed: true, devMode: true, secret: 'http-secret' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Explore seeded companies
    const listRes = await fetch(`${base}/api/companies`);
    assert.equal(listRes.status, 200);
    const listData = await listRes.json();
    assert.ok(listData.companies.length >= 6);

    // 2. Compare offers
    const cmpRes = await fetch(`${base}/api/compare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        offers: [
          { company: 'Stripe', city: 'San Francisco, CA', hourlyRate: 58, housingStipendMonthly: 2000 },
          { company: 'Shopify', city: 'Toronto, ON', hourlyRate: 46, housingStipendMonthly: 0 }
        ]
      })
    });
    assert.equal(cmpRes.status, 200);
    const cmpData = await cmpRes.json();
    assert.equal(cmpData.ranked.length, 2);
    assert.equal(cmpData.ranked[0].company, 'Stripe');

    // 3. Unauthenticated submission rejected
    const unauth = await fetch(`${base}/api/offers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company: 'Stripe', city: 'San Francisco, CA', hourlyRate: 60 })
    });
    assert.equal(unauth.status, 401);

    // 4. Full @uwaterloo.ca verify -> submit offer -> submit hiring signal
    const otpRes = await fetch(`${base}/api/auth/request-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'student@uwaterloo.ca' })
    });
    const { devCode } = await otpRes.json();

    const verRes = await fetch(`${base}/api/auth/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'student@uwaterloo.ca', code: devCode })
    });
    const { token } = await verRes.json();
    assert.ok(token);

    const subRes = await fetch(`${base}/api/offers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ company: 'Stripe', city: 'San Francisco, CA', hourlyRate: 64, housingStipendMonthly: 2000, coopLevel: 5, term: 'Winter 2027' })
    });
    assert.equal(subRes.status, 201);

    const sigRes = await fetch(`${base}/api/signals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ company: 'Stripe', stage: 'INTERVIEW', term: 'Winter 2027' })
    });
    assert.equal(sigRes.status, 201);

    const htmlRes = await fetch(`${base}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('CoopSignal'));
  } finally {
    server.close();
    db.close();
  }
});
