import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { FieldError, inr } from './StateViews';
import {
  amendPurchase, apiError, createPurchaseReturn, newIdempotencyKey, reversePurchasePayment, type Purchase,
} from '../../services/procurementApi';

const UNIT_OPTIONS = ['', 'mg', 'g', 'kg', 'ml', 'L', 'piece'];

/** Pure validation (exported for tests). Mirrors the backend rules. */
export function validateReturn(purchase: Purchase, lineId: string, quantity: string, reason: string): Record<string, string> {
  const e: Record<string, string> = {};
  const line = (purchase.items || []).find((l) => l._id === lineId);
  if (!line) e.line = 'Choose the item being returned';
  const q = quantity.trim() === '' ? NaN : Number(quantity);
  if (!(q > 0)) e.quantity = 'Quantity must be greater than 0';
  if (reason.trim().length < 3) e.reason = 'A reason is required';
  return e;
}
export const validateReason = (reason: string) => (reason.trim().length < 3 ? 'A reason is required' : undefined);

interface Props { purchase: Purchase; onChanged: () => void | Promise<void> }

/**
 * Audited corrections for one purchase. Everything here ADDS a record (a return,
 * a payment reversal, an amendment): the original purchase and payments are
 * never edited or deleted. Only the restaurant admin can reach these endpoints.
 */
