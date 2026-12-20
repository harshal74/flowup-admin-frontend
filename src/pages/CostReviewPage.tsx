import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { EmptyState, ErrorState, FieldError, LoadingState } from '../components/common/StateViews';
import { apiError, getCostReview, setMaterialCost } from '../services/procurementApi';

type Item = Awaited<ReturnType<typeof getCostReview>>[number];
const REASON: Record<string, string> = {
  NO_PRICE: 'No price recorded',
  UNIT_PRICE_AMBIGUOUS: 'Price may be per display unit, not per base unit',
};
const COST_UNITS: Record<string, string[]> = { g: ['g', 'kg', 'mg'], ml: ['ml', 'L'], piece: ['piece'] };

/** Materials whose starting cost must be confirmed before they are valued. */
export function CostReviewPage() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, { cost: string; unit: string; error?: string }>>({});

  const load = useCallback(async () => {
    setError(null);
    try { setItems(await getCostReview()); }
    catch (err) { setError(apiError(err, 'Could not load the cost review list.').message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async (m: Item) => {
    const v = values[m._id] || { cost: '', unit: m.baseUnit };
    const cost = v.cost.trim() === '' ? NaN : Number(v.cost);
    if (!(cost >= 0)) { setValues((s) => ({ ...s, [m._id]: { ...v, error: 'Enter a cost of 0 or more' } })); return; }
    try {
      await setMaterialCost(m._id, cost, v.unit || m.baseUnit);
      toast.success(`Cost confirmed for ${m.name}`);
      await load();
    } catch (err) {
      setValues((s) => ({ ...s, [m._id]: { ...v, error: apiError(err).message } }));
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-secondary-900 dark:text-white">Cost review</h1>
        <p className="text-sm text-secondary-500">These materials have stock but no reliable cost. Confirm the cost once; until then they are not valued and reports mark them as estimated.</p>
      </div>
      <div className="card p-4">
        {error ? <ErrorState message={error} onRetry={load} />
          : items === null ? <LoadingState label="Loading…" />
          : items.length === 0 ? <EmptyState title="Nothing to review" hint="Every stocked material has a confirmed or trusted cost." />
          : (
            <ul className="divide-y divide-secondary-200 dark:divide-secondary-700">
              {items.map((m) => {
                const v = values[m._id] || { cost: '', unit: m.baseUnit };
                return (
                  <li key={m._id} className="py-3 space-y-2">
                    <p className="font-semibold">{m.name} <span className="text-sm font-normal text-secondary-500">· {m.currentQuantity} {m.baseUnit} in stock · recorded price {m.purchasePrice}</span></p>
                    <p className="text-xs text-warning-700">{m.reasons.map((r) => REASON[r] || r).join('; ')}</p>
                    <div className="flex flex-wrap items-start gap-2">
                      <div>
                        <input aria-label={`Cost for ${m.name}`} className="input" inputMode="decimal" placeholder="Cost" value={v.cost}
                          onChange={(e) => setValues((s) => ({ ...s, [m._id]: { ...v, cost: e.target.value, error: undefined } }))} />
                        <FieldError message={v.error} />
                      </div>
                      <select aria-label={`Cost unit for ${m.name}`} className="input w-28" value={v.unit}
                        onChange={(e) => setValues((s) => ({ ...s, [m._id]: { ...v, unit: e.target.value } }))}>
                        {(COST_UNITS[m.baseUnit] || [m.baseUnit]).map((u) => <option key={u} value={u}>per {u}</option>)}
                      </select>
                      <button className="btn btn-primary" onClick={() => save(m)}>Confirm cost</button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
      </div>
    </div>
  );
}
