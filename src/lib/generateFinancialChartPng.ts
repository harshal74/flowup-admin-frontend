/**
 * Generates financial report charts as PNG downloads using the Canvas 2D API.
 *
 * No html2canvas dependency — pure browser canvas.
 * Always light mode, always crisp at 2× pixel density.
 * Works even when expenseByCategory is empty (shows a "no data" message).
 */

// ── Shared colours ─────────────────────────────────────────────
const C = {
  revenue:  '#10B981',
  cogs:     '#F59E0B',
  expenses: '#6366F1',
  profit:   '#059669',
  loss:     '#EF4444',
  bars:     ['#6366F1','#10B981','#F59E0B','#F97316','#EC4899','#14B8A6','#8B5CF6','#EF4444','#F43F5E','#06B6D4'],
  grid:     '#e5e7eb',
  axis:     '#374151',
  muted:    '#9ca3af',
  bg:       '#ffffff',
  text:     '#111827',
};

const DPR = 2; // pixel density for crisp output

function fmt(n: number): string {
  return `₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}
function trunc(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

/** Create a canvas, draw on it at 2× density, and download as PNG. */
function downloadCanvas(canvas: HTMLCanvasElement, filename: string) {
  const a   = document.createElement('a');
  a.href    = canvas.toDataURL('image/png');
  a.download = `${filename.replace(/[^a-zA-Z0-9\s\-_]/g, '').replace(/\s+/g, '-')}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Shared header + footer drawn at top/bottom of every chart. */
function drawHeader(ctx: CanvasRenderingContext2D, title: string, subtitle: string, W: number) {
  ctx.fillStyle = C.text;
  ctx.font      = `bold ${14 * DPR}px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
  ctx.fillText(title, 20 * DPR, 28 * DPR);
  ctx.fillStyle = C.muted;
  ctx.font      = `${10 * DPR}px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
  ctx.fillText(subtitle, 20 * DPR, 44 * DPR);
  // header separator
  ctx.strokeStyle = C.grid;
  ctx.lineWidth   = 1 * DPR;
  ctx.beginPath(); ctx.moveTo(20 * DPR, 52 * DPR); ctx.lineTo((W - 20) * DPR, 52 * DPR); ctx.stroke();
}

function drawFooter(ctx: CanvasRenderingContext2D, W: number, H: number) {
  const stamp = `FlowUp · ${new Date().toLocaleDateString('en-IN', { day:'numeric', month:'short', year:'numeric' })}`;
  ctx.fillStyle = C.muted;
  ctx.font      = `${9 * DPR}px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
  ctx.textAlign = 'right';
  ctx.fillText(stamp, (W - 20) * DPR, (H - 10) * DPR);
  ctx.textAlign = 'left';
}

// ────────────────────────────────────────────────────────────────
// 1. P&L Summary — 4-bar chart: Revenue / COGS / Expenses / Net Profit
// ────────────────────────────────────────────────────────────────
export function downloadSummaryPng(
  summary: { revenue: number; cogs: number; operatingExpenses: number; netProfit: number },
  periodLabel: string
) {
  const W = 600, H = 340;
  const canvas = document.createElement('canvas');
  canvas.width  = W * DPR; canvas.height = H * DPR;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(DPR, DPR);
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);

  drawHeader(ctx, 'P&L Summary', periodLabel, W);

  // Chart area
  const padL = 68, padR = 20, padT = 70, padB = 55;
  const cW = W - padL - padR;
  const cH = H - padT - padB;

  const items = [
    { label: 'Revenue',       value: summary.revenue,           color: C.revenue  },
    { label: 'Ingr. Cost',    value: summary.cogs,              color: C.cogs     },
    { label: 'Op. Expenses',  value: summary.operatingExpenses, color: C.expenses },
    { label: 'Net Profit',    value: summary.netProfit,         color: summary.netProfit >= 0 ? C.profit : C.loss },
  ];
  const maxVal = Math.max(...items.map(i => Math.abs(i.value)), 1);
  const barW   = Math.floor(cW / items.length * 0.5);
  const gap    = cW / items.length;

  // Grid lines
  const yTicks = 4;
  for (let i = 0; i <= yTicks; i++) {
    const y   = padT + cH - (i / yTicks) * cH;
    const val = (i / yTicks) * maxVal;
    ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
    ctx.fillStyle = C.muted;
    ctx.font = `${9 * DPR / DPR}px sans-serif`;
    ctx.textAlign = 'right';
    ctx.fillText(fmt(val), padL - 4, y + 4);
  }
  ctx.textAlign = 'left';

  // Bars
  items.forEach((item, i) => {
    const barH = Math.abs(item.value) / maxVal * cH;
    const x    = padL + i * gap + (gap - barW) / 2;
    const y    = padT + cH - barH;

    // Bar
    ctx.fillStyle = item.color;
    ctx.globalAlpha = 0.9;
    roundRect(ctx, x, y, barW, barH, 4);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Value label above bar
    ctx.fillStyle = item.color;
    ctx.font = `bold 9px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(fmt(item.value), x + barW / 2, Math.max(y - 4, padT + 10));

    // X-axis label (may wrap)
    ctx.fillStyle = C.axis;
    ctx.font = `9px sans-serif`;
    const words = item.label.split(' ');
    if (words.length <= 1) {
      ctx.fillText(item.label, x + barW / 2, padT + cH + 14);
    } else {
      ctx.fillText(words[0], x + barW / 2, padT + cH + 13);
      ctx.fillText(words.slice(1).join(' '), x + barW / 2, padT + cH + 24);
    }
  });
  ctx.textAlign = 'left';

  // Baseline
  ctx.strokeStyle = C.axis; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(padL, padT + cH); ctx.lineTo(W - padR, padT + cH); ctx.stroke();
  // Y-axis
  ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(padL, padT); ctx.lineTo(padL, padT + cH); ctx.stroke();

  drawFooter(ctx, W, H);
  downloadCanvas(canvas, `Summary-${periodLabel}`);
}

