import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ErrorState, LoadingState, inr } from '../components/common/StateViews';
import { apiError, approveStockCorrection, getFinancialSettings, getReport, getSummary, newIdempotencyKey, updateFinancialSettings } from '../services/procurementApi';

type Tab = 'pnl' | 'purchases' | 'payments' | 'suppliers' | 'expenses' | 'wastage' | 'valuation' | 'mismatch';
const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'pnl', label: 'Profit & loss' }, { id: 'purchases', label: 'Purchases' }, { id: 'payments', label: 'Payments' },
  { id: 'suppliers', label: 'Suppliers' }, { id: 'expenses', label: 'Expenses' }, { id: 'wastage', label: 'Wastage' },
  { id: 'valuation', label: 'Inventory value' }, { id: 'mismatch', label: 'Stock check' },
];
const RANGES = [{ id: 'today', label: 'Today' }, { id: 'week', label: 'This week' }, { id: 'month', label: 'This month' }, { id: 'last_month', label: 'Last month' }, { id: 'year', label: 'This year' }];
const REPORT_NAME: Record<Exclude<Tab, 'pnl'>, string> = {
  purchases: 'purchases', payments: 'payments', suppliers: 'suppliers', expenses: 'expenses', wastage: 'wastage', valuation: 'inventory-valuation', mismatch: 'inventory-mismatch',
};

