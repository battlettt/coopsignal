'use strict';

// Realistic sample cohorts clearly tagged source='seed_demo' so V1 is immediately
// explorable while keeping live @uwaterloo.ca verified submissions cleanly separated.
const SEED_OFFERS = [
  // Stripe (San Francisco, USD)
  { company: 'Stripe', role: 'SWE Intern', city: 'San Francisco, CA', currency: 'USD', hourlyRate: 58, housingStipendMonthly: 2000, relocationBonus: 1500, coopLevel: 4, term: 'Fall 2026', returnOffer: true },
  { company: 'Stripe', role: 'Security Engineering Intern', city: 'San Francisco, CA', currency: 'USD', hourlyRate: 60, housingStipendMonthly: 2000, relocationBonus: 1500, coopLevel: 5, term: 'Winter 2026', returnOffer: true },
  { company: 'Stripe', role: 'SWE Intern', city: 'Seattle, WA', currency: 'USD', hourlyRate: 56, housingStipendMonthly: 1800, relocationBonus: 1200, coopLevel: 3, term: 'Spring 2026', returnOffer: true },
  { company: 'Stripe', role: 'Infrastructure Intern', city: 'San Francisco, CA', currency: 'USD', hourlyRate: 62, housingStipendMonthly: 2000, relocationBonus: 1500, coopLevel: 6, term: 'Fall 2026', returnOffer: true },

  // Databricks (San Francisco / Seattle, USD)
  { company: 'Databricks', role: 'SWE Intern', city: 'San Francisco, CA', currency: 'USD', hourlyRate: 61, housingStipendMonthly: 2200, relocationBonus: 1000, coopLevel: 4, term: 'Fall 2026', returnOffer: true },
  { company: 'Databricks', role: 'Distributed Systems Intern', city: 'Seattle, WA', currency: 'USD', hourlyRate: 59, housingStipendMonthly: 2000, relocationBonus: 1000, coopLevel: 5, term: 'Spring 2026', returnOffer: true },
  { company: 'Databricks', role: 'SWE Intern', city: 'San Francisco, CA', currency: 'USD', hourlyRate: 63, housingStipendMonthly: 2200, relocationBonus: 1000, coopLevel: 5, term: 'Winter 2026', returnOffer: true },

  // Shopify (Toronto / Remote Canada, CAD)
  { company: 'Shopify', role: 'Engineering Intern', city: 'Toronto, ON', currency: 'CAD', hourlyRate: 44, housingStipendMonthly: 0, relocationBonus: 0, coopLevel: 2, term: 'Fall 2026', returnOffer: true },
  { company: 'Shopify', role: 'Security Intern', city: 'Remote (Canada)', currency: 'CAD', hourlyRate: 47, housingStipendMonthly: 0, relocationBonus: 0, coopLevel: 3, term: 'Spring 2026', returnOffer: true },
  { company: 'Shopify', role: 'Backend Intern', city: 'Toronto, ON', currency: 'CAD', hourlyRate: 49, housingStipendMonthly: 0, relocationBonus: 0, coopLevel: 4, term: 'Winter 2026', returnOffer: false },
  { company: 'Shopify', role: 'Data Engineering Intern', city: 'Ottawa, ON', currency: 'CAD', hourlyRate: 45, housingStipendMonthly: 0, relocationBonus: 0, coopLevel: 3, term: 'Fall 2026', returnOffer: true },

  // Wealthsimple (Toronto, CAD)
  { company: 'Wealthsimple', role: 'SWE Intern', city: 'Toronto, ON', currency: 'CAD', hourlyRate: 46, housingStipendMonthly: 0, relocationBonus: 0, coopLevel: 3, term: 'Fall 2026', returnOffer: true },
  { company: 'Wealthsimple', role: 'AppSec Intern', city: 'Toronto, ON', currency: 'CAD', hourlyRate: 48, housingStipendMonthly: 0, relocationBonus: 0, coopLevel: 4, term: 'Spring 2026', returnOffer: true },
  { company: 'Wealthsimple', role: 'SWE Intern', city: 'Toronto, ON', currency: 'CAD', hourlyRate: 43, housingStipendMonthly: 0, relocationBonus: 0, coopLevel: 2, term: 'Winter 2026', returnOffer: false },

  // Geotab (Waterloo, CAD)
  { company: 'Geotab', role: 'Embedded / Data Intern', city: 'Waterloo, ON', currency: 'CAD', hourlyRate: 34, housingStipendMonthly: 0, relocationBonus: 0, coopLevel: 1, term: 'Fall 2026', returnOffer: true },
  { company: 'Geotab', role: 'Security Analyst Intern', city: 'Waterloo, ON', currency: 'CAD', hourlyRate: 37, housingStipendMonthly: 0, relocationBonus: 0, coopLevel: 2, term: 'Spring 2026', returnOffer: true },
  { company: 'Geotab', role: 'Software Developer Intern', city: 'Waterloo, ON', currency: 'CAD', hourlyRate: 39, housingStipendMonthly: 0, relocationBonus: 0, coopLevel: 3, term: 'Winter 2026', returnOffer: true },

  // Faire (Waterloo / Toronto, CAD)
  { company: 'Faire', role: 'Backend SWE Intern', city: 'Waterloo, ON', currency: 'CAD', hourlyRate: 48, housingStipendMonthly: 500, relocationBonus: 0, coopLevel: 3, term: 'Fall 2026', returnOffer: true },
  { company: 'Faire', role: 'ML Engineering Intern', city: 'Toronto, ON', currency: 'CAD', hourlyRate: 51, housingStipendMonthly: 500, relocationBonus: 0, coopLevel: 4, term: 'Spring 2026', returnOffer: true },
  { company: 'Faire', role: 'Full Stack Intern', city: 'Waterloo, ON', currency: 'CAD', hourlyRate: 45, housingStipendMonthly: 500, relocationBonus: 0, coopLevel: 2, term: 'Winter 2026', returnOffer: true }
];