// ────────────────────────────────────────────────────────────────
// 2. Expenses by Category — horizontal bar chart
// ────────────────────────────────────────────────────────────────
export function downloadExpensesPng(
  expenseByCategory: { category: string; total: number }[],
  periodLabel: string,
  categoryLabels: Record<string, string>
) {
  const data = [...expenseByCategory].sort((a, b) => b.total - a.total).slice(0, 10);

  const rowH = 34;
  const padL = 140, padR = 100, padT = 60, padB = 40;
  const W    = 620;
  const rows = Math.max(data.length, 1);
  const H    = padT + rows * rowH + padB;
  const plotW = W - padL - padR;

  const canvas = document.createElement('canvas');
  canvas.width  = W * DPR; canvas.height = H * DPR;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(DPR, DPR);
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);

  drawHeader(ctx, 'Expenses by Category', periodLabel, W);

  if (data.length === 0) {
    ctx.fillStyle = C.muted;
    ctx.font = `12px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('No expenses recorded in this period.', W / 2, padT + 30);
    ctx.textAlign = 'left';
    drawFooter(ctx, W, H);
    downloadCanvas(canvas, `Expenses-${periodLabel}`);
    return;
  }

  const maxVal = Math.max(...data.map(d => d.total), 1);

  data.forEach((d, i) => {
    const y      = padT + i * rowH;
    const barLen = (d.total / maxVal) * plotW;
    const color  = C.bars[i % C.bars.length];
    const label  = categoryLabels[d.category] || d.category;

    // Category label
    ctx.fillStyle = C.axis;
    ctx.font      = `10px sans-serif`;
    ctx.textAlign = 'right';
    ctx.fillText(trunc(label, 20), padL - 8, y + rowH * 0.62);

    // Bar
    ctx.fillStyle   = color;
    ctx.globalAlpha = 0.85;
    roundRect(ctx, padL, y + 6, Math.max(barLen, 2), rowH - 12, 3);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Value
    ctx.fillStyle = color;
    ctx.font      = `bold 10px sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText(fmt(d.total), padL + barLen + 6, y + rowH * 0.62);

    // Row separator
    ctx.strokeStyle = C.grid; ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(padL, y + rowH); ctx.lineTo(W - padR + 60, y + rowH); ctx.stroke();
  });
  ctx.textAlign = 'left';

  drawFooter(ctx, W, H);
  downloadCanvas(canvas, `Expenses-${periodLabel}`);
}