export function PurchaseCorrections({ purchase, onChanged }: Props) {
  const [lineId, setLineId] = useState('');
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [returnKey, setReturnKey] = useState(() => newIdempotencyKey('return'));

  const [reversing, setReversing] = useState<string | null>(null);
  const [revReason, setRevReason] = useState('');
  const [revError, setRevError] = useState<string | undefined>();
  const [revKey, setRevKey] = useState(() => newIdempotencyKey('reversal'));

  const [invoice, setInvoice] = useState('');
  const [invReason, setInvReason] = useState('');
  const [invError, setInvError] = useState<string | undefined>();
  const [amendKey, setAmendKey] = useState(() => newIdempotencyKey('amend'));

  const submitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = validateReturn(purchase, lineId, qty, reason);
    setErrors(v);
    if (Object.keys(v).length) return;
    setBusy(true);
    try {
      const out = await createPurchaseReturn(purchase._id, {
        idempotencyKey: returnKey, reason: reason.trim(), lines: [{ purchaseLineId: lineId, quantity: Number(qty), unit: unit || undefined }],
      });
      toast.success(out.duplicate ? 'This return was already recorded' : `Return recorded · credit ${inr(out.purchaseReturn.totalCredit)}`);
      setQty(''); setReason(''); setLineId(''); setReturnKey(newIdempotencyKey('return'));
      await onChanged();
    } catch (err) {
      setErrors({ form: apiError(err).message }); // the same key is kept: retrying is safe
    } finally { setBusy(false); }
  };

  const submitReversal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reversing) return;
    const msg = validateReason(revReason);
    setRevError(msg);
    if (msg) return;
    setBusy(true);
    try {
      await reversePurchasePayment(reversing, { idempotencyKey: revKey, reason: revReason.trim() });
      toast.success('Payment reversed');
      setReversing(null); setRevReason(''); setRevKey(newIdempotencyKey('reversal'));
      await onChanged();
    } catch (err) {
      setRevError(apiError(err).message);
    } finally { setBusy(false); }
  };

  const submitAmend = async (e: React.FormEvent) => {
    e.preventDefault();
    const msg = validateReason(invReason);
    if (msg) { setInvError(msg); return; }
    setBusy(true);
    try {
      await amendPurchase(purchase._id, { idempotencyKey: amendKey, field: 'invoiceNumber', value: invoice.trim(), reason: invReason.trim() });
      toast.success('Invoice number amended');
      setInvoice(''); setInvReason(''); setInvError(undefined); setAmendKey(newIdempotencyKey('amend'));
      await onChanged();
    } catch (err) {
      setInvError(apiError(err).message);
    } finally { setBusy(false); }
  };

  const reversible = (purchase.payments || []).filter((p) => !p.reversed);
  return (
    <div className="space-y-4 border-t border-secondary-200 dark:border-secondary-700 pt-3" aria-label="Purchase corrections">
      <h3 className="font-semibold">Corrections</h3>
      <p className="text-xs text-secondary-500">Nothing here edits or deletes the original purchase or payments. Each action adds an audited record.</p>

      {(purchase.returnedAmount || 0) > 0 && <p className="text-sm">Returned goods credited: <strong>{inr(purchase.returnedAmount)}</strong></p>}
      {(purchase.supplierCreditDue || 0) > 0 && (
        <p role="status" className="text-sm p-2 rounded-lg bg-warning-50 text-warning-800">
          The supplier owes you {inr(purchase.supplierCreditDue)} (paid more than is now owed). A refund is not assumed: reverse the payment once the supplier actually refunds it.
        </p>
      )}

      <form onSubmit={submitReturn} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr] items-start" aria-label="Return goods">
        <div>
          <select aria-label="Item to return" className="input" value={lineId} onChange={(e) => setLineId(e.target.value)}>
            <option value="">Return goods — choose item…</option>
            {(purchase.items || []).map((l) => (
              <option key={l._id} value={l._id}>{l.materialName} · {Math.round(((l.baseQuantity || 0) - (l.returnedBaseQuantity || 0)) * 1e6) / 1e6} {l.baseUnit} returnable</option>
            ))}
          </select>
          <FieldError message={errors.line} />
        </div>
        <div>
          <input aria-label="Return quantity" className="input" placeholder="Quantity" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
          <FieldError message={errors.quantity} />
        </div>
        <select aria-label="Return unit" className="input" value={unit} onChange={(e) => setUnit(e.target.value)}>
          {UNIT_OPTIONS.map((u) => <option key={u} value={u}>{u || 'base unit'}</option>)}
        </select>
        <div className="sm:col-span-3">
          <input aria-label="Return reason" className="input" placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <FieldError message={errors.reason} />
          <FieldError message={errors.form} />
        </div>
        <button type="submit" className="btn btn-secondary sm:col-span-3" disabled={busy}>Record return</button>
      </form>

      {reversible.length > 0 && (
        <div>
          <p className="text-sm font-medium mb-1">Reverse a payment</p>
          <ul className="text-sm space-y-1">
            {reversible.map((p) => (
              <li key={p._id} className="flex items-center justify-between gap-2">
                <span>{new Date(p.paidAt).toLocaleDateString('en-IN')} · {p.method} · {inr(p.amount)}</span>
                <button className="btn btn-secondary" onClick={() => { setReversing(p._id); setRevError(undefined); }}>Reverse</button>
              </li>
            ))}
          </ul>
          {reversing && (
            <form onSubmit={submitReversal} className="mt-2 flex flex-wrap items-start gap-2" aria-label="Reverse payment">
              <div>
                <input aria-label="Reversal reason" className="input" placeholder="Reason (required)" value={revReason} onChange={(e) => setRevReason(e.target.value)} />
                <FieldError message={revError} />
              </div>
              <button type="submit" className="btn btn-danger" disabled={busy}>Confirm reversal</button>
              <button type="button" className="btn btn-secondary" onClick={() => setReversing(null)}>Cancel</button>
            </form>
          )}
        </div>
      )}

      <form onSubmit={submitAmend} className="flex flex-wrap items-start gap-2" aria-label="Amend invoice number">
        <input aria-label="New invoice number" className="input w-48" placeholder="New invoice number" value={invoice} onChange={(e) => setInvoice(e.target.value)} />
        <div>
          <input aria-label="Amendment reason" className="input" placeholder="Reason (required)" value={invReason} onChange={(e) => setInvReason(e.target.value)} />
          <FieldError message={invError} />
        </div>
        <button type="submit" className="btn btn-secondary" disabled={busy}>Amend</button>
      </form>

      {((purchase.returns || []).length > 0 || (purchase.reversals || []).length > 0 || (purchase.amendments || []).length > 0) && (
        <ul className="text-xs text-secondary-600 space-y-0.5" aria-label="Correction history">
          {(purchase.returns || []).map((r) => <li key={r._id}>Return {inr(r.totalCredit)} · {r.reason}</li>)}
          {(purchase.reversals || []).map((r) => <li key={r._id}>Payment reversed {inr(r.amount)} · {r.reason}</li>)}
          {(purchase.amendments || []).map((a) => <li key={a._id}>{a.field}: “{a.oldValue}” → “{a.newValue}” · {a.reason}</li>)}
        </ul>
      )}
    </div>
  );
}
