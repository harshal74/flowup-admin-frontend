/**
 * generateReceiptPdf
 *
 * Renders the same receipt content as printReceipt() but produces a PDF
 * Blob in-browser using html2canvas + jsPDF — no server required.
 *
 * Used for:
 *   - Mobile: navigator.share({ files: [blob] }) → native share sheet → WhatsApp
 *   - Desktop fallback: auto-download + open WhatsApp text link
 */

import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import type { ReceiptBill } from './printReceipt';

/**
 * Normalize a mobile number to WhatsApp-compatible format (digits only, with country code).
 * wa.me opens a new chat with ANY number — saved or unsaved on the admin's phone.
 * The only requirement is a valid number with country code.
 */
function normalizeWhatsAppNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return '91' + digits.slice(1); // 0XXXXXXXXXX → 91XXXXXXXXXX
  if (digits.length === 10)   return '91' + digits;           // bare 10-digit Indian number
  return digits;                                               // already has country code
}

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c)
  );
}
function money(n: number | undefined): string {
  return '₹' + (n || 0).toFixed(2);
}
function when(d: string): string {
  return new Date(d).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

/** Build the receipt HTML (same layout as printReceipt, optimised for PDF). */
function buildReceiptHtml(
  bill: ReceiptBill,
  restaurantName: string,
  upiId?: string,
  upiQrDataUrl?: string,
): string {
  const itemRows = bill.items.map(i =>
    `<div class="row"><span>${esc(i.quantity)}x ${esc(i.name)}</span><span>${money(i.total)}</span></div>`
  ).join('');

  const paidSplits = (bill.splits || []).filter(s => s.paymentStatus === 'Paid');
  const splitRows  = paidSplits.map(s =>
    `<div class="row srow"><span>${esc(s.label)} (${esc(s.paymentMethod)})</span><span>${money(s.amount)}</span></div>`
  ).join('');

  return `<!doctype html>
<html><head><meta charset="utf-8"/>
<style>
  @page { margin: 2mm 1mm; size: 80mm auto; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: 'Courier New', Courier, monospace;
    font-size: 12px;
    line-height: 1.5;
    width: 72mm;
    padding: 3mm 2mm 6mm;
    color: #000;
    background: #fff;
  }
  .c  { text-align: center; }
  .b  { font-weight: bold; }
  .lg { font-size: 15px; }
  .sm { font-size: 11px; }
  .dash { border: 0; border-top: 1px dashed #000; margin: 4px 0; }
  .row { display: flex; justify-content: space-between; gap: 4px; }
  .row span:first-child { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row span:last-child  { white-space: nowrap; flex-shrink: 0; }
  .srow { font-size: 11px; }
  .total { font-size: 14px; font-weight: bold; border-top: 1.5px solid #000; padding-top: 2px; margin-top: 2px; }
  .footer { text-align: center; font-size: 11px; margin-top: 6px; }
</style>
</head><body>
<p class="c b lg">${esc(restaurantName)}</p>
${bill.customerName && bill.customerName !== 'Guest'
  ? `<p class="c sm">${esc(bill.customerName)}${bill.customerMobile ? '  |  ' + esc(bill.customerMobile) : ''}</p>`
  : ''}
<p class="c sm">${esc(when(bill.createdAt))}</p>
${bill.tableNumber ? `<p class="c sm">Table ${bill.tableNumber}</p>` : ''}
<hr class="dash"/>
<p class="c sm b">INV: ${esc(bill.invoiceNumber)}</p>
<hr class="dash"/>
${itemRows}
<hr class="dash"/>
<div class="row sm"><span>Subtotal</span><span>${money(bill.subtotal)}</span></div>
${(bill.deliveryCharge || 0) > 0 ? `<div class="row sm"><span>Delivery Charge</span><span>${money(bill.deliveryCharge)}</span></div>` : ''}
${(bill.sgst || 0) > 0 ? `<div class="row sm"><span>SGST</span><span>${money(bill.sgst)}</span></div>` : ''}
${(bill.cgst || 0) > 0 ? `<div class="row sm"><span>CGST</span><span>${money(bill.cgst)}</span></div>` : ''}
${(bill.discount || 0) > 0 ? `<div class="row sm"><span>Discount</span><span>-${money(bill.discount)}</span></div>` : ''}
<div class="row total"><span>TOTAL</span><span>${money(bill.grandTotal)}</span></div>
${splitRows ? `<hr class="dash"/><p class="c sm b">Payments</p>${splitRows}` : ''}
<hr class="dash"/>
<div class="row sm"><span>Payment</span><span>${esc(bill.paymentStatus === 'Paid' ? (bill.paymentMethod || 'Cash') : 'PENDING')}</span></div>
${upiId ? `
<hr class="dash"/>
<p class="c sm b">Pay via UPI</p>
<p class="c sm">${esc(upiId)}</p>
${upiQrDataUrl ? `<div style="text-align:center;margin:4px 0"><img src="${upiQrDataUrl}" width="120" height="120"/></div>` : ''}
` : ''}
<hr class="dash"/>
<div class="footer">Thank you for dining with us! 🙏</div>
<div class="footer">Please visit again</div>
</body></html>`;
}

/**
 * Generate a PDF Blob of the receipt.
 * Renders HTML into a hidden iframe, screenshots with html2canvas, encodes with jsPDF.
 */
export async function generateReceiptPdf(
  bill: ReceiptBill,
  restaurantName: string,
  upiId?: string,
  upiQrDataUrl?: string,
): Promise<Blob> {
  // 1. Create a hidden iframe and write the receipt HTML into it
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:302px;border:none;visibility:hidden;';
  document.body.appendChild(iframe);

  const html = buildReceiptHtml(bill, restaurantName, upiId, upiQrDataUrl);
  iframe.contentDocument!.open();
  iframe.contentDocument!.write(html);
  iframe.contentDocument!.close();

  // 2. Wait for images (QR) to load
  await new Promise<void>(resolve => {
    const imgs = Array.from(iframe.contentDocument!.images);
    if (imgs.length === 0) { resolve(); return; }
    let loaded = 0;
    imgs.forEach(img => {
      if (img.complete) { loaded++; if (loaded === imgs.length) resolve(); }
      else { img.onload = img.onerror = () => { loaded++; if (loaded === imgs.length) resolve(); }; }
    });
  });

  // Small delay to ensure layout is fully painted
  await new Promise(r => setTimeout(r, 200));

  // 3. Screenshot the iframe body with html2canvas
  const body = iframe.contentDocument!.body;
  const canvas = await html2canvas(body, {
    scale: 2,
    useCORS: true,
    backgroundColor: '#ffffff',
    width: 302,
    windowWidth: 302,
  });

  document.body.removeChild(iframe);

  // 4. Convert canvas to PDF via jsPDF
  const imgData   = canvas.toDataURL('image/png');
  const pxToMm    = 0.264583; // 1px = 0.264583mm at 96dpi
  const pdfWidth  = 80;       // 80mm thermal receipt
  const pdfHeight = Math.ceil(canvas.height * pxToMm * (pdfWidth / (canvas.width * pxToMm)));

  const pdf = new jsPDF({
    unit:        'mm',
    format:      [pdfWidth, pdfHeight],
    orientation: 'portrait',
  });

  pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);

  return pdf.output('blob');
}

