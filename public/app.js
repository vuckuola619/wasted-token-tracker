'use strict';

// ─── XSS Protection ─────────────────────────────────────────────────────────────
/** HTML-escape user-controlled strings to prevent stored XSS via innerHTML. */
function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/** Validate link targets — only allow https: protocol to prevent javascript: URIs. */
function safeHref(url) {
  if (!url || typeof url !== 'string') return '';
  try { return new URL(url).protocol === 'https:' ? url : ''; }
  catch { return ''; }
}

// ─── Auth ────────────────────────────────────────────────────────────────────────
const AUTH_REQUIRED = document.querySelector('meta[name="ag-auth-required"]')?.content === 'true';
const AUTH_TOKEN = AUTH_REQUIRED
  ? (window.prompt('Enter your dashboard token from ~/.wasted-token-tracker/auth-secret') || '').trim()
  : '';
const AUTH_HEADERS = AUTH_TOKEN ? { 'Authorization': 'Bearer ' + AUTH_TOKEN } : {};

// ─── State ──────────────────────────────────────────────────────────────────────
let currentPeriod = 'today';
let currentProvider = 'all';
let currentCurrency = 'USD';
let summaryData = null;
let providersData = null;
let tipsData = null;
let wrappedData = null;
let budgetData = null;
let trendsData = null;
let currencyData = null;
let trendGranularity = 'daily';
let billingWin = null;
let renderId = 0;
let chartTimer = null;

// Single global resize handler — prevents listener leak on re-renders
window.addEventListener('resize', () => {
  clearTimeout(window._chartResizeTimer);
  window._chartResizeTimer = setTimeout(() => {
    if (trendChart) try { trendChart.resize(); } catch {}
    if (heatmapChart) try { heatmapChart.resize(); } catch {}
    if (skylineChart) try { skylineChart.resize(); } catch {}
  }, 100);
});

const FILL = ['fill-a','fill-b','fill-c','fill-d','fill-e','fill-f','fill-g','fill-h'];
const TK_COLORS = ['hsl(217 91% 60%)','hsl(258 90% 66%)','hsl(189 94% 43%)','hsl(38 92% 50%)','hsl(330 81% 60%)'];

// ─── Icons (Lucide inline SVGs — 16×16) ─────────────────────────────────────────
const I = {
  dollar:   '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>',
  coins:    '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18"/><path d="M7 6h1v4"/><path d="m16.71 13.88.7.71-2.82 2.82"/></svg>',
  zap:      '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/></svg>',
  monitor:  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',
  brain:    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z"/><path d="M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4"/></svg>',
  plug:     '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a6 6 0 0 1-6 6 6 6 0 0 1-6-6V8Z"/></svg>',
  chart:    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M7 16l4-8 4 4 4-10"/></svg>',
  wrench:   '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
  folder:   '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>',
  lightbulb:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/></svg>',
  warn:     '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
  extLink:  '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>',
  search:   '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>',
  alertBig: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
  trendDown:'<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 17 13.5 8.5 8.5 13.5 2 7"/><polyline points="16 17 22 17 22 11"/></svg>',
  trendUp:  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>',
  shield:   '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/></svg>',
};

// ─── Formatting ─────────────────────────────────────────────────────────────────
function fmtCost(usdVal) {
  const v = usdVal || 0;
  if (currencyData && currentCurrency !== 'USD') {
    const c = currencyData.currencies.find(x => x.code === currentCurrency);
    if (c) {
      const local = v * c.rate;
      return c.symbol + local.toLocaleString(c.locale, { minimumFractionDigits: c.decimals, maximumFractionDigits: c.decimals });
    }
  }
  if (!v) return '$0.00';
  if (v < 0.01) return '$' + v.toFixed(4);
  if (v < 1) return '$' + v.toFixed(3);
  return '$' + v.toFixed(2);
}
function fmtTok(n) { if (!n) return '0'; if (n < 1e3) return n.toString(); if (n < 1e6) return (n / 1e3).toFixed(1) + 'K'; if (n < 1e9) return (n / 1e6).toFixed(2) + 'M'; return (n / 1e9).toFixed(2) + 'B'; }
function fmtNum(n) { return (n || 0).toLocaleString(); }

// ─── API ────────────────────────────────────────────────────────────────────────
async function fetchJSON(url) { const r = await fetch(url, { headers: AUTH_HEADERS }); if (!r.ok) throw new Error('API request failed: ' + r.status); return r.json(); }

