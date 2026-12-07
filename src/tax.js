'use strict';

// Deterministic 16-week (4-month) cross-border co-op take-home calculator.
// Models Canadian (ON, BC, QC, AB) and US (CA, NY, WA, TX) J-1 nonresident FICA-exempt
// interns using progressive annualized brackets + realistic city rent baselines.

const USD_TO_CAD = 1.38;
const WEEKS_PER_TERM = 16;
const HOURS_PER_WEEK = 40;
const MONTHS_PER_TERM = 4;

const CITY_DEFAULTS = {
  'Waterloo, ON':      { country: 'CA', region: 'ON', currency: 'CAD', rentMonthly: 1050, transitMonthly: 0 },
  'Toronto, ON':       { country: 'CA', region: 'ON', currency: 'CAD', rentMonthly: 1650, transitMonthly: 156 },
  'Ottawa, ON':        { country: 'CA', region: 'ON', currency: 'CAD', rentMonthly: 1350, transitMonthly: 128 },
  'Vancouver, BC':     { country: 'CA', region: 'BC', currency: 'CAD', rentMonthly: 1600, transitMonthly: 110 },
  'Montreal, QC':      { country: 'CA', region: 'QC', currency: 'CAD', rentMonthly: 1200, transitMonthly: 100 },
  'Calgary, AB':       { country: 'CA', region: 'AB', currency: 'CAD', rentMonthly: 1250, transitMonthly: 115 },
  'San Francisco, CA': { country: 'US', region: 'CA', currency: 'USD', rentMonthly: 2250, transitMonthly: 98 },
  'New York, NY':      { country: 'US', region: 'NY', currency: 'USD', rentMonthly: 2300, transitMonthly: 132 },
  'Seattle, WA':       { country: 'US', region: 'WA', currency: 'USD', rentMonthly: 1850, transitMonthly: 100 },
  'Austin, TX':        { country: 'US', region: 'TX', currency: 'USD', rentMonthly: 1450, transitMonthly: 60 },
  'Remote (Canada)':   { country: 'CA', region: 'ON', currency: 'CAD', rentMonthly: 1000, transitMonthly: 0 }
};

function progressiveTax(income, brackets) {
  let tax = 0;
  let prev = 0;
  for (const [cap, rate] of brackets) {
    if (income <= prev) break;
    const taxable = Math.min(income, cap) - prev;
    tax += taxable * rate;
    prev = cap;
  }
  return Math.max(0, tax);
}

// 2025/2026 simplified progressive tax brackets (annualized, then scaled to term proportion).
const CA_FED = [
  [57375, 0.15],
  [114750, 0.205],
  [177882, 0.26],
  [253414, 0.29],
  [Infinity, 0.33]
];
const CA_PROV = {
  ON: [[52886, 0.0505], [105775, 0.0915], [150000, 0.1116], [220000, 0.1216], [Infinity, 0.1316]],
  BC: [[49279, 0.0506], [98560, 0.077], [113158, 0.105], [137407, 0.1229], [Infinity, 0.147]],
  QC: [[53255, 0.14], [106495, 0.19], [129590, 0.24], [Infinity, 0.2575]],
  AB: [[151234, 0.10], [181481, 0.12], [241974, 0.13], [Infinity, 0.14]]
};

const US_FED_NR = [
  [11925, 0.10],
  [48475, 0.12],
  [103350, 0.22],
  [197300, 0.24],
  [Infinity, 0.32]
];
const US_STATE = {
  CA: [[10756, 0.01], [25499, 0.02], [40245, 0.04], [55866, 0.06], [70606, 0.08], [Infinity, 0.093]],
  NY: [[8500, 0.04], [11700, 0.045], [13900, 0.0525], [80650, 0.055], [Infinity, 0.06]],
  WA: [[Infinity, 0.0]],
  TX: [[Infinity, 0.0]]
};

/**
 * Computes 4-month co-op take-home pay, taxes, housing cost, and net CAD savings.
 */
