import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Plus, Trash2 } from 'lucide-react';
import { EmptyState, ErrorState, FieldError, LoadingState, inr } from '../components/common/StateViews';
import {
  WASTAGE_REASONS, apiError, createWastage, listMaterials, listWastage, newIdempotencyKey,
  type RawMaterialLite, type WastageEntry,
} from '../services/procurementApi';

interface Line { rawMaterialId: string; quantity: string; unit: string }
const emptyLine = (): Line => ({ rawMaterialId: '', quantity: '', unit: '' });
const UNIT_OPTIONS = ['', 'mg', 'g', 'kg', 'ml', 'L', 'piece'];
const REASON_LABEL: Record<string, string> = {
  SPOILED: 'Spoiled', REMADE: 'Remade dish', EXPIRED: 'Expired', END_OF_DAY: 'End of day', OTHER: 'Other', ORDER_CANCELLATION: 'Cancelled order',
};

export function validateWastage(reason: string, lines: Line[], materials: RawMaterialLite[]): Record<string, string> {
  const e: Record<string, string> = {};
  if (!reason) e.reason = 'Choose a reason';
  lines.forEach((l, i) => {
    if (!l.rawMaterialId) e[`line${i}material`] = 'Choose a material';
    const q = l.quantity.trim() === '' ? NaN : Number(l.quantity);
    if (!(q > 0)) e[`line${i}quantity`] = 'Quantity must be greater than 0';
    else if (!l.unit) {
      const m = materials.find((x) => x._id === l.rawMaterialId);
      if (m && q > m.currentQuantity) e[`line${i}quantity`] = `Only ${m.currentQuantity} ${m.baseUnit} in stock`;
    }
  });
  return e;
}

export function WastagePage() {
  const [entries, setEntries] = useState<WastageEntry[] | null>(null);
  const [materials, setMaterials] = useState<RawMaterialLite[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState('SPOILED');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [attemptKey, setAttemptKey] = useState(() => newIdempotencyKey('wastage'));

  const load = useCallback(async () => {
    setError(null);
    try {
      const [list, mats] = await Promise.all([listWastage(), listMaterials()]);
      setEntries(list.data); setMaterials(mats);
    } catch (err) {
      setError(apiError(err, 'Could not load wastage.').message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = validateWastage(reason, lines, materials);
    setErrors(v);
    if (Object.keys(v).length) return;
    setSaving(true);
    try {
      const { duplicate } = await createWastage({
        idempotencyKey: attemptKey, reason, notes: notes.trim() || undefined,
        items: lines.map((l) => ({ rawMaterialId: l.rawMaterialId, quantity: Number(l.quantity), unit: l.unit || undefined })),
      });
      toast.success(duplicate ? 'This wastage was already recorded' : 'Wastage recorded');
      setLines([emptyLine()]); setNotes(''); setAttemptKey(newIdempotencyKey('wastage'));
      await load();
    } catch (err) {
      toast.error(apiError(err).message); // same key kept: retrying is safe
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-secondary-900 dark:text-white">Wastage</h1>
        <p className="text-sm text-secondary-500">Record spoiled, remade or expired ingredients. Add several lines for an end-of-day or expiry clear-out.</p>
      </div>

      <form onSubmit={submit} className="card p-4 space-y-4" aria-label="Wastage form">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="w-reason">Reason</label>
            <select id="w-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
              {WASTAGE_REASONS.map((r) => <option key={r} value={r}>{REASON_LABEL[r]}</option>)}
            </select>
            <FieldError message={errors.reason} />
          </div>
          <div>
            <label className="label" htmlFor="w-notes">Notes</label>
            <input id="w-notes" className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        {lines.map((l, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto] items-start" role="group" aria-label={`Wastage item ${i + 1}`}>
            <div>
              <select aria-label={`Material ${i + 1}`} className="input" value={l.rawMaterialId} onChange={(e) => setLine(i, { rawMaterialId: e.target.value })}>
                <option value="">Material…</option>
                {materials.map((m) => <option key={m._id} value={m._id}>{m.name} · {m.currentQuantity} {m.baseUnit}</option>)}
              </select>
              <FieldError message={errors[`line${i}material`]} />
            </div>
            <div>
              <input aria-label={`Quantity ${i + 1}`} className="input" placeholder="Quantity" inputMode="decimal" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} />
              <FieldError message={errors[`line${i}quantity`]} />
            </div>
            <select aria-label={`Unit ${i + 1}`} className="input" value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })}>
              {UNIT_OPTIONS.map((u) => <option key={u} value={u}>{u || 'base unit'}</option>)}
            </select>
            <button type="button" className="btn btn-secondary" aria-label={`Remove item ${i + 1}`} disabled={lines.length === 1}
              onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))}><Trash2 className="w-4 h-4" /></button>
          </div>
        ))}
        <div className="flex justify-between">
          <button type="button" className="btn btn-secondary" onClick={() => setLines((ls) => [...ls, emptyLine()])}><Plus className="w-4 h-4" /> Add item</button>
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Record wastage'}</button>
        </div>
      </form>

      <div className="card p-4">
        <h2 className="font-semibold mb-3">Recent wastage</h2>
        {error ? <ErrorState message={error} onRetry={load} />
          : entries === null ? <LoadingState label="Loading wastage…" />
          : entries.length === 0 ? <EmptyState title="No wastage recorded" />
          : (
            <ul className="divide-y divide-secondary-200 dark:divide-secondary-700 text-sm">
              {entries.map((w) => (
                <li key={w._id} className="py-2 flex flex-wrap justify-between gap-2">
                  <span>{new Date(w.wastageDate).toLocaleDateString('en-IN')} · {REASON_LABEL[w.reason] || w.reason} · {w.items.length} item{w.items.length === 1 ? '' : 's'}</span>
                  <span>{inr(w.totalCost)}{w.hasUnconfirmedCost && <span className="badge badge-pending ml-2" title="Some items have no confirmed cost">Cost unconfirmed</span>}</span>
                </li>
              ))}
            </ul>
          )}
      </div>
    </div>
  );
}