// ────────────────────────────────────────────────────────────────
// 3. Sales Report — 4-bar: Gross Revenue / COGS / Expenses / Net Profit
// ────────────────────────────────────────────────────────────────
export function downloadSalesPng(
  revenue: number,
  cogs: number,
  operatingExpenses: number,
  netProfit: number,
  periodLabel: string
) {
  const W = 600, H = 320;
  const canvas = document.createElement('canvas');
  canvas.width  = W * DPR; canvas.height = H * DPR;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(DPR, DPR);
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);

  drawHeader(ctx, 'Sales Report', periodLabel, W);

  const padL = 68, padR = 20, padT = 70, padB = 55;
  const cW = W - padL - padR;
  const cH = H - padT - padB;

  const sections = [
    { label: 'Gross Revenue', value: revenue,                            color: C.revenue  },
    { label: 'Ingr. Cost',    value: cogs,                               color: C.cogs     },
    { label: 'Op. Expenses',  value: operatingExpenses,                  color: C.expenses },
    { label: 'Net Profit',    value: Math.max(netProfit, 0),             color: netProfit >= 0 ? C.profit : C.loss },
  ];
  const maxVal = Math.max(...sections.map(s => s.value), 1);
  const barW   = Math.floor(cW / sections.length * 0.5);
  const gap    = cW / sections.length;

  // Grid
  const yTicks = 4;
  for (let i = 0; i <= yTicks; i++) {
    const y   = padT + cH - (i / yTicks) * cH;
    const val = (i / yTicks) * maxVal;
    ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
    ctx.fillStyle = C.muted; ctx.font = `9px sans-serif`;
    ctx.textAlign = 'right';
    ctx.fillText(fmt(val), padL - 4, y + 4);
  }
  ctx.textAlign = 'left';

  sections.forEach((s, i) => {
    const barH = (s.value / maxVal) * cH;
    const x    = padL + i * gap + (gap - barW) / 2;
    const y    = padT + cH - barH;

    ctx.fillStyle = s.color; ctx.globalAlpha = 0.9;
    roundRect(ctx, x, y, barW, barH, 4);
    ctx.fill(); ctx.globalAlpha = 1;

    ctx.fillStyle = s.color; ctx.font = `bold 9px sans-serif`; ctx.textAlign = 'center';
    ctx.fillText(fmt(s.value), x + barW / 2, Math.max(y - 4, padT + 10));

    ctx.fillStyle = C.axis; ctx.font = `9px sans-serif`;
    const words = s.label.split(' ');
    if (words.length <= 1) {
      ctx.fillText(s.label, x + barW / 2, padT + cH + 14);
    } else {
      ctx.fillText(words[0],              x + barW / 2, padT + cH + 13);
      ctx.fillText(words.slice(1).join(' '), x + barW / 2, padT + cH + 24);
    }
  });
  ctx.textAlign = 'left';

  ctx.strokeStyle = C.axis; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(padL, padT + cH); ctx.lineTo(W - padR, padT + cH); ctx.stroke();
  ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(padL, padT); ctx.lineTo(padL, padT + cH); ctx.stroke();

  drawFooter(ctx, W, H);
  downloadCanvas(canvas, `Sales-${periodLabel}`);
}

// ── Canvas helper: rounded rectangle ──────────────────────────
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  if (h < 0) { y += h; h = -h; }
  if (h < r * 2) r = h / 2;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
