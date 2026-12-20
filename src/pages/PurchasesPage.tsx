import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Plus, Trash2 } from 'lucide-react';
import { EmptyState, ErrorState, FieldError, LoadingState, StatusBadge, inr } from '../components/common/StateViews';
import { PurchaseCorrections } from '../components/common/PurchaseCorrections';
import {
  PAYMENT_METHODS, addPurchasePayment, apiError, createPurchase, getPurchase, listMaterials, listPurchases,
  listSuppliers, newIdempotencyKey, type Purchase, type RawMaterialLite, type Supplier,
} from '../services/procurementApi';

interface Line { rawMaterialId: string; quantity: string; unit: string; unitPrice: string }
export interface PurchaseForm {
  supplierId: string; supplierName: string; invoiceNumber: string; taxAmount: string;
  paidAmount: string; paymentMethod: string; lines: Line[];
}
const emptyLine = (): Line => ({ rawMaterialId: '', quantity: '', unit: '', unitPrice: '' });
const emptyForm = (): PurchaseForm => ({ supplierId: '', supplierName: '', invoiceNumber: '', taxAmount: '', paidAmount: '', paymentMethod: 'CASH', lines: [emptyLine()] });
const UNIT_OPTIONS = ['', 'mg', 'g', 'kg', 'ml', 'L', 'piece'];

const num = (s: string) => (s.trim() === '' ? NaN : Number(s));

/** Client-side validation; the backend repeats every rule. */
export function validatePurchase(f: PurchaseForm): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.supplierId && !f.supplierName.trim()) e.supplier = 'Choose a supplier or type a vendor name';
  if (f.taxAmount.trim() && !(num(f.taxAmount) >= 0)) e.tax = 'Tax must be 0 or more';
  f.lines.forEach((l, i) => {
    if (!l.rawMaterialId) e[`line${i}material`] = 'Choose a material';
    if (!(num(l.quantity) > 0)) e[`line${i}quantity`] = 'Quantity must be greater than 0';
    if (!(num(l.unitPrice) > 0)) e[`line${i}price`] = 'Price must be greater than 0';
  });
  if (f.paidAmount.trim()) {
    const paid = num(f.paidAmount);
    if (!(paid >= 0)) e.paid = 'Paid amount must be 0 or more';
    else {
      const total = f.lines.reduce((s, l) => s + (num(l.quantity) > 0 && num(l.unitPrice) > 0 ? num(l.quantity) * num(l.unitPrice) : 0), 0) + (num(f.taxAmount) > 0 ? num(f.taxAmount) : 0);
      if (paid > Math.round(total * 100) / 100) e.paid = 'Paid amount cannot exceed the purchase total';
    }
  }
  return e;
}