function calculateOffer(input) {
  const cityInfo = CITY_DEFAULTS[input.city] || CITY_DEFAULTS['Toronto, ON'];
  const currency = input.currency || cityInfo.currency;
  const country = input.country || cityInfo.country;
  const region = input.region || cityInfo.region;

  const hourly = Number(input.hourlyRate || 0);
  const hoursPerWeek = Number(input.hoursPerWeek || HOURS_PER_WEEK);
  const weeks = Number(input.weeks || WEEKS_PER_TERM);
  const housingStipendMonthly = Number(input.housingStipendMonthly || 0);
  const signingOrReloc = Number(input.relocationBonus || 0);
  const rentMonthly = input.rentMonthly !== undefined && input.rentMonthly !== null
    ? Number(input.rentMonthly)
    : cityInfo.rentMonthly;
  const livingMonthly = Number(input.livingMonthly || 550);
  const fx = Number(input.usdToCad || USD_TO_CAD);

  const grossWage = hourly * hoursPerWeek * weeks;
  const totalStipend = housingStipendMonthly * MONTHS_PER_TERM + signingOrReloc;
  const totalGrossLocal = grossWage + totalStipend;

  // Estimate effective tax on a single 4-month term (students typically work 1-2 terms/yr).
  // Use conservative 2-term annualization for marginal accuracy, then take 1/2 for the term.
  const annualEquivalent = totalGrossLocal * 2;
  let incomeTax = 0;
  let payrollTax = 0;

  if (country === 'CA') {
    const basicPersonal = 16129;
    const fedTaxable = Math.max(0, annualEquivalent - basicPersonal);
    const provTaxable = Math.max(0, annualEquivalent - 12747);
    const provBrackets = CA_PROV[region] || CA_PROV.ON;
    incomeTax = (progressiveTax(fedTaxable, CA_FED) + progressiveTax(provTaxable, provBrackets)) / 2;
    // CPP (~5.95% above $3,500 exemption) + EI (~1.64%)
    const cpp = Math.max(0, Math.min(totalGrossLocal, 23766) - 1166) * 0.0595;
    const ei = Math.min(totalGrossLocal, 21900) * 0.0164;
    payrollTax = cpp + ei;
  } else {
    // US J-1 nonresident alien: exempt from FICA (Social Security + Medicare) for first 5 calendar years!
    const stateBrackets = US_STATE[region] || US_STATE.WA;
    incomeTax = (progressiveTax(annualEquivalent, US_FED_NR) + progressiveTax(annualEquivalent, stateBrackets)) / 2;
    payrollTax = 0; // J-1 FICA exemption
  }

  const totalTaxLocal = Math.round(incomeTax + payrollTax);
  const afterTaxLocal = Math.round(totalGrossLocal - totalTaxLocal);
  const totalHousingLocal = Math.round(rentMonthly * MONTHS_PER_TERM);
  const totalLivingLocal = Math.round((livingMonthly + cityInfo.transitMonthly) * MONTHS_PER_TERM);
  const netSavingsLocal = Math.round(afterTaxLocal - totalHousingLocal - totalLivingLocal);

  const toCad = currency === 'USD' ? fx : 1;
  const netSavingsCad = Math.round(netSavingsLocal * toCad);
  const afterTaxCad = Math.round(afterTaxLocal * toCad);
  const effectiveNetHourlyCad = Number((netSavingsCad / (hoursPerWeek * weeks)).toFixed(2));
  const effectiveTaxRatePct = totalGrossLocal > 0
    ? Number(((totalTaxLocal / totalGrossLocal) * 100).toFixed(1))
    : 0;

  return {
    company: input.company || 'Offer',
    city: input.city || 'Toronto, ON',
    country,
    region,
    currency,
    hourlyRate: hourly,
    grossLocal: Math.round(totalGrossLocal),
    taxLocal: totalTaxLocal,
    effectiveTaxRatePct,
    afterTaxLocal,
    afterTaxCad,
    housingLocal: totalHousingLocal,
    livingLocal: totalLivingLocal,
    netSavingsLocal,
    netSavingsCad,
    effectiveNetHourlyCad,
    j1FicaExempt: country === 'US'
  };
}

function compareOffers(offers) {
  return offers
    .map(calculateOffer)
    .sort((a, b) => b.netSavingsCad - a.netSavingsCad)
    .map((item, idx) => ({ rank: idx + 1, ...item }));
}

module.exports = {
  USD_TO_CAD,
  CITY_DEFAULTS,
  calculateOffer,
  compareOffers
};
