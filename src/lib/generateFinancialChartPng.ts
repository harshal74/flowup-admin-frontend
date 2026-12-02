/**
 * Generates financial report charts as PNG downloads.
 *
 * Each function creates a fully self-contained off-screen HTML element,
 * renders a chart inside it using SVG, captures it with html2canvas,
 * triggers the download, then removes the element.
 *
 * The chart is ALWAYS light-mode regardless of the app theme.
 * No Recharts dependency — pure SVG for reliability.
 */

// ── Colour palette ─────────────────────────────────────────────
const COLORS = {
  revenue:   '#10B981',
  cogs:      '#F59E0B',
  expenses:  '#6366F1',
  profit:    '#059669',
  loss:      '#EF4444',
  bar:       ['#6366F1','#10B981','#F59E0B','#F97316','#EC4899','#14B8A6','#8B5CF6','#EF4444'],
};

function money(n: number) {
  return `₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

/** Escapes a string for safe insertion into SVG text elements. */
function esc(s: string) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Truncate label to fit within a given character limit. */
function trunc(s: string, max = 14) {
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

/** Create an off-screen div, render SVG inside, capture with html2canvas, download. */
async function captureAndDownload(svgHtml: string, title: string, subtitle: string, filename: string) {
  const html2canvas = (await import('html2canvas')).default;

  const wrapper = document.createElement('div');
  wrapper.style.cssText = `
    position: fixed; left: -9999px; top: -9999px;
    background: #ffffff; padding: 24px; border-radius: 12px;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    width: 640px;
  `;
  wrapper.innerHTML = `
    <div style="margin-bottom:12px;">
      <p style="margin:0;font-size:18px;font-weight:700;color:#111827;">${esc(title)}</p>
      <p style="margin:4px 0 0;font-size:12px;color:#6b7280;">${esc(subtitle)}</p>
    </div>
    ${svgHtml}
    <p style="margin:12px 0 0;font-size:10px;color:#9ca3af;text-align:right;">
      FlowUp · ${new Date().toLocaleDateString('en-IN', { day:'numeric', month:'short', year:'numeric' })}
    </p>
  `;
  document.body.appendChild(wrapper);

  try {
    const canvas = await html2canvas(wrapper, {
      backgroundColor: '#ffffff',
      scale: 2,
      useCORS: true,
      logging: false,
    });
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filename.replace(/[^a-zA-Z0-9\s\-_]/g, '').replace(/\s+/g, '-')}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    document.body.removeChild(wrapper);
  }
}

// ────────────────────────────────────────────────────────────────
// 1. Summary / P&L — grouped bar chart
// ────────────────────────────────────────────────────────────────
export async function downloadSummaryPng(
  summary: { revenue: number; cogs: number; operatingExpenses: number; netProfit: number },
  periodLabel: string
) {
  const W = 592, H = 240, padL = 70, padB = 40, padT = 20, padR = 20;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const items = [
    { label: 'Revenue',   value: summary.revenue,            color: COLORS.revenue  },
    { label: 'Ingr. Cost',value: summary.cogs,               color: COLORS.cogs     },
    { label: 'Expenses',  value: summary.operatingExpenses,  color: COLORS.expenses },
    { label: 'Net Profit',value: summary.netProfit,          color: summary.netProfit >= 0 ? COLORS.profit : COLORS.loss },
  ];

  const maxVal = Math.max(...items.map(i => Math.abs(i.value)), 1);
  const barW   = Math.floor(plotW / items.length * 0.5);
  const gap    = Math.floor(plotW / items.length);

  // Y-axis grid lines
  const yTicks = 4;
  let grid = '';
  for (let i = 0; i <= yTicks; i++) {
    const y = padT + plotH - (i / yTicks) * plotH;
    const val = (i / yTicks) * maxVal;
    grid += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#e5e7eb" stroke-width="1"/>`;
    grid += `<text x="${padL - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="#9ca3af">${money(val)}</text>`;
  }

  // Bars
  let bars = '';
  items.forEach((item, i) => {
    const barH = Math.abs(item.value) / maxVal * plotH;
    const x    = padL + i * gap + (gap - barW) / 2;
    const y    = padT + plotH - barH;
    bars += `<rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="4" fill="${item.color}" opacity="0.9"/>`;
    bars += `<text x="${x + barW / 2}" y="${y - 5}" text-anchor="middle" font-size="10" fill="${item.color}" font-weight="600">${money(item.value)}</text>`;
    bars += `<text x="${x + barW / 2}" y="${H - padB + 14}" text-anchor="middle" font-size="11" fill="#374151">${esc(item.label)}</text>`;
  });

  // Baseline
  const baseY = padT + plotH;
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    ${grid}
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#d1d5db" stroke-width="1"/>
    ${bars}
    <line x1="${padL}" y1="${baseY}" x2="${W - padR}" y2="${baseY}" stroke="#374151" stroke-width="1.5"/>
  </svg>`;

  await captureAndDownload(svg, 'P&L Summary', periodLabel, `Summary-${periodLabel}`);
}

// ────────────────────────────────────────────────────────────────
// 2. Expenses by Category — horizontal bar chart
// ────────────────────────────────────────────────────────────────
export async function downloadExpensesPng(
  expenseByCategory: { category: string; total: number }[],
  periodLabel: string,
  categoryLabels: Record<string, string>
) {
  const data = [...expenseByCategory].sort((a, b) => b.total - a.total).slice(0, 10);
  if (data.length === 0) return;

  const rowH   = 32;
  const padL   = 130, padR = 90, padT = 10, padB = 10;
  const W      = 592;
  const plotW  = W - padL - padR;
  const H      = data.length * rowH + padT + padB;
  const maxVal = Math.max(...data.map(d => d.total), 1);

  let bars = '';
  data.forEach((d, i) => {
    const y      = padT + i * rowH;
    const barLen = (d.total / maxVal) * plotW;
    const color  = COLORS.bar[i % COLORS.bar.length];
    const label  = categoryLabels[d.category] || d.category;
    bars += `<text x="${padL - 8}" y="${y + rowH * 0.65}" text-anchor="end" font-size="11" fill="#374151">${esc(trunc(label, 18))}</text>`;
    bars += `<rect x="${padL}" y="${y + 4}" width="${Math.max(barLen, 2)}" height="${rowH - 10}" rx="3" fill="${color}" opacity="0.85"/>`;
    bars += `<text x="${padL + barLen + 6}" y="${y + rowH * 0.65}" font-size="11" fill="${color}" font-weight="600">${money(d.total)}</text>`;
  });

  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">${bars}</svg>`;
  await captureAndDownload(svg, 'Expenses by Category', periodLabel, `Expenses-${periodLabel}`);
}