async function loadProviders() {
  providersData = await fetchJSON('/api/providers');
  const s = document.getElementById('providerFilter');
  s.innerHTML = '<option value="all">All Providers</option>';
  for (const p of providersData.all) {
    const a = providersData.active.find(x => x.name === p.name);
    const o = document.createElement('option');
    o.value = p.name; o.textContent = a ? `${p.displayName} (${a.sessionCount})` : p.displayName;
    if (!a) o.disabled = true; s.appendChild(o);
  }
}

async function loadCurrencies() {
  try {
    currencyData = await fetchJSON('/api/currency');
    currentCurrency = currencyData.current || 'USD';
    const sel = document.getElementById('currencySelect');
    sel.innerHTML = '';
    for (const c of currencyData.currencies) {
      const o = document.createElement('option');
      o.value = c.code;
      o.textContent = c.code;
      o.selected = c.selected;
      sel.appendChild(o);
    }
  } catch { /* use defaults */ }
}

async function loadSummary() {
  const [summary] = await Promise.all([
    fetchJSON(`/api/summary?period=${currentPeriod}&provider=${currentProvider}`),
    loadTrends(),
    loadBudget(),
    fetchJSON('/api/billing-window').then(d => { billingWin = d; }).catch(() => {}),
  ]);
  summaryData = summary;
  render();
}

async function loadBudget() {
  try { budgetData = await fetchJSON('/api/budget'); } catch { budgetData = null; }
}

async function loadTrends() {
  try {
    trendsData = await fetchJSON(`/api/trends?period=${currentPeriod}&provider=${currentProvider}&granularity=${trendGranularity}`);
  } catch { trendsData = null; }
}

// ─── Budget Alert Banners ───────────────────────────────────────────────────────
function renderBudgetAlerts() {
  if (!budgetData?.alerts?.length) return '';
  return budgetData.alerts
    .filter(a => a.percent >= 80)
    .slice(0, 3)
    .map(a => {
      const emoji = a.level === 'critical' || a.level === 'emergency' ? I.warn : I.shield;
      return `<div class="budget-banner level-${esc(a.level)}">
        ${emoji}
        <div class="budget-banner-text">
          ${esc(a.label)}
          <div class="budget-banner-sub">${esc(a.period)}: ${fmtCost(a.spent)} / ${fmtCost(a.budget)} (${a.percent}%)</div>
        </div>
      </div>`;
    })
    .join('');
}

// ─── Budget Card ────────────────────────────────────────────────────────────────
function renderBudgetCard() {
  if (!budgetData?.spending) return '';

  const periods = ['daily', 'weekly', 'monthly'];
  const rows = periods.map(period => {
    const s = budgetData.spending[period];
    if (!s || !s.budget) {
      return `<div class="no-budget">${esc(period)} — no budget set</div>`;
    }
    const pct = s.budget > 0 ? Math.round((s.spent / s.budget) * 100) : 0;
    const level = pct >= 100 ? 'critical' : pct >= 80 ? 'warning' : 'safe';
    return `<div class="budget-row">
      <div class="budget-period">${esc(period)}</div>
      <div class="budget-track"><div class="budget-fill ${level}" style="width:${Math.min(pct, 100)}%"></div></div>
      <div class="budget-vals">${fmtCost(s.spent)} / ${fmtCost(s.budget)} <span class="budget-pct ${level}">${pct}%</span></div>
    </div>`;
  }).join('');

  return `<div class="card">
    <div class="card-hd"><h3>${I.shield} Budget</h3></div>
    ${rows}
  </div>`;
}