/**
 * Share the receipt PDF via the Web Share API (mobile) or download + open WhatsApp (desktop).
 *
 * @param bill          Bill data
 * @param restaurantName Restaurant name
 * @param customerMobile Customer phone number (digits only or with country code)
 * @param whatsAppText   Pre-built text message
 * @param upiId          Optional UPI ID
 * @param upiQrDataUrl   Optional QR code data URL
 * @param onProgress     Called with status messages
 */
export async function shareReceiptViaWhatsApp(
  bill: ReceiptBill,
  restaurantName: string,
  customerMobile: string,
  whatsAppText: string,
  upiId?: string,
  upiQrDataUrl?: string,
  onProgress?: (msg: string) => void,
  /** Pre-opened WhatsApp window (desktop only) — prevents popup blocker issues. */
  preOpenedWindow?: Window,
): Promise<void> {
  onProgress?.('Generating PDF…');

  let pdfBlob: Blob;
  try {
    pdfBlob = await generateReceiptPdf(bill, restaurantName, upiId, upiQrDataUrl);
  } catch (err) {
    console.error('[PDF] generation failed:', err);
    // Fall back to text-only WhatsApp
    const mobile = normalizeWhatsAppNumber(customerMobile);
    window.open(`https://wa.me/${mobile}?text=${encodeURIComponent(whatsAppText)}`, '_blank', 'noopener');
    return;
  }

  const fileName = `Bill-${bill.invoiceNumber}.pdf`;
  const mobile   = normalizeWhatsAppNumber(customerMobile);
  const waUrl    = `https://wa.me/${mobile}?text=${encodeURIComponent(whatsAppText)}`;

  // Check if Web Share API supports files (true on Android/iOS mobile)
  const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });
  const canShareFiles =
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [pdfFile] });

  if (canShareFiles) {
    // Mobile: native share sheet — user picks WhatsApp, PDF + text sent together
    onProgress?.('Opening share sheet…');
    try {
      await navigator.share({
        files: [pdfFile],
        text:  whatsAppText,
        title: `Bill from ${restaurantName}`,
      });
    } catch (err: any) {
      // User cancelled the share sheet — not an error
      if (err?.name !== 'AbortError') {
        console.error('[Share] navigator.share failed:', err);
      }
    }
  } else {
    // Desktop: open WhatsApp FIRST (must be in the same synchronous user-gesture tick
    // to avoid popup blockers), then download the PDF.
    if (!preOpenedWindow) {
      // Fallback if no pre-opened window was provided
      const waWin = window.open(waUrl, '_blank', 'noopener');
      if (!waWin) window.location.href = waUrl;
    }
    // If preOpenedWindow is already open, it already shows WhatsApp — nothing to do.

    // Download the PDF
    const url  = URL.createObjectURL(pdfBlob);
    const link = document.createElement('a');
    link.href     = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}
