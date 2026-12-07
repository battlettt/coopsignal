# CoopSignal (V1)

**Privacy-preserving, `@uwaterloo.ca`-verified co-op compensation, cross-border tax-adjusted take-home, and live hiring-cycle intelligence platform + WaterlooWorks Chrome MV3 overlay.**

Zero external npm dependencies: runs natively on Node.js (`node:http`, `node:sqlite`, `node:crypto`, `node:test`).

## What V1 Ships
1. **Privacy-Preserving `@uwaterloo.ca` Auth (`src/db.js`)**: Enforces `@uwaterloo.ca` domain OTP verification, discards raw emails immediately after issuing a signed HMAC anonymous token, and never links emails to salary or signal rows.
2. **k-Anonymity Cohort Protection (`k >= 3`)**: Company salary medians and percentiles stay hidden until at least 3 distinct anonymous students submit, plus rate-outlier guards (`$15-$180/hr`) and per-term deduplication.
3. **Cross-Border Tax & Net-Savings Engine (`src/tax.js`)**: Compares Canadian (ON, BC, QC, AB with CPP/EI) and US (CA, NY, WA, TX with J-1 nonresident FICA exemption) co-op offers on a 16-week net CAD savings basis after tax, rent, transit, and stipends.
4. **Interactive Web App (`public/index.html`)**: Explore k-anonymous cohorts, rank competing offers by real net savings, and run the `@uwaterloo.ca` verification and submission flow.
5. **WaterlooWorks Chrome MV3 Extension (`extension/`)**: Overlays historical median pay, estimated 4-month net CAD savings, and live hiring-cycle counts directly on WaterlooWorks job postings.

## Quick Start

```bash
# Run the test suite
npm test

# Start the local web app + API on http://127.0.0.1:3410
npm start
```

Load `extension/` via `chrome://extensions` (Developer Mode -> Load unpacked) to enable the WaterlooWorks overlay.
