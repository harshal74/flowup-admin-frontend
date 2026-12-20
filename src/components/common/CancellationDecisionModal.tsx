import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ErrorState, FieldError, LoadingState, inr } from './StateViews';
import {
  apiError, getCancellationDetail, newIdempotencyKey, submitCancellationDecision, type CancellationLine,
} from '../../services/procurementApi';

interface Props {
  orderId: string;
  orderNumber?: string;
  /** "Decide later": closes without any change. The order stays in the pending list. */
  onDefer: () => void;
  /** Called after the decision was saved (or was already saved). */
  onDecided: () => void;
}

interface Row { quantity: string; untouched: boolean }
const key = (l: CancellationLine) => `${l.rawMaterialId}|${l.orderItemIndex}`;

/** Pure validation, exported for tests. */
export function validateRestore(lines: CancellationLine[], rows: Record<string, Row>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const l of lines) {
    const r = rows[key(l)];
    if (!r || r.quantity.trim() === '') continue;
    const q = Number(r.quantity);
    if (!(q > 0)) errors[key(l)] = 'Enter a quantity greater than 0 (or leave empty)';
    else if (q > l.maxRestorable) errors[key(l)] = `At most ${l.maxRestorable} ${l.baseUnit} was used for this item`;
    else if (!r.untouched) errors[key(l)] = 'Confirm the ingredient is untouched / packaged';
  }
  return errors;
}

export function CancellationDecisionModal({ orderId, orderNumber, onDefer, onDecided }: Props) {
  const [lines, setLines] = useState<CancellationLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [notes, setNotes] = useState('');
  // One key per modal: retrying after a failure can never decide twice.
  const [attemptKey] = useState(() => newIdempotencyKey('cancel'));

  const load = React.useCallback(async () => {
    setError(null);
    try {
      const detail = await getCancellationDetail(orderId);
      if (detail.decided) { onDecided(); return; }
      setLines(detail.lines || []);
    } catch (err) {
      setError(apiError(err, 'Could not load the ingredients for this order.').message);
    }
  }, [orderId, onDecided]);
  useEffect(() => { load(); }, [load]);

  const setRow = (l: CancellationLine, patch: Partial<Row>) =>
    setRows((r) => ({ ...r, [key(l)]: { ...(r[key(l)] || { quantity: '', untouched: false }), ...patch } }));

  const confirm = async () => {
    if (!lines) return;
    const v = validateRestore(lines, rows);
    setErrors(v);
    if (Object.keys(v).length) return;
    const restore = lines
      .filter((l) => rows[key(l)] && Number(rows[key(l)].quantity) > 0)
      .map((l) => ({ rawMaterialId: l.rawMaterialId, orderItemIndex: l.orderItemIndex, quantity: Number(rows[key(l)].quantity), untouchedConfirmed: true as const }));
    setSaving(true);
    try {
      await submitCancellationDecision(orderId, { idempotencyKey: attemptKey, restore, notes: notes.trim() || undefined });
      toast.success(restore.length ? 'Stock restored; the rest was recorded as wastage' : 'Recorded as wastage; nothing restored');
      onDecided();
    } catch (err) {
      const info = apiError(err);
      if (info.code === 'DECISION_ALREADY_MADE') { toast.error('A decision was already made for this order.'); onDecided(); }
      else toast.error(info.message);
    } finally {
      setSaving(false);
    }
  };

  const wasteValue = (lines || []).reduce((s, l) => {
    const q = Number(rows[key(l)]?.quantity);
    const restored = q > 0 && q <= l.maxRestorable ? q : 0;
    return l.unitCost === null ? s : s + (l.maxRestorable - restored) * l.unitCost;
  }, 0);

  return (
    <div role="dialog" aria-modal="true" aria-label="Stock restoration decision" className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 overflow-y-auto">
      <div className="card w-full max-w-3xl my-auto mx-auto p-5 space-y-4">
        <div>
          <h2 className="text-lg font-bold">Order {orderNumber || ''} was cancelled after preparation</h2>
          <p className="text-sm text-secondary-500">
            Ingredients were already used. Restore only what is untouched or still packaged. Everything else is recorded as wastage.
            This decision is final and can only be made once. You can also decide later from the Cancellations page.
          </p>
        </div>

        {error ? <ErrorState message={error} onRetry={load} />
          : lines === null ? <LoadingState label="Loading ingredients…" />
          : lines.length === 0 ? <p className="text-sm">No stock was deducted for this order, so there is nothing to restore.</p>
          : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-secondary-500"><th className="py-2">Item</th><th>Ingredient</th><th className="text-right">Used</th><th>Restore</th><th>Untouched</th></tr></thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={key(l)} className="border-t border-secondary-200 dark:border-secondary-700 align-top">
                      <td className="py-2">{l.itemName}</td>
                      <td>{l.materialName}</td>
                      <td className="text-right">{l.maxRestorable} {l.baseUnit}</td>
                      <td>
                        <input aria-label={`Restore ${l.itemName} ${l.materialName}`} className="input !py-1.5 w-28" inputMode="decimal" placeholder={`0 ${l.baseUnit}`}
                          value={rows[key(l)]?.quantity || ''} onChange={(e) => setRow(l, { quantity: e.target.value })} />
                        <FieldError message={errors[key(l)]} />
                      </td>
                      <td>
                        <input type="checkbox" aria-label={`Untouched ${l.itemName} ${l.materialName}`} checked={!!rows[key(l)]?.untouched} onChange={(e) => setRow(l, { untouched: e.target.checked })} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs text-secondary-500 mt-2">Estimated wastage value: {inr(wasteValue)} (items without a confirmed cost are not counted).</p>
              <label className="label mt-3" htmlFor="cd-notes">Notes</label>
              <input id="cd-notes" className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          )}

        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-secondary" onClick={onDefer} disabled={saving}>Decide later</button>
          <button type="button" className="btn btn-primary" onClick={confirm} disabled={saving || lines === null || !!error}>
            {saving ? 'Saving…' : 'Confirm final decision'}
          </button>
        </div>
      </div>
    </div>
  );
}