// ─── Render ─────────────────────────────────────────────────────────────────────
function render() {
  const app = document.getElementById('app');
  if (!summaryData) return;
  const d = summaryData;

  if (d.totalApiCalls === 0 && d.projectCount === 0) {
    app.innerHTML = `<div class="empty-state">${I.search}<div class="empty-title">No usage data for this period</div><div class="empty-desc">No AI coding sessions found for "${esc(d.period)}". Try selecting a longer time range.</div></div>`;
    return;
  }

  const totalTok = d.totalInputTokens + d.totalOutputTokens + d.totalCacheReadTokens + d.totalCacheWriteTokens + d.totalReasoningTokens;

  const widgetsData = {
    metrics: `<div class="grid-4" style="position:relative;">
      <div class="card-drag-handle" title="Drag to reorder">${I.wrench}</div>
      <div class="card">
        <div class="metric-label">${I.dollar} Estimated API Cost</div>
        <div class="metric-value">${fmtCost(d.totalCostUSD)}</div>
        <div class="metric-sub">${esc(d.period)}${d.totalCostLocal ? ' · ' + esc(d.totalCostLocal.formatted) : ''}</div>
        <div class="metric-sub">Exact pricing match: ${d.diagnostics?.pricing?.exactMatchCoverage == null ? '—' : (100 * d.diagnostics.pricing.exactMatchCoverage).toFixed(1) + '% of calls'}${d.diagnostics?.pricing?.unmatchedCalls ? ' · ' + fmtNum(d.diagnostics.pricing.unmatchedCalls) + ' unmatched' : ''}</div>
      </div>
      <div class="card">
        <div class="metric-label">${I.coins} Total Tokens</div>
        <div class="metric-value">${fmtTok(totalTok)}</div>
        <div class="metric-sub">${fmtTok(d.totalInputTokens)} in · ${fmtTok(d.totalOutputTokens)} out · ${fmtTok(d.totalCacheReadTokens + d.totalCacheWriteTokens)} cache${d.totalReasoningTokens > 0 ? ' · ' + fmtTok(d.totalReasoningTokens) + ' reasoning' : ''}</div>
      </div>
      <div class="card">
        <div class="metric-label" style="color: hsl(var(--magenta, 290 80% 60%))">${I.zap} Tokscale Rank</div>
        <div class="metric-value" style="font-size: 18px; display:flex; align-items:center; height: 28px; color: hsl(var(--magenta, 290 80% 60%))">${esc(wrappedData?.rank || 'Unknown')}</div>
        <div class="metric-sub">Lifetime Leaderboard Standing</div>
      </div>
      <div class="card">
        <div class="metric-label">${I.zap} API Calls</div>
        <div class="metric-value">${fmtNum(d.totalApiCalls)}</div>
        <div class="metric-sub">across ${d.projectCount} project${d.projectCount !== 1 ? 's' : ''} · ${d.efficiency?.averageEstimatedCostPerCallUSD == null ? '—' : fmtCost(d.efficiency.averageEstimatedCostPerCallUSD) + ' / call'}</div>
      </div>
      <div class="card">
        <div class="metric-label">${I.zap} Claude Window</div>
        <div class="metric-value" style="font-size:20px">${esc(billingWin?.resetInFormatted || 'No data')}</div>
        <div class="metric-sub">${billingWin?.isActive ? `${fmtTok(billingWin.tokensUsed)} tok · ${fmtCost(billingWin.costUSD)}` : 'Window inactive'}</div>
        <div class="metric-sub">Claude cached input share: ${d.efficiency?.claudeCache?.readShare == null ? '—' : (100 * d.efficiency.claudeCache.readShare).toFixed(1) + '%'}</div>
      </div>
      <div class="card">
        <div class="metric-label">${I.monitor} Active IDEs</div>
        <div class="metric-value">${d.providers?.length || 0}</div>
        <div class="metric-sub">${d.providers?.map(p => esc(p.displayName)).join(', ') || 'None'}</div>
      </div>
    </div>`,

    trends: `<div class="grid-2" style="position:relative;">
      <div class="card-drag-handle" title="Drag to reorder">${I.wrench}</div>
      <div class="card">
        <div class="card-hd">
          <h3>${I.trendUp} Cost Trend</h3>
          <div class="trend-toggle">
            <button class="trend-toggle-btn ${trendGranularity === 'daily' ? 'active' : ''}" data-gran="daily">Daily</button>
            <button class="trend-toggle-btn ${trendGranularity === 'weekly' ? 'active' : ''}" data-gran="weekly">Weekly</button>
          </div>
        </div>
        <div id="trendChart" class="trend-chart"></div>
      </div>
      ${renderBudgetCard()}
    </div>`,

    models: `<div class="grid-2" style="position:relative;">
      <div class="card-drag-handle" title="Drag to reorder">${I.wrench}</div>
      <div class="card">
        <div class="card-hd"><h3>${I.brain} Model Breakdown</h3></div>
        ${d.models?.length > 0 ? d.models.map((m, i) => {
          const pct = d.totalCostUSD > 0 ? (m.costUSD / d.totalCostUSD * 100) : 0;
          return `<div class="bar-row"><div class="bar-name">${esc(m.name)}</div><div class="bar-track"><div class="bar-fill ${FILL[i % FILL.length]}" style="width:${Math.max(pct, 2)}%"></div></div><div class="bar-val">${fmtCost(m.costUSD)}</div></div>`;
        }).join('') : '<div class="empty-desc muted">No model data</div>'}
      </div>
      <div class="card">
        <div class="card-hd"><h3>${I.plug} Provider Breakdown</h3></div>
        ${d.providers?.length > 0 ? d.providers.map((p, i) => {
          const pct = d.totalCostUSD > 0 ? (p.costUSD / d.totalCostUSD * 100) : 0;
          return `<div class="bar-row"><div class="bar-name">${esc(p.displayName)}</div><div class="bar-track"><div class="bar-fill ${FILL[i % FILL.length]}" style="width:${Math.max(pct, 2)}%"></div></div><div class="bar-val">${fmtCost(p.costUSD)}</div></div>`;
        }).join('') : '<div class="empty-desc muted">No provider data</div>'}
      </div>
    </div>`,

    heatmap: `<div class="grid-2" style="position:relative;">
      <div class="card-drag-handle" title="Drag to reorder">${I.wrench}</div>
      <div class="card">
        <div class="card-hd"><h3>${I.chart} Token Heatmap (2D)</h3></div>
        <div id="heatmap2d" style="height:180px;width:100%"></div>
      </div>
      <div class="card">
        <div class="card-hd"><h3>${I.chart} Token Skyline (3D)</h3></div>
        <div id="graph3d" style="height:250px;width:100%"></div>
      </div>
    </div>`,

    tokens: `<div class="grid-2" style="position:relative;">
      <div class="card-drag-handle" title="Drag to reorder">${I.wrench}</div>
      <div class="card">
        <div class="card-hd"><h3>${I.chart} Token Breakdown</h3></div>
        ${[['Input Tokens', d.totalInputTokens, 0], ['Output Tokens', d.totalOutputTokens, 1], ['Cache Read', d.totalCacheReadTokens, 2], ['Cache Write', d.totalCacheWriteTokens, 3], ['Reasoning', d.totalReasoningTokens, 4]].map(([name, val, ci]) => `
        <div class="tk-row"><div class="tk-left"><div class="tk-dot" style="background:${TK_COLORS[ci]}"></div>${esc(name)}</div><div class="tk-val">${fmtTok(val)}</div></div>`).join('')}
      </div>
      <div class="card">
        <div class="card-hd"><h3>${I.wrench} Tool Usage</h3></div>
        ${d.tools?.length > 0 ? d.tools.slice(0, 10).map((t, i) => {
          const pct = d.tools[0].calls > 0 ? (t.calls / d.tools[0].calls * 100) : 0;
          return `<div class="bar-row"><div class="bar-name">${esc(t.name)}</div><div class="bar-track"><div class="bar-fill ${FILL[i % FILL.length]}" style="width:${Math.max(pct, 2)}%"></div></div><div class="bar-val">${fmtNum(t.calls)}</div></div>`;
        }).join('') : '<div class="empty-desc muted">No tool data</div>'}
      </div>
    </div>`,

    projects: `<div class="card" style="margin-bottom:24px; position:relative;">
      <div class="card-drag-handle" title="Drag to reorder">${I.wrench}</div>
      <div class="card-hd"><h3>${I.folder} Projects</h3></div>
      ${d.projects?.length > 0 ? `
      <div class="tbl-wrap">
        <table class="tbl">
          <thead><tr><th>Project</th><th>IDE</th><th>Cost</th><th>API Calls</th><th>Input</th><th>Output</th></tr></thead>
          <tbody>${d.projects.slice(0, 20).map(p => `
            <tr>
              <td style="font-weight:600">${esc(p.project)}</td>
              <td><span class="badge">${esc(p.providerDisplayName)}</span></td>
              <td class="mono">${fmtCost(p.costUSD)}</td>
              <td class="mono">${fmtNum(p.apiCalls)}</td>
              <td class="mono">${fmtTok(p.inputTokens)}</td>
              <td class="mono">${fmtTok(p.outputTokens)}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>` : '<div class="empty-desc muted">No projects</div>'}
    </div>`,

    advisor: tipsData?.tips?.length > 0 ? `<div class="card" style="margin-bottom:24px; position:relative;">
      <div class="card-drag-handle" title="Drag to reorder">${I.wrench}</div>
      <div class="card-hd"><h3>${I.lightbulb} Token Saving Advisor</h3></div>
      ${tipsData.tips.map(tip => {
        const href = safeHref(tip.link);
        return `
      <div class="tip sev-${esc(tip.severity)}">
        <div class="tip-icon">${tip.severity === 'high' ? I.warn : tip.severity === 'medium' ? I.lightbulb : I.chart}</div>
        <div class="tip-body">
          <div class="tip-title">${esc(tip.title)}</div>
          <div class="tip-desc">${esc(tip.description)}</div>
          <div class="tip-meta">
            ${tip.savings ? `<span class="tip-pill">${I.trendDown} ${esc(tip.savings)}</span>` : ''}
            ${href ? `<a class="tip-link" href="${esc(href)}" target="_blank" rel="noopener">${I.extLink} Learn more</a>` : ''}
          </div>
        </div>
      </div>`; }).join('')}
    </div>` : ''
  };

  const defaultOrder = ['metrics', 'trends', 'models', 'heatmap', 'tokens', 'projects', 'advisor'];
  const savedOrderRaw = localStorage.getItem('ag-widget-order');
  const savedOrder = savedOrderRaw ? savedOrderRaw.split('|') : defaultOrder;
  const activeOrder = [...new Set([...savedOrder, ...defaultOrder])].filter(k => widgetsData[k]);

  app.innerHTML = `
    <!-- Budget Alerts -->
    ${renderBudgetAlerts()}
    <div id="dashboardWidgets">
      ${activeOrder.map(k => `<div class="widget" data-id="${k}">${widgetsData[k]}</div>`).join('')}
    </div>
    <footer class="footer">
      Wasted Token Tracker v1.3.0 ·
      <a href="https://github.com/vuckuola619/wasted-token-tracker" target="_blank" rel="noopener">GitHub</a> ·
      <a href="#" id="footerExport">Export CSV</a> ·
      Currency: ${esc(currentCurrency)}
    </footer>
  `;

  // Bind footer export link
  const footerLink = document.getElementById('footerExport');
  if (footerLink) {
    footerLink.addEventListener('click', (e) => { e.preventDefault(); doExport(); });
  }

  // Bind trend granularity toggles
  document.querySelectorAll('.trend-toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      trendGranularity = btn.dataset.gran;
      loadTrends().then(() => renderTrendChart());
    });
  });

  // Initialize repository-owned pointer sorting.
  const widgetContainer = document.getElementById('dashboardWidgets');
  if (widgetContainer) initializeWidgetSorting(widgetContainer);

  if (chartTimer) clearTimeout(chartTimer);
  chartTimer = setTimeout(() => {
    try { renderCharts(d.timeseries); } catch (e) { /* chart render error */ }
    try { renderTrendChart(); } catch (e) { /* trend chart error */ }
  }, 250);
}

function initializeWidgetSorting(container) {
  let dragged = null;
  let activePointer = null;

  function finishDrag(handle) {
    if (!dragged) return;
    const pointerId = activePointer;
    dragged.classList.remove('sortable-ghost');
    dragged.removeAttribute('aria-grabbed');
    const order = [...container.children].map(widget => widget.dataset.id);
    localStorage.setItem('ag-widget-order', order.join('|'));
    dragged = null;
    activePointer = null;
    if (pointerId !== null && handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture(pointerId);
  }

  for (const widget of container.querySelectorAll('.widget')) {
    const handle = widget.querySelector('.card-drag-handle');
    if (!handle) continue;

    handle.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      dragged = widget;
      activePointer = event.pointerId;
      widget.classList.add('sortable-ghost');
      widget.setAttribute('aria-grabbed', 'true');
      handle.setPointerCapture?.(event.pointerId);
      event.preventDefault();
    });

    handle.addEventListener('pointermove', event => {
      if (!dragged || event.pointerId !== activePointer) return;
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('.widget');
      if (!target || target === dragged || target.parentElement !== container) return;
      const bounds = target.getBoundingClientRect();
      const before = event.clientY < bounds.top + bounds.height / 2;
      container.insertBefore(dragged, before ? target : target.nextSibling);
    });

    handle.addEventListener('pointerup', () => finishDrag(handle));
    handle.addEventListener('pointercancel', () => finishDrag(handle));
  }
}

// ─── Cost Trend Chart ───────────────────────────────────────────────────────────
let trendChart = null;
const SVG_NS = 'http://www.w3.org/2000/svg';

function svgElement(name, attributes = {}, text = '') {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  if (text) element.textContent = text;
  return element;
}

function createSvgChart(dom, width, height) {
  const svg = svgElement('svg', {
    viewBox: `0 0 ${width} ${height}`,
    width: '100%',
    height: '100%',
    role: 'img',
  });
  dom.replaceChildren(svg);
  return {
    svg,
    resize() {}, // The SVG viewBox scales with its container.
    dispose() { if (svg.parentNode === dom) dom.replaceChildren(); },
  };
}

function appendTitle(element, text) {
  element.appendChild(svgElement('title', {}, text));
  return element;
}

function parseDashboardDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(date.getTime()) ? null : date;
}

function calendarPosition(date) {
  const start = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const dayOfYear = Math.floor((date - start) / 86400000);
  return { week: Math.floor((dayOfYear + start.getUTCDay()) / 7), day: date.getUTCDay() };
}

async function renderTrendChart() {
  const dom = document.getElementById('trendChart');
  if (!dom) return;

  // Self-load trends data if not available
  if (!trendsData?.timeseries?.length) {
    try {
      trendsData = await fetchJSON(`/api/trends?period=${currentPeriod}&provider=${currentProvider}&granularity=${trendGranularity}`);
    } catch { return; }
  }
  if (!trendsData?.timeseries?.length) return;

  // Guard: ensure DOM is still attached (not replaced by another render)
  if (!document.body.contains(dom)) return;

  if (trendChart) { try { trendChart.dispose(); } catch(e) { /* stale ref */ } }

  const ts = trendsData.timeseries;
  const dates = ts.map(t => t.date);
  const costs = ts.map(t => Math.round(t.cost * 100) / 100);
  const cumulative = ts.map(t => Math.round(t.cumulativeCost * 100) / 100);
  const width = 800, height = 220, left = 48, right = 16, top = 28, bottom = 28;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const maxCost = Math.max(...costs, 0.01);
  const maxCumulative = Math.max(...cumulative, 0.01);
  trendChart = createSvgChart(dom, width, height);
  const { svg } = trendChart;
  svg.setAttribute('aria-label', 'Daily and cumulative cost trend');

  for (let step = 0; step <= 4; step++) {
    const y = top + (plotHeight * step / 4);
    svg.appendChild(svgElement('line', { x1: left, y1: y, x2: width - right, y2: y, stroke: '#27272a' }));
    const value = maxCost * (1 - step / 4);
    svg.appendChild(svgElement('text', { x: left - 6, y: y + 4, fill: '#71717a', 'font-size': 10, 'text-anchor': 'end' }, `$${value.toFixed(value < 1 ? 2 : 0)}`));
  }

  const slot = plotWidth / costs.length;
  const barWidth = Math.min(24, Math.max(2, slot * 0.65));
  costs.forEach((cost, index) => {
    const barHeight = cost / maxCost * plotHeight;
    const x = left + index * slot + (slot - barWidth) / 2;
    const bar = svgElement('rect', { x, y: top + plotHeight - barHeight, width: barWidth, height: barHeight, rx: 2, fill: '#3b82f6' });
    svg.appendChild(appendTitle(bar, `${dates[index]}: $${cost.toFixed(2)}`));
  });

  const linePoints = cumulative.map((value, index) => {
    const x = left + index * slot + slot / 2;
    const y = top + plotHeight - value / maxCumulative * plotHeight;
    return `${x},${y}`;
  }).join(' ');
  svg.appendChild(svgElement('polyline', { points: linePoints, fill: 'none', stroke: '#10b981', 'stroke-width': 2 }));

  const labelStep = Math.max(1, Math.ceil(dates.length / 8));
  dates.forEach((date, index) => {
    if (index % labelStep !== 0 && index !== dates.length - 1) return;
    svg.appendChild(svgElement('text', { x: left + index * slot + slot / 2, y: height - 8, fill: '#71717a', 'font-size': 10, 'text-anchor': 'middle' }, String(date).slice(5)));
  });
  svg.appendChild(svgElement('circle', { cx: width - 178, cy: 10, r: 4, fill: '#3b82f6' }));
  svg.appendChild(svgElement('text', { x: width - 168, y: 14, fill: '#a1a1aa', 'font-size': 11 }, 'Daily Cost'));
  svg.appendChild(svgElement('circle', { cx: width - 82, cy: 10, r: 4, fill: '#10b981' }));
  svg.appendChild(svgElement('text', { x: width - 72, y: 14, fill: '#a1a1aa', 'font-size': 11 }, 'Cumulative'));
}

// ─── Heatmap / 3D Charts ────────────────────────────────────────────────────────
let heatmapChart = null;
let skylineChart = null;

function renderCharts(ts) {
  if (!ts || ts.length === 0) return;
  const dom2d = document.getElementById('heatmap2d');
  const dom3d = document.getElementById('graph3d');
  if (!dom2d || !dom3d) return;

  if (heatmapChart) heatmapChart.dispose();
  if (skylineChart) skylineChart.dispose();

  const points = ts.map(([date, value]) => ({ label: date, date: parseDashboardDate(date), value: Number(value) || 0 })).filter(point => point.date);
  if (!points.length) return;
  const maxVal = Math.max(...points.map(point => point.value), 1);
  const year = points[points.length - 1].date.getUTCFullYear();
  const values = new Map(points.filter(point => point.date.getUTCFullYear() === year).map(point => [point.label, point.value]));

  heatmapChart = createSvgChart(dom2d, 800, 180);
  heatmapChart.svg.setAttribute('aria-label', `Daily token heatmap for ${year}`);
  const heatSvg = heatmapChart.svg;
  const cell = 11, gap = 2, heatLeft = 42, heatTop = 25;
  const start = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year + 1, 0, 1));
  for (let date = new Date(start); date < end; date.setUTCDate(date.getUTCDate() + 1)) {
    const label = date.toISOString().slice(0, 10);
    const value = values.get(label) || 0;
    const { week, day } = calendarPosition(date);
    const intensity = value / maxVal;
    const fill = value ? `hsl(160 70% ${Math.round(18 + intensity * 34)}%)` : '#27272a';
    const rect = svgElement('rect', { x: heatLeft + week * (cell + gap), y: heatTop + day * (cell + gap), width: cell, height: cell, rx: 2, fill });
    heatSvg.appendChild(appendTitle(rect, `${label}: ${fmtTok(value)} tokens`));
    if (date.getUTCDate() === 1) {
      heatSvg.appendChild(svgElement('text', { x: heatLeft + week * (cell + gap), y: 14, fill: '#a1a1aa', 'font-size': 10 }, date.toLocaleString('en', { month: 'short', timeZone: 'UTC' })));
    }
  }
  [['Mon', 1], ['Wed', 3], ['Fri', 5]].forEach(([label, day]) => {
    heatSvg.appendChild(svgElement('text', { x: heatLeft - 8, y: heatTop + Number(day) * (cell + gap) + 9, fill: '#a1a1aa', 'font-size': 10, 'text-anchor': 'end' }, label));
  });

  skylineChart = createSvgChart(dom3d, 800, 250);
  skylineChart.svg.setAttribute('aria-label', `Three-dimensional token skyline for ${year}`);
  const skySvg = skylineChart.svg;
  for (let week = 0; week <= 52; week += 8) {
    skySvg.appendChild(svgElement('text', { x: 45 + week * 13, y: 242, fill: '#71717a', 'font-size': 10, 'text-anchor': 'middle' }, `W${week + 1}`));
  }
  points.filter(point => point.date.getUTCFullYear() === year).forEach(point => {
    const { week, day } = calendarPosition(point.date);
    const x = 40 + week * 13 + day * 2.4;
    const base = 220 - day * 5;
    const barHeight = Math.max(2, point.value / maxVal * 120);
    const y = base - barHeight;
    const lightness = Math.round(28 + point.value / maxVal * 34);
    const group = svgElement('g');
    group.appendChild(svgElement('rect', { x, y, width: 8, height: barHeight, fill: `hsl(270 70% ${lightness}%)` }));
    group.appendChild(svgElement('polygon', { points: `${x},${y} ${x + 4},${y - 3} ${x + 12},${y - 3} ${x + 8},${y}`, fill: `hsl(270 75% ${Math.min(75, lightness + 12)}%)` }));
    group.appendChild(svgElement('polygon', { points: `${x + 8},${y} ${x + 12},${y - 3} ${x + 12},${base - 3} ${x + 8},${base}`, fill: `hsl(270 65% ${Math.max(18, lightness - 10)}%)` }));
    skySvg.appendChild(appendTitle(group, `${point.label}: ${fmtTok(point.value)} tokens`));
  });
}

// ─── Export (fetch + blob for auth-safe download) ────────────────────────────────
async function doExport() {
  try {
    const r = await fetch(`/api/export?period=${currentPeriod}&provider=${currentProvider}&format=csv`, { headers: AUTH_HEADERS });
    if (!r.ok) throw new Error('Export failed');
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wasted-token-tracker-${currentPeriod}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    console.error('Export failed:', err);
  }
}

// ─── Event Listeners ────────────────────────────────────────────────────────────
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
    btn.classList.add('active'); btn.setAttribute('aria-selected', 'true');
    currentPeriod = btn.dataset.period;
    loadSummary();
  });
});
document.getElementById('providerFilter').addEventListener('change', e => {
  currentProvider = e.target.value;
  loadSummary();
});
document.getElementById('currencySelect').addEventListener('change', async e => {
  const currency = e.target.value;
  try {
    await fetch('/api/currency', {
      method: 'PUT',
      headers: { ...AUTH_HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify({ currency }),
    });
    currentCurrency = currency;
    loadSummary();
  } catch { /* silent */ }
});
document.getElementById('exportBtn').addEventListener('click', () => doExport());

// ─── SSE ────────────────────────────────────────────────────────────────────────
let sse = null;
function setLive(on) {
  const el = document.getElementById('liveIndicator'), lb = document.getElementById('liveLabel');
  el.className = on ? 'live-badge on' : 'live-badge'; lb.textContent = on ? 'Live' : 'Offline';
}
function connectSSE() {
  if (sse) try { sse.close(); } catch {}
  try {
    // EventSource cannot set Authorization headers. Never send credentials in URLs.
    if (AUTH_REQUIRED) {
      const indicator = document.getElementById('liveLabel');
      if (indicator) indicator.textContent = 'Polling';
      let refreshing = false;
      setInterval(async () => {
        if (refreshing) return;
        refreshing = true;
        try {
          await Promise.all([loadSummary(), loadBudget(), loadTrends()]);
          renderTrendChart();
        } catch { setLive(false); }
        finally { refreshing = false; }
      }, 30000);
      return;
    }
    sse = new EventSource('/api/events');
    sse.addEventListener('connected', () => setLive(true));
    sse.addEventListener('session-update', () => {
      loadSummary();
      loadBudget();
      loadTrends().then(() => renderTrendChart());
      fetchJSON('/api/tips').then(d => { tipsData = d; }).catch(() => {});
    });
    sse.addEventListener('budget-alert', (e) => {
      try {
        const data = JSON.parse(e.data);
        if (data.alerts?.length) {
          loadBudget().then(() => render());
        }
      } catch { /* ignore */ }
    });
    sse.addEventListener('heartbeat', () => setLive(true));
    sse.addEventListener('shutdown', () => setLive(false));
    sse.onerror = () => { setLive(false); sse.close(); setTimeout(connectSSE, 5000); };
  } catch { setLive(false); setInterval(() => loadSummary(), 60000); }
}

// ─── Theme Toggle ───────────────────────────────────────────────────────────────
function initTheme() {
  const btn = document.getElementById('themeToggleBtn');
  if (!btn) return;
  const sunIcon = document.querySelector('.sun-icon');
  const moonIcon = document.querySelector('.moon-icon');
  
  const savedTheme = localStorage.getItem('ag-theme') || 'dark';
  document.documentElement.className = savedTheme;
  
  const updateIcons = () => {
    const isDark = document.documentElement.classList.contains('dark');
    sunIcon.style.display = isDark ? 'block' : 'none';
    moonIcon.style.display = isDark ? 'none' : 'block';
  };
  updateIcons();

  btn.addEventListener('click', () => {
    const isDark = document.documentElement.classList.contains('dark');
    if (isDark) {
      document.documentElement.className = '';
      localStorage.setItem('ag-theme', 'light');
    } else {
      document.documentElement.className = 'dark';
      localStorage.setItem('ag-theme', 'dark');
    }
    updateIcons();
    // Re-render charts to pick up theme colors
    if (trendChart) try { trendChart.resize(); } catch {}
    if (heatmapChart) try { heatmapChart.resize(); } catch {}
    if (skylineChart) try { skylineChart.resize(); } catch {}
  });
}

// ─── Init ───────────────────────────────────────────────────────────────────────
async function init() {
  initTheme();
  try {
    await loadProviders();
    await loadCurrencies();
    fetchJSON('/api/tips').then(d => { tipsData = d; }).catch(() => {});
    fetchJSON('/api/wrapped').then(d => { wrappedData = d; render(); }).catch(() => {});
    await loadSummary();
    connectSSE();
  } catch {
    document.getElementById('app').innerHTML = `<div class="empty-state">${I.alertBig}<div class="empty-title">Connection Error</div><div class="empty-desc">Could not connect to the server. Make sure it is running on port 3777.</div></div>`;
    setLive(false);
  }
}
window.addEventListener('load', () => {
  init();
  if (!AUTH_REQUIRED) setInterval(() => { if (!sse || sse.readyState === EventSource.CLOSED) loadSummary(); }, 300000);
});
