/**
 * Thermal-printer-optimized receipt printer (80mm / 72mm print width).
 *
 * Opens a popup, renders a clean receipt, auto-triggers print dialog,
 * then auto-closes the popup. Works with:
 *   - Desktop browser → system print dialog → any connected printer
 *   - Windows/Mac → USB/Bluetooth thermal printer via generic text driver
 *   - Chrome on Android → Google Cloud Print or USB thermal
 *
 * No external library needed.
 */

export interface ReceiptBill {
  invoiceNumber: string;
  tableNumber?: number | null;
  subtotal: number;
  sgst?: number;
  cgst?: number;
  gst?: number;
  deliveryCharge?: number;
  discount?: number;
  grandTotal: number;
  paymentMethod?: string;
  paymentStatus?: string;
  paidAmount?: number;
  createdAt: string;
  items: { name: string; quantity: number; price: number; total: number }[];
  splits?: { label: string; amount: number; paymentMethod: string; paymentStatus: string }[];
  customerName?: string;
  customerMobile?: string;
}

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c)
  );
}
function money(n: number | undefined): string {
  return "Rs." + (n || 0).toFixed(2);
}
function when(d: string): string {
  return new Date(d).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

export function printReceipt(
  bill: ReceiptBill,
  restaurantName: string,
  upiId?: string,
  onBlocked?: () => void,
  /** Pre-rendered UPI QR as a base64 data URL (PNG). Pass from React using QRCodeSVG → canvas. */
  upiQrDataUrl?: string,
): void {
  const w = window.open("", "_blank", "width=400,height=680,toolbar=0,scrollbars=0,resizable=0");
  if (!w) {
    onBlocked?.();
    return;
  }

  const itemRows = bill.items.map(i => {
    const name = esc(i.name);
    const qty  = `${i.quantity}`;
    const amt  = money(i.total);
    return `<div class="row"><span>${qty}x ${name}</span><span>${amt}</span></div>`;
  }).join("");

  const paidSplits = (bill.splits || []).filter(s => s.paymentStatus === "Paid");
  const splitRows  = paidSplits.map(s =>
    `<div class="row srow"><span>${esc(s.label)} (${esc(s.paymentMethod)})</span><span>${money(s.amount)}</span></div>`
  ).join("");

  const balance = (bill.paidAmount !== undefined && bill.paidAmount < bill.grandTotal)
    ? `<div class="row srow"><span>Paid</span><span>${money(bill.paidAmount)}</span></div>`
    + `<div class="row srow"><span>Balance Due</span><span>${money(bill.grandTotal - bill.paidAmount)}</span></div>`
    : "";

  w.document.write(`<!doctype html>
<html><head>
<meta charset="utf-8"/>
<title>${esc(bill.invoiceNumber)}</title>
<style>
  @page { margin: 2mm 1mm; size: 80mm auto; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: 'Courier New', Courier, monospace;
    font-size: 11.5px;
    line-height: 1.45;
    width: 72mm;
    max-width: 72mm;
    margin: 0 auto;
    padding: 2mm 1mm 6mm;
    color: #000;
    background: #fff;
  }
  .c  { text-align: center; }
  .b  { font-weight: bold; }
  .lg { font-size: 14px; letter-spacing: 0.5px; }
  .sm { font-size: 10px; }
  .dash { border: 0; border-top: 1px dashed #000; margin: 3px 0; }
  .row { display: flex; justify-content: space-between; gap: 4px; }
  .row span:first-child { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row span:last-child  { white-space: nowrap; flex-shrink: 0; }
  .srow { font-size: 10.5px; }
  .total { font-size: 13.5px; font-weight: bold; border-top: 1.5px solid #000; padding-top: 2px; margin-top: 2px; }
  .footer { text-align: center; font-size: 10.5px; margin-top: 6px; }
  @media print { body { width: 72mm; } }
</style>
</head><body>

<p class="c b lg">${esc(restaurantName)}</p>
${bill.customerName && bill.customerName !== "Guest"
  ? `<p class="c sm">${esc(bill.customerName)}${bill.customerMobile ? "  |  " + esc(bill.customerMobile) : ""}</p>`
  : ""}
<p class="c sm">${esc(when(bill.createdAt))}</p>
${bill.tableNumber ? `<p class="c sm">Table ${bill.tableNumber}</p>` : ""}

<hr class="dash"/>
<p class="c sm b">INV: ${esc(bill.invoiceNumber)}</p>
<hr class="dash"/>

${itemRows}

<hr class="dash"/>
<div class="row sm"><span>Subtotal</span><span>${money(bill.subtotal)}</span></div>
${(bill.deliveryCharge || 0) > 0 ? `<div class="row sm"><span>Delivery Charge</span><span>${money(bill.deliveryCharge)}</span></div>` : ""}
${(bill.sgst || 0) > 0 ? `<div class="row sm"><span>SGST</span><span>${money(bill.sgst)}</span></div>` : ""}
${(bill.cgst || 0) > 0 ? `<div class="row sm"><span>CGST</span><span>${money(bill.cgst)}</span></div>` : ""}
${(bill.discount || 0) > 0 ? `<div class="row sm"><span>Discount</span><span>-${money(bill.discount)}</span></div>` : ""}
<div class="row total"><span>TOTAL</span><span>${money(bill.grandTotal)}</span></div>

${splitRows ? `<hr class="dash"/><p class="c sm b">Payments</p>${splitRows}` : ""}
${balance}

<hr class="dash"/>
<div class="row sm">
  <span>Payment</span>
  <span>${esc(bill.paymentStatus === "Paid" ? (bill.paymentMethod || "Cash") : "PENDING")}</span>
</div>

${upiId
  ? `<hr class="dash"/>
<p class="c sm b">Pay via UPI</p>
<p class="c sm">${esc(upiId)}</p>
${upiQrDataUrl
  ? `<div style="text-align:center;margin:4px 0"><img src="${upiQrDataUrl}" width="130" height="130" alt="UPI QR"/></div>`
  : `<p class="c sm" style="font-size:9px;color:#555">Scan UPI QR at the counter</p>`
}`
  : ""}

<hr class="dash"/>
<div class="footer">Thank you for dining with us!</div>
<div class="footer">Please visit again 🙏</div>
<div style="margin-top:10mm"></div>

<script>
  window.onload = function() {
    setTimeout(function() {
      window.focus();
      window.print();
      setTimeout(function() { window.close(); }, 1800);
    }, 350);
  };
<\/script>
</body></html>`);
  w.document.close();
}
