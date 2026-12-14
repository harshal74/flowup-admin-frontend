import { useState, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { QRCodeSVG, QRCodeCanvas } from "qrcode.react";
import { CheckCircle, XCircle, Receipt, Loader2, MessageCircle, Split, Printer } from "lucide-react";
import {
  SplitEditor, SplitPayments, isSplitBill,
  type SplitRequest, type PayMethod, type SplitType, type BillSplit,
} from "./SplitBill";
import { printReceipt } from "../../lib/printReceipt";
import { shareReceiptViaWhatsApp } from "../../lib/generateReceiptPdf";

interface BillData {
  splitType?: SplitType;
  splits?: BillSplit[];
  paidAmount?: number;
  remainingAmount?: number;
  _id: string;
  invoiceNumber: string;
  tableNumber: number | null;
  subtotal: number;
  gst: number;
  sgst?: number;
  cgst?: number;
  deliveryCharge?: number;
  discount: number;
  grandTotal: number;
  paymentMethod: string;
  paymentStatus: string;
  createdAt: string;
  items: { menuItemId?: string; name: string; quantity: number; price: number; total: number }[];
  customerName?: string;
  customerMobile?: string;
}

interface Props {
  /** Split this Pending bill (or { splitType: "NONE" } to undo). Omit to hide Split Bill. */
  onSplit?: (req: SplitRequest) => Promise<void>;
  /** Mark one split paid. */
  onConfirmSplit?: (splitId: string, method: PayMethod) => Promise<void>;
  bill: BillData;
  /** UPI ID from restaurant settings (DB) — do NOT read from env */
  upiId: string;
  /** Restaurant name from DB settings */
  restaurantName: string;
  /** GST settings from the backend bill response */
  gstSettings?: { gstEnabled: boolean; sgstRate: number; cgstRate: number };
  onConfirm: () => Promise<void>;
  onCancel: () => Promise<void>;
}

// UPI deep-link: upi://pay?pa=<id>&pn=<name>&am=<amount>&cu=INR
function buildUpiUrl(upiId: string, amount: number, name: string) {
  const params = new URLSearchParams({
    pa: upiId,
    pn: name,
    am: amount.toFixed(2),
    cu: "INR",
    tn: "Restaurant Bill Payment",
  });
  return `upi://pay?${params.toString()}`;
}

/** Build a WhatsApp-friendly bill summary message */
function buildWhatsAppMessage(bill: BillData, restaurantName: string): string {
  const date = new Date(bill.createdAt).toLocaleString("en-IN", {
    day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });

  const itemLines = bill.items
    .map(i => `  • ${i.quantity}× ${i.name} — ₹${i.total.toFixed(2)}`)
    .join("\n");

  const tableInfo = bill.tableNumber ? `Table: ${bill.tableNumber}\n` : "";
  const sgst = bill.sgst ?? 0;
  const cgst = bill.cgst ?? 0;
  const hasGst = sgst > 0 || cgst > 0;

  return (
    `🧾 *Bill from ${restaurantName}*\n` +
    `Invoice: ${bill.invoiceNumber}\n` +
    `Date: ${date}\n` +
    `${tableInfo}` +
    `\n*Items:*\n${itemLines}\n\n` +
    `Subtotal: ₹${bill.subtotal.toFixed(2)}\n` +
    ((bill.deliveryCharge ?? 0) > 0 ? `Delivery Charge: ₹${(bill.deliveryCharge ?? 0).toFixed(2)}\n` : "") +
    (hasGst
      ? `SGST: ₹${sgst.toFixed(2)}\nCGST: ₹${cgst.toFixed(2)}\n`
      : "") +
    (bill.discount > 0 ? `Discount: −₹${bill.discount.toFixed(2)}\n` : "") +
    `*Total: ₹${bill.grandTotal.toFixed(2)}*\n\n` +
    `Payment: ${bill.paymentMethod}\n\n` +
    `Thank you for dining with us! 🙏`
  );
}

export default function BillReceiptModal({ bill, upiId, restaurantName, gstSettings, onConfirm, onCancel, onSplit, onConfirmSplit }: Props) {
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [cancelLoading,  setCancelLoading]  = useState(false);
  const [showSplitEditor, setShowSplitEditor] = useState(false);
  const [splitSaving,     setSplitSaving]     = useState(false);
  const [sharingPdf,      setSharingPdf]      = useState(false);

  const split   = isSplitBill(bill);
  const anyPaid = (bill.splits || []).some(s => s.paymentStatus === "Paid");

  const handleSplit = async (req: SplitRequest) => {
    if (!onSplit) return;
    setSplitSaving(true);
    try { await onSplit(req); setShowSplitEditor(false); }
    catch { /* error already shown; keep the editor open */ }
    finally { setSplitSaving(false); }
  };

  // In split mode the single-payment QR/method do not apply
  const isUPI = !split && bill.paymentMethod === "UPI";
  const upiUrl = buildUpiUrl(upiId, bill.grandTotal, restaurantName);

  // Use bill's stored sgst/cgst (computed by backend) — fall back to legacy gst field
  const sgst = bill.sgst ?? 0;
  const cgst = bill.cgst ?? 0;
  const hasGst = sgst > 0 || cgst > 0 || bill.gst > 0;

  // ── Hidden QR canvas for print ─────────────────────────────────
  // We render a QRCodeSVG into a hidden canvas, convert it to a PNG data URL,
  // and pass it to printReceipt so the printed receipt contains the QR image.
  const qrCanvasRef = useRef<HTMLCanvasElement>(null);

  const getUpiQrDataUrl = useCallback((): string | undefined => {
    if (!upiId) return undefined;
    try {
      const canvas = qrCanvasRef.current;
      if (!canvas) return undefined;
      return canvas.toDataURL("image/png");
    } catch {
      return undefined;
    }
  }, [upiId]);

  const handlePrint = useCallback(() => {
    printReceipt(bill, restaurantName, upiId, () => alert("Allow pop-ups to print."), getUpiQrDataUrl());
  }, [bill, restaurantName, upiId, getUpiQrDataUrl]);

  // ── WhatsApp share: generate PDF → native share sheet (mobile) or download + wa.me (desktop) ──
  const handleWhatsAppShare = useCallback(async () => {
    if (!bill.customerMobile) return;

    const mobile  = bill.customerMobile.replace(/\D/g, '').replace(/^0/, '91').replace(/^\+/, '');
    const mobile11 = mobile.length === 10 ? '91' + mobile : mobile;
    const text     = buildWhatsAppMessage(bill, restaurantName);
    const waUrl    = `https://wa.me/${mobile11}?text=${encodeURIComponent(text)}`;

    // On desktop: open WhatsApp tab IMMEDIATELY while still in the user-click
    // synchronous context — popup blockers allow this. PDF generates after.
    // On mobile: Web Share API handles everything async (no popup concern).
    const isMobile = typeof navigator.share === 'function' && typeof navigator.canShare === 'function';
    let waWin: Window | null = null;
    if (!isMobile) {
      waWin = window.open(waUrl, '_blank', 'noopener,noreferrer');
    }

    setSharingPdf(true);
    try {
      await shareReceiptViaWhatsApp(
        bill,
        restaurantName,
        bill.customerMobile,
        text,
        upiId,
        getUpiQrDataUrl(),
        undefined,
        // Pass the already-opened window so the utility doesn't try to open another
        waWin ?? undefined,
      );
    } finally {
      setSharingPdf(false);
    }
  }, [bill, restaurantName, upiId, getUpiQrDataUrl]);
  // For legacy bills that only have gst (no sgst/cgst), show combined
  const showLegacyGst = !hasGst ? false : (sgst === 0 && cgst === 0 && bill.gst > 0);

  const sgstRate = gstSettings?.sgstRate ?? 0;
  const cgstRate = gstSettings?.cgstRate ?? 0;

  const handleConfirm = async () => {
    setConfirmLoading(true);
    try { await onConfirm(); } finally { setConfirmLoading(false); }
  };

  const handleCancel = async () => {
    setCancelLoading(true);
    try { await onCancel(); } finally { setCancelLoading(false); }
  };

  return (
    <>
      {/* Hidden QRCodeCanvas — used to extract a PNG data URL for the printed receipt.
          Positioned off-screen; never visible to the user. */}
      {upiId && (
        <QRCodeCanvas
          ref={qrCanvasRef}
          value={upiUrl}
          size={130}
          style={{ position: 'fixed', top: -9999, left: -9999, visibility: 'hidden' }}
        />
      )}

    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      >
        <motion.div
          initial={{ scale: 0.9, opacity: 0, y: 20 }}
          animate={{ scale: 1,   opacity: 1, y: 0  }}
          exit={{    scale: 0.9, opacity: 0, y: 20  }}
          transition={{ type: "spring", stiffness: 300, damping: 28 }}
          className="bg-white dark:bg-secondary-800 rounded-3xl shadow-2xl w-full max-w-md
                     max-h-[90vh] overflow-y-auto"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b
                          border-secondary-200 dark:border-secondary-700">
            <div className="flex items-center gap-2">
              <Receipt className="w-5 h-5 text-primary-500" />
              <h2 className="text-lg font-bold text-secondary-900 dark:text-white">
                Bill Preview
              </h2>
            </div>
            <span className="text-xs text-secondary-400 font-mono">{bill.invoiceNumber}</span>
          </div>

          <div className="px-6 py-5 space-y-5">
            {/* UPI QR code */}
            {isUPI && upiId && (
              <div className="flex flex-col items-center gap-3 p-4
                              rounded-2xl bg-orange-50 dark:bg-orange-900/20
                              border border-orange-200 dark:border-orange-700">
                <p className="text-sm font-semibold text-orange-700 dark:text-orange-300">
                  Scan to Pay via UPI
                </p>
                <div className="p-3 bg-white rounded-xl shadow-md">
                  <QRCodeSVG value={upiUrl} size={180} level="M" />
                </div>
                <p className="text-xs text-secondary-500 font-mono">{upiId}</p>
                <p className="text-2xl font-bold text-green-600">₹{bill.grandTotal.toFixed(2)}</p>
              </div>
            )}

            {isUPI && !upiId && (
              <div className="p-4 rounded-xl bg-warning-50 dark:bg-warning-900/20 text-warning-700 text-sm text-center">
                UPI ID not configured. Set it in restaurant Settings → UPI ID.
              </div>
            )}

            {/* Bill breakdown */}
            <div className="space-y-2 text-sm">
              <div className="flex justify-between text-secondary-600 dark:text-secondary-400">
                <span>Table</span>
                <span>#{bill.tableNumber ?? "—"}</span>
              </div>
              <div className="flex justify-between text-secondary-600 dark:text-secondary-400">
                <span>Subtotal</span>
                <span>₹{bill.subtotal.toFixed(2)}</span>
              </div>
              {/* Delivery charge — only shown for delivery orders */}
              {(bill.deliveryCharge ?? 0) > 0 && (
                <div className="flex justify-between text-secondary-600 dark:text-secondary-400">
                  <span>Delivery Charge</span>
                  <span>₹{(bill.deliveryCharge ?? 0).toFixed(2)}</span>
                </div>
              )}
              {/* Show SGST + CGST separately when available, else legacy GST */}
              {showLegacyGst && (
                <div className="flex justify-between text-secondary-600 dark:text-secondary-400">
                  <span>GST</span>
                  <span>₹{bill.gst.toFixed(2)}</span>
                </div>
              )}
              {!showLegacyGst && sgst > 0 && (
                <div className="flex justify-between text-secondary-600 dark:text-secondary-400">
                  <span>SGST {sgstRate > 0 ? `(${sgstRate}%)` : ""}</span>
                  <span>₹{sgst.toFixed(2)}</span>
                </div>
              )}
              {!showLegacyGst && cgst > 0 && (
                <div className="flex justify-between text-secondary-600 dark:text-secondary-400">
                  <span>CGST {cgstRate > 0 ? `(${cgstRate}%)` : ""}</span>
                  <span>₹{cgst.toFixed(2)}</span>
                </div>
              )}
              {bill.discount > 0 && (
                <div className="flex justify-between text-green-600">
                  <span>Discount</span>
                  <span>−₹{bill.discount.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-base pt-2 mt-1
                              border-t border-secondary-200 dark:border-secondary-700
                              text-secondary-900 dark:text-white">
                <span>Grand Total</span>
                <span>₹{bill.grandTotal.toFixed(2)}</span>
              </div>
              {!split && (
                <div className="flex justify-between text-secondary-500 dark:text-secondary-400">
                  <span>Payment Method</span>
                  <span className={`font-medium px-2 py-0.5 rounded-full text-xs ${
                    isUPI
                      ? "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300"
                      : "bg-secondary-100 text-secondary-600 dark:bg-secondary-700"
                  }`}>
                    {bill.paymentMethod}
                  </span>
                </div>
              )}
            </div>

            {/* ── Split bill ── */}
            {split && onConfirmSplit && (
              <SplitPayments
                bill={bill}
                upiId={upiId}
                restaurantName={restaurantName}
                onConfirmSplit={onConfirmSplit}
                onRemoveSplit={onSplit ? () => onSplit({ splitType: "NONE" }) : undefined}
              />
            )}
            {!split && onSplit && bill.paymentStatus === "Pending" && (
              showSplitEditor ? (
                <SplitEditor bill={bill} saving={splitSaving} onSubmit={handleSplit} onClose={() => setShowSplitEditor(false)} />
              ) : (
                <button
                  onClick={() => setShowSplitEditor(true)}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border-2 border-dashed
                             border-primary-300 dark:border-primary-700 text-primary-600 dark:text-primary-400
                             text-sm font-semibold hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-colors"
                >
                  <Split className="w-4 h-4" /> Split Bill
                </button>
              )
            )}

            {/* Item list */}
            {bill.items.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs font-semibold text-secondary-500 uppercase tracking-wide">Items</p>
                {bill.items.map((item, i) => (
                  <div key={i} className="flex justify-between text-sm text-secondary-700 dark:text-secondary-300">
                    <span>{item.quantity}× {item.name}</span>
                    <span>₹{item.total.toFixed(2)}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Instruction for UPI */}
            {isUPI && (
              <p className="text-xs text-secondary-400 text-center">
                Ask the customer to scan the QR code and complete payment, then click <strong>Payment Received</strong>.
              </p>
            )}

            {/* WhatsApp bill share — generates PDF, shares natively on mobile, downloads on desktop */}
            {bill.customerMobile && (
              <button
                type="button"
                onClick={handleWhatsAppShare}
                disabled={sharingPdf}
                className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl
                           bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-700
                           text-green-700 dark:text-green-300 text-sm font-medium
                           hover:bg-green-100 dark:hover:bg-green-900/40 transition-colors
                           disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {sharingPdf
                  ? <><Loader2 className="w-4 h-4 animate-spin" /> Generating PDF…</>
                  : <><MessageCircle className="w-4 h-4" /> Send Bill on WhatsApp</>
                }
              </button>
            )}
          </div>

          {/* Action buttons */}
          <div className="flex gap-3 px-6 pb-6">
            <button
              onClick={handleCancel}
              disabled={cancelLoading || confirmLoading || anyPaid}
              title={anyPaid ? "Some people have already paid — this bill can't be cancelled" : undefined}
              className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl
                         bg-secondary-100 dark:bg-secondary-700
                         text-secondary-700 dark:text-secondary-200
                         hover:bg-secondary-200 dark:hover:bg-secondary-600
                         font-medium transition-colors disabled:opacity-50"
            >
              {cancelLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <XCircle className="w-4 h-4" />}
              Cancel
            </button>
            <button
              onClick={handlePrint}
              className="flex items-center justify-center gap-1.5 px-3 py-3 rounded-xl
                         bg-secondary-100 dark:bg-secondary-700
                         text-secondary-600 dark:text-secondary-300
                         hover:bg-secondary-200 dark:hover:bg-secondary-600
                         font-medium transition-colors"
              title="Print receipt"
            >
              <Printer className="w-4 h-4" />
            </button>
            {/* Split bills close automatically when the last split is paid */}
            {!split && (
              <button
                onClick={handleConfirm}
                disabled={confirmLoading || cancelLoading || showSplitEditor}
                className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl
                           bg-green-500 hover:bg-green-600
                           text-white font-semibold transition-colors disabled:opacity-50"
              >
                {confirmLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                {isUPI ? "Payment Received" : "Confirm & Close"}
              </button>
            )}
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
    </>
  );
}