// ────────────────────────────────────────────────────────────────
// 3. Sales / Revenue — vertical bar chart
// ────────────────────────────────────────────────────────────────
export async function downloadSalesPng(
  revenue: number,
  cogs: number,
  operatingExpenses: number,
  netProfit: number,
  periodLabel: string
) {
  // For "Sales" we show a revenue breakdown: what came in vs what went out
  const W = 592, H = 220, padL = 70, padB = 50, padT = 20, padR = 20;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const sections = [
    { label: 'Gross Revenue',  value: revenue,                color: COLORS.revenue  },
    { label: 'Ingredient Cost',value: cogs,                   color: COLORS.cogs     },
    { label: 'Op. Expenses',   value: operatingExpenses,      color: COLORS.expenses },
    { label: 'Net Profit',     value: Math.max(netProfit, 0), color: COLORS.profit   },
  ];

  const maxVal = Math.max(...sections.map(s => s.value), 1);
  const barW   = Math.floor(plotW / sections.length * 0.55);
  const gap    = Math.floor(plotW / sections.length);

  const yTicks = 4;
  let grid = '';
  for (let i = 0; i <= yTicks; i++) {
    const y   = padT + plotH - (i / yTicks) * plotH;
    const val = (i / yTicks) * maxVal;
    grid += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#e5e7eb" stroke-width="1"/>`;
    grid += `<text x="${padL - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="#9ca3af">${money(val)}</text>`;
  }

  let bars = '';
  sections.forEach((s, i) => {
    const barH = (s.value / maxVal) * plotH;
    const x    = padL + i * gap + (gap - barW) / 2;
    const y    = padT + plotH - barH;
    bars += `<rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="4" fill="${s.color}" opacity="0.9"/>`;
    bars += `<text x="${x + barW / 2}" y="${y - 5}" text-anchor="middle" font-size="10" fill="${s.color}" font-weight="600">${money(s.value)}</text>`;
    // Multi-line x-axis label
    const words = s.label.split(' ');
    if (words.length === 1) {
      bars += `<text x="${x + barW / 2}" y="${H - padB + 14}" text-anchor="middle" font-size="10" fill="#374151">${esc(s.label)}</text>`;
    } else {
      bars += `<text x="${x + barW / 2}" y="${H - padB + 12}" text-anchor="middle" font-size="10" fill="#374151">${esc(words[0])}</text>`;
      bars += `<text x="${x + barW / 2}" y="${H - padB + 24}" text-anchor="middle" font-size="10" fill="#374151">${esc(words.slice(1).join(' '))}</text>`;
    }
  });

  const baseY = padT + plotH;
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    ${grid}
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${baseY}" stroke="#d1d5db" stroke-width="1"/>
    ${bars}
    <line x1="${padL}" y1="${baseY}" x2="${W - padR}" y2="${baseY}" stroke="#374151" stroke-width="1.5"/>
  </svg>`;

  await captureAndDownload(svg, 'Sales Report', periodLabel, `Sales-${periodLabel}`);
}
