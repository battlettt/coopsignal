/* CoopSignal MV3 content script for WaterlooWorks job postings */
(function () {
  const DEFAULT_API = 'http://127.0.0.1:3410';

  function extractCompanyName() {
    // WaterlooWorks posting headers typically include an Organization row or heading
    const selectors = [
      '[data-coopsignal-org]',
      'td.orgName',
      '.posting-header h2',
      '#postingDiv table tr'
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (!el) continue;
      if (sel.endsWith('tr')) {
        const rows = document.querySelectorAll('#postingDiv table tr');
        for (const r of rows) {
          const th = r.querySelector('td:first-child, th:first-child');
          const td = r.querySelector('td:nth-child(2)');
          if (th && td && /organization|company/i.test(th.textContent)) {
            return td.textContent.trim();
          }
        }
      } else {
        const txt = el.textContent.trim();
        if (txt) return txt;
      }
    }
    return '';
  }

  function renderPanel(company, data) {
    const existing = document.getElementById('coopsignal-overlay');
    if (existing) existing.remove();

    const box = document.createElement('aside');
    box.id = 'coopsignal-overlay';
    box.className = 'cs-box';

    if (!data || data.error) {
      box.innerHTML = `<div class="cs-head"><strong>CoopSignal</strong><span>No cohort yet</span></div>
        <p class="cs-note">No verified submissions found for <b>${company}</b> yet. Submit anonymously after your term to unlock k-anonymous stats.</p>`;
    } else if (!data.kAnonymous) {
      box.innerHTML = `<div class="cs-head"><strong>CoopSignal</strong><span>k-anonymity guard</span></div>
        <p class="cs-note"><b>${data.company}</b> has ${data.submissions} submission(s). Needs ${data.kMinRequired} to reveal salary medians.</p>`;
    } else {
      const sigs = Object.entries(data.signals || {}).map(([k, v]) => `<span>${k}: ${v}</span>`).join('');
      box.innerHTML = `
        <div class="cs-head"><strong>CoopSignal</strong><span>${data.submissions} reports</span></div>
        <div class="cs-name">${data.company}</div>
        <div class="cs-grid">
          <div><b>${data.currency} $${data.medianHourly}/hr</b><span>median hourly</span></div>
          <div><b>CAD $${Number(data.medianNetSavingsCad).toLocaleString()}</b><span>est. 4-mo net savings</span></div>
        </div>
        <div class="cs-sigs">${sigs}</div>`;
    }
    document.body.appendChild(box);
  }

  async function init() {
    const company = extractCompanyName();
    if (!company) return;
    const slug = company.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    try {
      const res = await fetch(`${DEFAULT_API}/api/companies/${encodeURIComponent(slug)}`);
      const data = await res.json();
      renderPanel(company, res.ok ? data : null);
    } catch {
      // Fail silently when local API is not running
    }
  }

  init();
})();