const SEED_SIGNALS = [
  ['Stripe', 'OA', 19], ['Stripe', 'INTERVIEW', 7], ['Stripe', 'OFFER', 3],
  ['Databricks', 'OA', 24], ['Databricks', 'INTERVIEW', 9], ['Databricks', 'OFFER', 4],
  ['Shopify', 'APPLIED', 42], ['Shopify', 'INTERVIEW', 14], ['Shopify', 'OFFER', 6],
  ['Wealthsimple', 'OA', 16], ['Wealthsimple', 'INTERVIEW', 8], ['Wealthsimple', 'OFFER', 3],
  ['Geotab', 'INTERVIEW', 18], ['Geotab', 'OFFER', 9],
  ['Faire', 'OA', 12], ['Faire', 'INTERVIEW', 6], ['Faire', 'OFFER', 3]
];

function seedDemoData(db) {
  let inserted = 0;
  SEED_OFFERS.forEach((offer, idx) => {
    try {
      db.addOffer(`seed-anon-${idx}`, offer, 'seed_demo');
      inserted++;
    } catch {
      // Already seeded
    }
  });
  let sigCount = 0;
  for (const [company, stage, n] of SEED_SIGNALS) {
    for (let i = 0; i < n; i++) {
      db.addSignal(`seed-sig-${company}-${stage}-${i}`, { company, stage, term: 'Winter 2027' }, 'seed_demo');
      sigCount++;
    }
  }
  return { offersSeeded: inserted, signalsSeeded: sigCount };
}

if (require.main === module) {
  const path = require('node:path');
  const { CoopDB } = require('./db');
  const dbPath = process.env.COOPSIGNAL_DB || path.join(__dirname, '..', 'coopsignal.db');
  const db = new CoopDB(dbPath);
  const stats = seedDemoData(db);
  db.close();
  console.log('Seeded CoopSignal demo data:', stats, 'at', dbPath);
}

module.exports = { seedDemoData };