export function PurchasesPage() {
  const [purchases, setPurchases] = useState<Purchase[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [materials, setMaterials] = useState<RawMaterialLite[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<PurchaseForm>(emptyForm());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  // One key per logical submission: a retry after a failure reuses it, so the server never double-applies.
  const [attemptKey, setAttemptKey] = useState(() => newIdempotencyKey('purchase'));
  const [detail, setDetail] = useState<Purchase | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('UPI');
  const [payKey, setPayKey] = useState(() => newIdempotencyKey('pay'));
  const [payError, setPayError] = useState<string | undefined>();
  const [paying, setPaying] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await listPurchases({ paymentStatus: status || undefined });
      setPurchases(res.data);
    } catch (err) {
      setError(apiError(err, 'Could not load purchases.').message);
    }
  }, [status]);
  useEffect(() => { load(); }, [load]);

  const openForm = async () => {
    setShowForm(true);
    try {
      const [s, m] = await Promise.all([listSuppliers({ active: true }), listMaterials()]);
      setSuppliers(s); setMaterials(m);
    } catch (err) {
      toast.error(apiError(err, 'Could not load suppliers and materials.').message);
    }
  };

  const setLine = (i: number, patch: Partial<Line>) => setForm((f) => ({ ...f, lines: f.lines.map((l, k) => (k === i ? { ...l, ...patch } : l)) }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = validatePurchase(form);
    setErrors(v);
    if (Object.keys(v).length) return;
    setSaving(true);
    try {
      const { duplicate } = await createPurchase({
        idempotencyKey: attemptKey,
        ...(form.supplierId ? { supplierId: form.supplierId } : { supplierName: form.supplierName.trim() }),
        invoiceNumber: form.invoiceNumber.trim() || undefined,
        taxAmount: form.taxAmount.trim() ? Number(form.taxAmount) : undefined,
        ...(form.paidAmount.trim() && Number(form.paidAmount) > 0 ? { paidAmount: Number(form.paidAmount), paymentMethod: form.paymentMethod } : {}),
        items: form.lines.map((l) => ({ rawMaterialId: l.rawMaterialId, quantity: Number(l.quantity), unit: l.unit || undefined, unitPrice: Number(l.unitPrice) })),
      });
      toast.success(duplicate ? 'This purchase was already recorded' : 'Purchase recorded');
      setForm(emptyForm()); setShowForm(false); setAttemptKey(newIdempotencyKey('purchase'));
      await load();
    } catch (err) {
      const info = apiError(err);
      toast.error(info.message); // the same key is kept so pressing Save again is safe
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: string) => {
    try { setDetail(await getPurchase(id)); setPayAmount(''); setPayError(undefined); }
    catch (err) { toast.error(apiError(err).message); }
  };

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const amount = num(payAmount);
    if (!(amount > 0)) { setPayError('Amount must be greater than 0'); return; }
    if (amount > detail.outstandingAmount) { setPayError(`Amount cannot exceed the outstanding ${inr(detail.outstandingAmount)}`); return; }
    setPayError(undefined); setPaying(true);
    try {
      await addPurchasePayment(detail._id, { idempotencyKey: payKey, amount, method: payMethod });
      toast.success('Payment recorded');
      setPayKey(newIdempotencyKey('pay')); setPayAmount('');
      await openDetail(detail._id); await load();
    } catch (err) {
      setPayError(apiError(err).message);
    } finally {
      setPaying(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-secondary-900 dark:text-white">Purchases</h1>
          <p className="text-sm text-secondary-500">Stock purchases from suppliers, with partial payments and outstanding balances.</p>
        </div>
        <button className="btn btn-primary" onClick={openForm}><Plus className="w-4 h-4" /> New purchase</button>
      </div>

      {showForm && (
        <form onSubmit={submit} className="card p-4 space-y-4" aria-label="Purchase form">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="pur-supplier">Supplier</label>
              <select id="pur-supplier" className="input" value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}>
                <option value="">One-off vendor (type a name)</option>
                {suppliers.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
              </select>
            </div>
            {!form.supplierId && (
              <div>
                <label className="label" htmlFor="pur-vendor">Vendor name</label>
                <input id="pur-vendor" className="input" value={form.supplierName} onChange={(e) => setForm({ ...form, supplierName: e.target.value })} />
              </div>
            )}
            <div>
              <label className="label" htmlFor="pur-invoice">Invoice number</label>
              <input id="pur-invoice" className="input" value={form.invoiceNumber} onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })} />
            </div>
          </div>
          <FieldError message={errors.supplier} />

          <div className="space-y-3">
            {form.lines.map((l, i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto] items-start" role="group" aria-label={`Item ${i + 1}`}>
                <div>
                  <select aria-label={`Material ${i + 1}`} className="input" value={l.rawMaterialId} onChange={(e) => setLine(i, { rawMaterialId: e.target.value })}>
                    <option value="">Material…</option>
                    {materials.map((m) => <option key={m._id} value={m._id}>{m.name} ({m.baseUnit})</option>)}
                  </select>
                  <FieldError message={errors[`line${i}material`]} />
                </div>
                <div>
                  <input aria-label={`Quantity ${i + 1}`} className="input" placeholder="Qty" inputMode="decimal" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} />
                  <FieldError message={errors[`line${i}quantity`]} />
                </div>
                <select aria-label={`Unit ${i + 1}`} className="input" value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })}>
                  {UNIT_OPTIONS.map((u) => <option key={u} value={u}>{u || 'base unit'}</option>)}
                </select>
                <div>
                  <input aria-label={`Unit price ${i + 1}`} className="input" placeholder="Price / unit (excl. GST)" inputMode="decimal" value={l.unitPrice} onChange={(e) => setLine(i, { unitPrice: e.target.value })} />
                  <FieldError message={errors[`line${i}price`]} />
                </div>
                <button type="button" className="btn btn-secondary" aria-label={`Remove item ${i + 1}`} disabled={form.lines.length === 1}
                  onClick={() => setForm((f) => ({ ...f, lines: f.lines.filter((_, k) => k !== i) }))}><Trash2 className="w-4 h-4" /></button>
              </div>
            ))}
            <button type="button" className="btn btn-secondary" onClick={() => setForm((f) => ({ ...f, lines: [...f.lines, emptyLine()] }))}>Add item</button>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="pur-tax">GST / tax amount</label>
              <input id="pur-tax" className="input" inputMode="decimal" value={form.taxAmount} onChange={(e) => setForm({ ...form, taxAmount: e.target.value })} />
              <FieldError message={errors.tax} />
            </div>
            <div>
              <label className="label" htmlFor="pur-paid">Paid now (optional)</label>
              <input id="pur-paid" className="input" inputMode="decimal" value={form.paidAmount} onChange={(e) => setForm({ ...form, paidAmount: e.target.value })} />
              <FieldError message={errors.paid} />
            </div>
            <div>
              <label className="label" htmlFor="pur-method">Payment method</label>
              <select id="pur-method" className="input" value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Record purchase'}</button>
          </div>
        </form>
      )}

      <div className="card p-4 space-y-4">
        <select className="input sm:w-56" aria-label="Filter by payment status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All payment statuses</option>
          <option value="UNPAID">Unpaid</option><option value="PARTIAL">Partially paid</option><option value="PAID">Paid</option>
        </select>
        {error ? <ErrorState message={error} onRetry={load} />
          : purchases === null ? <LoadingState label="Loading purchases…" />
          : purchases.length === 0 ? <EmptyState title="No purchases yet" hint="Record a purchase to add stock and track what you owe." />
          : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-secondary-500"><th className="py-2">Date</th><th>Supplier</th><th className="text-right">Total</th><th className="text-right">Outstanding</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {purchases.map((p) => (
                    <tr key={p._id} className="border-t border-secondary-200 dark:border-secondary-700">
                      <td className="py-2">{new Date(p.purchaseDate).toLocaleDateString('en-IN')}</td>
                      <td>{p.supplierName}</td>
                      <td className="text-right">{inr(p.totalAmount)}</td>
                      <td className="text-right">{inr(p.outstandingAmount)}</td>
                      <td><StatusBadge status={p.paymentStatus} /></td>
                      <td className="text-right"><button className="btn btn-secondary" onClick={() => openDetail(p._id)}>Open</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </div>

      {detail && (
        <div className="card p-4 space-y-3" aria-label="Purchase details">
          <div className="flex justify-between items-center">
            <h2 className="font-semibold">{detail.supplierName} · {inr(detail.totalAmount)}</h2>
            <button className="btn btn-secondary" onClick={() => setDetail(null)}>Close</button>
          </div>
          <p className="text-sm">Paid {inr(detail.paidAmount)} · Outstanding <strong>{inr(detail.outstandingAmount)}</strong> · <StatusBadge status={detail.paymentStatus} /></p>
          <ul className="text-sm space-y-1">
            {(detail.payments || []).length === 0 ? <li className="text-secondary-500">No payments yet.</li>
              : detail.payments!.map((p) => <li key={p._id} className={p.reversed ? 'line-through text-secondary-400' : ''}>{new Date(p.paidAt).toLocaleDateString('en-IN')} · {p.method} · {inr(p.amount)}{p.reversed ? ' (reversed)' : ''}</li>)}
          </ul>
          {detail.outstandingAmount > 0 && (
            <form onSubmit={submitPayment} className="flex flex-wrap items-start gap-2" aria-label="Add payment">
              <div>
                <input aria-label="Payment amount" className="input" inputMode="decimal" placeholder="Amount" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
                <FieldError message={payError} />
              </div>
              <select aria-label="Payment method" className="input w-40" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
              <button type="submit" className="btn btn-primary" disabled={paying}>{paying ? 'Saving…' : 'Add payment'}</button>
            </form>
          )}
          <PurchaseCorrections purchase={detail} onChanged={async () => { await openDetail(detail._id); await load(); }} />
        </div>
      )}
    </div>
  );
}