/* eslint-disable @typescript-eslint/no-explicit-any */
function Row({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return <div className={`flex justify-between py-1.5 ${strong ? 'font-bold border-t border-secondary-200 dark:border-secondary-700 mt-1' : ''}`}><span>{label}</span><span>{value}</span></div>;
}

export function ProfitAndLoss({ d }: { d: any }) {
  return (
    <div className="max-w-xl text-sm" aria-label="Profit and loss">
      <Row label="Revenue" value={inr(d.revenue)} />
      <Row label={`Cost of goods sold${d.cogsEstimated ? ' (partly estimated)' : ''}`} value={`− ${inr(d.cogs)}`} />
      <Row label="Gross profit" value={inr(d.grossProfit)} strong />
      <Row label={`Inventory loss: wastage${d.wastageUnconfirmedEntries ? ` (${d.wastageUnconfirmedEntries} entries without a confirmed cost)` : ''}`} value={`− ${inr(d.wastageLoss)}`} />
      <Row label="Operating expenses" value={`− ${inr(d.operatingExpenses)}`} />
      <Row label="Net profit" value={inr(d.netProfit)} strong />
      <p className="text-xs text-secondary-500 mt-3">
        COGS basis: {d.cogsBasis?.basis === 'FULL_RECIPE_FROM_CUTOVER' ? `full recipe quantity from ${new Date(d.cogsBasis.cutover).toLocaleDateString('en-IN')}` : 'quantity actually deducted'}.
        {' '}Purchase GST {inr(d.taxes?.purchaseTax)}: input tax credit {d.taxes?.inputTaxCreditEnabled ? 'claimed' : 'not claimed'} (does not change profit above).
      </p>
    </div>
  );
}

export function InventoryValuation({ d }: { d: any }) {
  return (
    <div className="max-w-xl text-sm" aria-label="Inventory valuation">
      <Row label={`Confirmed weighted average cost (${d.confirmedWac.count} materials)`} value={inr(d.confirmedWac.value)} />
      <Row label={`Trusted purchase price, not yet averaged (${d.trustedPrice.count})`} value={inr(d.trustedPrice.value)} />
      <Row label="Total valued" value={inr(d.totalValue)} strong />
      {!d.valuationComplete && (
        <div role="alert" className="mt-3 p-3 rounded-xl bg-warning-50 text-warning-800 text-xs">
          {d.unconfirmed.count} stocked material(s) are not valued because their cost is unconfirmed, so the total above is a lower bound:{' '}
          {d.unconfirmed.items.map((i: any) => i.name).join(', ')}. Confirm them on the Cost review page.
        </div>
      )}
    </div>
  );
}

/** Pure validation for an approval (exported for tests). */
export function validateApproval(approved: string, reason: string): Record<string, string> {
  const e: Record<string, string> = {};
  const q = approved.trim() === '' ? NaN : Number(approved);
  if (!(q >= 0)) e.approved = 'Enter the verified quantity (0 or more)';
  if (reason.trim().length < 3) e.reason = 'A reason is required';
  return e;
}

/**
 * Read-only reconciliation report plus explicit approval. Approving ADDS ledger
 * entries (history is never edited); the numbers reviewed are sent back so a
 * stale review is refused by the server.
 */
export function StockCheck({ d, onApproved }: { d: any; onApproved: () => void }) {
  const [vals, setVals] = useState<Record<string, { approved: string; reason: string; error?: string; key: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const get = (m: any) => vals[m._id] || { approved: String(m.currentQuantity), reason: '', key: newIdempotencyKey('stockfix') };
  const patch = (m: any, p: object) => setVals((s) => ({ ...s, [m._id]: { ...get(m), ...p } }));

  const approve = async (m: any) => {
    const v = get(m);
    const errs = validateApproval(v.approved, v.reason);
    if (Object.keys(errs).length) { patch(m, { error: errs.approved || errs.reason }); return; }
    setBusy(m._id);
    try {
      await approveStockCorrection(m._id, {
        idempotencyKey: v.key, reviewedStock: m.currentQuantity, reviewedLedgerSum: m.ledgerSum,
        approvedQuantity: Number(v.approved), reason: v.reason.trim(),
      });
      toast.success(`Correction recorded for ${m.name}`);
      onApproved();
    } catch (err) {
      patch(m, { error: apiError(err).message }); // the same key is kept: retrying is safe
    } finally { setBusy(null); }
  };

  return (
    <div className="text-sm space-y-3">
      <p className="text-secondary-500">
        This report is read-only. Approving a correction adds compensating ledger entries (and a stock adjustment if the verified quantity differs);
        the original records are never changed, and your name and reason are kept.
      </p>
      <Row label="Materials with a difference" value={d.mismatchCount} />
      {d.mismatchCount === 0 && <p className="text-success-700">Stock and ledger agree for every material.</p>}
      {d.mismatches.map((m: any) => {
        const v = get(m);
        return (
          <div key={m._id} className="border-t pt-2 space-y-2" aria-label={`Mismatch ${m.name}`}>
            <p className="font-medium">{m.name} <span className="font-normal text-secondary-500">stock {m.currentQuantity} · ledger {m.ledgerSum} · difference {m.difference} {m.baseUnit}</span></p>
            <div className="flex flex-wrap items-start gap-2">
              <input aria-label={`Verified quantity for ${m.name}`} className="input w-36" inputMode="decimal" value={v.approved} onChange={(e) => patch(m, { approved: e.target.value, error: undefined })} />
              <input aria-label={`Reason for ${m.name}`} className="input w-64" placeholder="Reason (required)" value={v.reason} onChange={(e) => patch(m, { reason: e.target.value, error: undefined })} />
              <button className="btn btn-primary" disabled={busy === m._id} onClick={() => approve(m)}>Approve correction</button>
            </div>
            {v.error && <p role="alert" className="text-xs text-danger-600">{v.error}</p>}
          </div>
        );
      })}
      <Row label="In stock without an opening entry" value={d.missingOpeningCount} />
    </div>
  );
}

function Generic({ tab, d, onChanged }: { tab: Tab; d: any; onChanged: () => void }) {
  if (tab === 'purchases') return (
    <div className="text-sm space-y-3">
      <div className="max-w-xl"><Row label="Purchases" value={d.purchaseCount} /><Row label="Total" value={inr(d.total)} /><Row label="GST" value={inr(d.tax)} /><Row label="Paid" value={inr(d.paid)} /><Row label="Outstanding" value={inr(d.outstanding)} strong /></div>
      <table className="w-full"><thead><tr className="text-left text-secondary-500"><th>Supplier</th><th className="text-right">Total</th><th className="text-right">Outstanding</th></tr></thead>
        <tbody>{d.bySupplier.map((s: any) => <tr key={s.supplierName} className="border-t"><td className="py-1.5">{s.supplierName}</td><td className="text-right">{inr(s.total)}</td><td className="text-right">{inr(s.outstanding)}</td></tr>)}</tbody></table>
    </div>
  );
  if (tab === 'payments') return (
    <div className="max-w-xl text-sm"><Row label="Supplier payments" value={inr(d.supplierPayments.total)} /><Row label="Expense payments" value={inr(d.expensePayments.total)} /><Row label="Total paid out" value={inr(d.totalPaidOut)} strong /></div>
  );
  if (tab === 'expenses') return (
    <div className="text-sm space-y-3">
      <div className="max-w-xl"><Row label="Accrued in period" value={inr(d.totalAccrued)} /><Row label="Paid" value={inr(d.totalPaid)} /><Row label="Outstanding" value={inr(d.totalOutstanding)} strong /></div>
      <ul>{d.byCategory.map((c: any) => <li key={c.category} className="flex justify-between py-1"><span>{String(c.category).replace(/_/g, ' ')}</span><span>{inr(c.total)}</span></li>)}</ul>
    </div>
  );
  if (tab === 'wastage') return (
    <div className="max-w-xl text-sm"><Row label="Wastage loss" value={inr(d.wastageLoss)} strong />
      {d.wastageUnconfirmedEntries > 0 && <p className="text-xs text-warning-700">{d.wastageUnconfirmedEntries} entries have no confirmed cost and are not counted.</p>}
      {d.wastageByReason.map((r: any) => <Row key={r.reason} label={r.reason} value={inr(r.total)} />)}</div>
  );
  if (tab === 'mismatch') return <StockCheck d={d} onApproved={onChanged} />;
  return (
    <div className="text-sm">
      {d.length === 0 ? <p className="text-secondary-500">No suppliers with purchases yet.</p>
        : <table className="w-full"><thead><tr className="text-left text-secondary-500"><th>Supplier</th><th className="text-right">Purchased</th><th className="text-right">Paid</th><th className="text-right">Outstanding</th></tr></thead>
          <tbody>{d.map((s: any) => <tr key={s.supplierName} className="border-t"><td className="py-1.5">{s.supplierName}</td><td className="text-right">{inr(s.totalPurchased)}</td><td className="text-right">{inr(s.totalPaid)}</td><td className="text-right">{inr(s.outstanding)}</td></tr>)}</tbody></table>}
    </div>
  );
}

export function ReportsPage() {
  const [tab, setTab] = useState<Tab>('pnl');
  const [range, setRange] = useState('month');
  // The data remembers which tab produced it, so a tab switch can never render another report's data.
  const [loaded, setLoaded] = useState<{ tab: Tab; value: any } | null>(null);
  const data = loaded && loaded.tab === tab ? loaded.value : null;
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [itc, setItc] = useState<boolean | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null); setLoaded(null);
    try {
      setLoaded({ tab, value: tab === 'pnl' ? await getSummary(range) : await getReport(REPORT_NAME[tab], range) });
    } catch (err) {
      setError(apiError(err, 'Could not load this report.').message);
    } finally { setLoading(false); }
  }, [tab, range]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { getFinancialSettings().then((s) => setItc(s.inputTaxCreditEnabled)).catch(() => setItc(null)); }, []);

  const toggleItc = async () => {
    if (itc === null) return;
    try { const s = await updateFinancialSettings(!itc); setItc(s.inputTaxCreditEnabled); toast.success('Setting saved'); if (tab === 'pnl') await load(); }
    catch (err) { toast.error(apiError(err).message); }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold text-secondary-900 dark:text-white">Financial reports</h1>
          <p className="text-sm text-secondary-500">Owner-only. Reports are read-only.</p></div>
        {itc !== null && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={itc} onChange={toggleItc} aria-label="Claim input tax credit on purchase GST" />
            Claim input tax credit on purchase GST
          </label>
        )}
      </div>
      <div className="flex flex-wrap gap-2" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`btn ${tab === t.id ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>
      {tab !== 'valuation' && tab !== 'suppliers' && tab !== 'mismatch' && (
        <select aria-label="Period" className="input sm:w-48" value={range} onChange={(e) => setRange(e.target.value)}>
          {RANGES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
        </select>
      )}
      <div className="card p-4">
        {loading ? <LoadingState label="Loading report…" />
          : error ? <ErrorState message={error} onRetry={load} />
          : data && (tab === 'pnl' ? <ProfitAndLoss d={data} /> : tab === 'valuation' ? <InventoryValuation d={data} /> : <Generic tab={tab} d={data} onChanged={load} />)}
      </div>
    </div>
  );
}
